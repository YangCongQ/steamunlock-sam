"""SAM 成就管理器（SteamUnlock 插件版）后端。

在插件里展示并解锁 Steam 成就，支持批量暂存写入、随机时间逐个解锁、
定时解锁与定时批量解锁。

职责划分：
* 页面、表单、预览与计算在 ``main.js``；
* 写入 Steam 成就、任务队列、后台线程、持久化在 ``backend.py``；
* 持久化数据存到 ``%APPDATA%\\SteamUnlock\\plugins-data\\steamunlock-sam-main.json``。

只申请 ``read`` + ``python``：成就写入通过 Python 侧的 ``ctx.call`` 完成，
JS 侧不直接调用任何写 API。
"""

from __future__ import annotations

import concurrent.futures
import copy
import glob
import hashlib
import json
import os
import random
import shutil
import struct
import subprocess
import tempfile
import threading
import time
import urllib.request
import uuid

VERSION = '1.2.12'
FINISHED_JOB_RETENTION = 900.0
MAX_GAP_SECONDS = 7 * 86400
# Steam 自己的界面组件/缓存入口，不是游戏库条目
_NON_GAME_STEAM_IDS = frozenset((7, 760, 241100, 2371090))

_ctx = None
_lock = threading.RLock()
_stop_events = {}
_threads = {}
_scheduler_stop = None
_scheduler_thread = None
_started_at = 0.0


# ---------------------------------------------------------------------------
# 小工具
# ---------------------------------------------------------------------------

def _now() -> float:
    """返回当前 Unix 时间戳（秒）。"""
    return time.time()


def _first(obj, names):
    """按候选键顺序返回第一个非 None 值，用于兼容多种宿主字段名。"""
    for name in names:
        if name in obj and obj[name] is not None:
            return obj[name]
    return None


def _to_bool(value) -> bool:
    """将布尔值、数字或字符串形式的开关统一转换为 bool。"""
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        return value != 0
    if isinstance(value, str):
        return value.strip().lower() in ('1', 'true', 'yes', 'unlocked', 'earned')
    return bool(value)


def _to_float(value, default=None):
    """宽松转换为 float；无法解析时返回默认值。"""
    if isinstance(value, bool) or value is None:
        return default
    if isinstance(value, (int, float)):
        return float(value)
    try:
        return float(str(value).strip())
    except (TypeError, ValueError):
        return default


def _result_ok(result) -> bool:
    """兼容判断宿主返回字典/布尔值表示的成功状态。"""
    if isinstance(result, dict):
        if result.get('ok') is False:
            return False
        if result.get('success') is False:
            return False
        if not result.get('ok') and result.get('error'):
            return False
        return True
    if isinstance(result, bool):
        return result
    return True


def _result_message(result) -> str:
    """从宿主返回的错误结构中提取可读消息。"""
    if isinstance(result, dict):
        for key in ('message', 'error', 'reason', 'msg'):
            value = result.get(key)
            if value:
                return str(value)
    if isinstance(result, str):
        return result
    return ''


def _extract_achievements(data):
    """从 game_achievements() 的返回里尽量兼容地取出成就条目。"""
    if not isinstance(data, dict):
        return []
    raw_items = []
    groups = data.get('groups')
    if isinstance(groups, list):
        for group in groups:
            if not isinstance(group, dict):
                continue
            items = group.get('achievements')
            if not isinstance(items, list):
                items = group.get('items')
            if isinstance(items, list):
                raw_items.extend(item for item in items if isinstance(item, dict))
    if not raw_items:
        for key in ('achievements', 'items', 'list'):
            items = data.get(key)
            if isinstance(items, list):
                raw_items.extend(item for item in items if isinstance(item, dict))
                if raw_items:
                    break
    return raw_items


def _normalize_achievements(data):
    """规范化成就：key / api_name / unlocked / protected / percent。

    宿主 game_achievements 的条目结构：
    - key   内部行标识（storage_group << 8 | bit），如 792，仅用于界面定位
    - name  Steam 成就 API 名（schema 里的 name），如 NO_PLANTERBOX，
            achievement_toggle 必须传它
    - title 本地化显示标题
    """
    out = []
    for index, item in enumerate(_extract_achievements(data)):
        row_key = _first(item, ('key', 'id', 'row_key', 'rowKey',
                                'name_id', 'nameId', 'stat_id', 'statId'))
        host_shape = ('title' in item) or (row_key is not None and str(row_key).strip().isdigit())
        api_name = _first(item, ('api_name', 'apiName', 'ach_name', 'achName'))
        if api_name is None and host_shape:
            candidate = item.get('name')
            if candidate is not None and str(candidate).strip() != '':
                api_name = candidate
        if api_name is None:
            api_name = row_key
        if api_name is None:
            api_name = item.get('name') or item.get('title')
        if api_name is None or str(api_name).strip() == '':
            continue
        if row_key is None or str(row_key).strip() == '':
            row_key = api_name
        raw_percent = _first(item, (
            'percent', 'global_percent', 'globalPercent', 'unlock_percent',
            'unlockPercent', 'rarity_percent', 'rarityPercent', 'rarity',
            'global_unlock_percentage', 'unlock_rate', 'rate', 'ratio',
        ))
        unlocked = _to_bool(_first(item, (
            'unlocked', 'is_unlocked', 'isUnlocked', 'achieved', 'earned',
            'is_achieved', 'unlock_state',
        )))
        protected = _to_bool(_first(item, (
            'protected', 'is_protected', 'isProtected', 'protect',
        )))
        out.append({
            'index': index,
            'key': str(row_key),
            'api_name': str(api_name),
            'unlocked': unlocked,
            'protected': protected,
            'percent_raw': _to_float(raw_percent),
        })
    values = [a['percent_raw'] for a in out if a['percent_raw'] is not None]
    scale = 1.0
    if values:
        if max(values) <= 1.0 and max(values) > 0:
            scale = 100.0
    for item in out:
        raw = item.pop('percent_raw')
        item['percent'] = None if raw is None else raw * scale
    return out


# ---------------------------------------------------------------------------
# 持久化与状态
# ---------------------------------------------------------------------------

def _storage_jobs():
    """返回持久化任务列表；缺失时补建空列表。"""
    jobs = _ctx.storage.get('jobs')
    if not isinstance(jobs, list):
        jobs = []
        _ctx.storage['jobs'] = jobs
    return jobs


def _storage_progress():
    """返回库卡片进度缓存 {appid: {unlocked,total}}；缺失时补建空字典。"""
    progress = _ctx.storage.get('progress')
    if not isinstance(progress, dict):
        progress = {}
        _ctx.storage['progress'] = progress
    return progress


def _save_locked():
    """调用宿主持久化 storage；写入异常不影响主流程。"""
    try:
        _ctx.save_storage()
    except Exception:
        pass


def _job_by_id(job_id):
    """按任务 ID 查找任务记录，不存在返回 None。"""
    for job in _storage_jobs():
        if job.get('id') == job_id:
            return job
    return None


def _prune_jobs_locked(now=None):
    """清理超过保留时间的已结束任务，返回是否有改动。"""
    now = _now() if now is None else now
    jobs = _storage_jobs()
    keep = []
    for job in jobs:
        status = job.get('status')
        if status in ('done', 'cancelled', 'failed'):
            finished = job.get('finished_at') or job.get('updated_at') or now
            if now - float(finished) > FINISHED_JOB_RETENTION:
                continue
        keep.append(job)
    if len(keep) != len(jobs):
        _ctx.storage['jobs'] = keep
        return True
    return False


def _init_storage(ctx):
    """初始化插件 storage 结构，保证旧数据缺字段时也能运行。"""
    with _lock:
        if not isinstance(ctx.storage.get('jobs'), list):
            ctx.storage['jobs'] = []
        if not isinstance(ctx.storage.get('progress'), dict):
            ctx.storage['progress'] = {}
        if not isinstance(ctx.storage.get('steam_names'), dict):
            ctx.storage['steam_names'] = {}
        ctx.storage['version'] = 1


def _recover_jobs():
    """启动时处理上次会话遗留的任务。"""
    now = _now()
    changed = False
    with _lock:
        for job in _storage_jobs():
            status = job.get('status')
            if status in ('running', 'waiting'):
                job['status'] = 'failed'
                job['error'] = '应用已重启，任务中断'
                job['finished_at'] = now
                job['updated_at'] = now
                changed = True
            elif status == 'pending' and job.get('kind') == 'schedule':
                at = _to_float(job.get('at'), 0.0) or 0.0
                if at < now - 1.0:
                    job['status'] = 'failed'
                    job['error'] = '错过执行时间（到点时本工具没有运行）'
                    job['finished_at'] = now
                    job['updated_at'] = now
                    changed = True
        if changed:
            _save_locked()


# ---------------------------------------------------------------------------
# 解锁计划解析
# ---------------------------------------------------------------------------

def _load_achievements_for(app_id):
    host_error = ''
    try:
        data = _ctx.call('game_achievements', app_id)
        if not (isinstance(data, dict) and data.get('ok') is False):
            return _normalize_achievements(_apply_local_progress(app_id, data))
        host_error = _result_message(data) or '读取成就数据失败'
    except Exception as error:  # noqa: BLE001 - 宿主失败时走社区缓存兜底
        host_error = str(error)
    try:
        return _normalize_achievements(_fallback_achievements(app_id))
    except Exception:  # noqa: BLE001
        raise ValueError(host_error or '读取成就数据失败')


def _resolve_keys(app_id, payload):
    """根据弹窗选项解析出最终要解锁的成就 API 名列表（按解锁顺序）。

    前端勾选传上来的是内部行标识 key（如 792），这里统一换成
    achievement_toggle 需要的 Steam 成就 API 名（如 NO_PLANTERBOX）。
    """
    mode = str((payload or {}).get('mode') or 'count')
    if mode == 'specified':
        raw_keys = []
        seen_raw = set()
        for key in (payload or {}).get('keys') or []:
            text = str(key).strip()
            if text and text not in seen_raw:
                seen_raw.add(text)
                raw_keys.append(text)
        if not raw_keys:
            return []
        lookup = {}
        for ach in _load_achievements_for(app_id):
            lookup.setdefault(ach['key'], ach['api_name'])
            lookup.setdefault(ach['api_name'], ach['api_name'])
        keys = []
        for text in raw_keys:
            api_name = lookup.get(text) or text
            if api_name not in keys:
                keys.append(api_name)
        return keys

    achievements = _load_achievements_for(app_id)

    pool = [a for a in achievements
            if not a['unlocked'] and not a['protected'] and a['api_name']]

    scope = str((payload or {}).get('scope') or 'all')
    threshold = {'lt1': 1.0, 'lt5': 5.0, 'lt10': 10.0}.get(scope)
    if threshold is not None:
        pool = [a for a in pool
                if a['percent'] is not None and a['percent'] < threshold]

    order = str((payload or {}).get('order') or 'random')
    if order == 'common':
        pool.sort(key=lambda a: (a['percent'] is None,
                                 -(a['percent'] if a['percent'] is not None else 0.0)))
    elif order == 'rare':
        pool.sort(key=lambda a: (a['percent'] is None,
                                 a['percent'] if a['percent'] is not None else 0.0))
    elif order == 'shuffle':
        random.shuffle(pool)
    elif order == 'random':
        random.shuffle(pool)

    raw_count = (payload or {}).get('count')
    try:
        count = int(raw_count)
    except (TypeError, ValueError):
        count = 0
    if count <= 0 or count > len(pool):
        count = len(pool)
    return [a['api_name'] for a in pool[:count]]


def _parse_gaps(payload):
    """校验解锁节奏并返回 (pace, gap_min, gap_max)。"""
    pace = str((payload or {}).get('pace') or 'instant')
    if pace not in ('instant', 'interval'):
        raise ValueError('未知的解锁节奏')
    gap_min = _to_float((payload or {}).get('gap_min'), 0.0) or 0.0
    gap_max = _to_float((payload or {}).get('gap_max'), 0.0) or 0.0
    if pace == 'instant':
        return pace, 0.0, 0.0
    if gap_min < 0 or gap_max < 0:
        raise ValueError('解锁间隔不能为负数')
    if gap_max < gap_min:
        gap_max = gap_min
    if gap_max > MAX_GAP_SECONDS:
        raise ValueError('单个间隔上限为 7 天')
    return pace, gap_min, gap_max


def _parse_target_time(payload):
    """校验定时时间戳（允许 0.5 秒误差），返回秒级时间。"""
    at = _to_float((payload or {}).get('at'))
    if at is None:
        raise ValueError('缺少定时时刻')
    if at < _now() - 0.5:
        raise ValueError('定时时刻已经过去了，请重新选择')
    if at > _now() + 370 * 86400:
        raise ValueError('定时时刻太远了')
    return at


def _new_job(payload):
    """按请求构造待执行任务记录（含解析出的成就键与初始进度）。"""
    app_id = (payload or {}).get('app_id')
    try:
        app_id = int(app_id)
    except (TypeError, ValueError):
        raise ValueError('缺少游戏 AppID')
    keys = _resolve_keys(app_id, payload)
    if not keys:
        raise ValueError('没有可解锁的成就')
    pace, gap_min, gap_max = _parse_gaps(payload)
    mode = str((payload or {}).get('mode') or 'count')
    if mode not in ('count', 'specified'):
        mode = 'count'
    order = str((payload or {}).get('order') or 'random')
    scope = str((payload or {}).get('scope') or 'all')
    now = _now()
    job = {
        'id': 'j' + uuid.uuid4().hex[:10],
        'kind': str((payload or {}).get('kind') or 'schedule'),
        'app_id': app_id,
        'game_name': str((payload or {}).get('game_name') or ''),
        'created_at': now,
        'updated_at': now,
        'at': _to_float((payload or {}).get('at'), now) or now,
        'pace': pace,
        'gap_min': gap_min,
        'gap_max': gap_max,
        'mode': mode,
        'scope': scope,
        'order': order,
        'count': 0 if mode == 'count' else len(keys),
        'keys': keys,
        'total': len(keys),
        'status': 'pending',
        'progress': {'done': 0, 'ok': 0, 'failed': 0, 'current': ''},
        'failures': [],
        'started_at': None,
        'finished_at': None,
        'error': '',
    }
    return job


# ---------------------------------------------------------------------------
# 后台任务执行
# ---------------------------------------------------------------------------

def _start_worker(job_id):
    """为任务启动独立后台线程，避免阻塞界面请求。"""
    with _lock:
        if job_id in _stop_events:
            return False
        stop_event = threading.Event()
        _stop_events[job_id] = stop_event
    thread = threading.Thread(target=_run_job, args=(job_id, stop_event),
                              name='sam-job-' + job_id, daemon=True)
    with _lock:
        _threads[job_id] = thread
    thread.start()
    return True


def _interruptible_sleep(stop_event, seconds):
    """可被停止事件打断的休眠；返回 True 表示期间收到停止信号。"""
    deadline = _now() + max(0.0, seconds)
    while True:
        if stop_event.is_set():
            return True
        remaining = deadline - _now()
        if remaining <= 0:
            return False
        stop_event.wait(min(0.2, remaining))


def _job_still_running(job_id, stop_event):
    """在任务循环中检查是否取消或状态已变化。"""
    if stop_event.is_set():
        return False
    with _lock:
        job = _job_by_id(job_id)
        return bool(job) and job.get('status') == 'running'


def _run_job(job_id, stop_event):
    """后台任务主体：按间隔逐个解锁成就并持续写回进度与失败明细。"""
    try:
        with _lock:
            job = _job_by_id(job_id)
            if not job or job.get('status') not in ('running', 'pending'):
                return
            job['status'] = 'running'
            if not job.get('started_at'):
                job['started_at'] = _now()
            job.setdefault('progress', {'done': 0, 'ok': 0, 'failed': 0, 'current': ''})
            job.setdefault('failures', [])
            app_id = job['app_id']
            keys = list(job.get('keys') or [])
            pace = job.get('pace')
            gap_min = float(job.get('gap_min') or 0.0)
            gap_max = float(job.get('gap_max') or 0.0)
            _save_locked()

        for index, key in enumerate(keys):
            if not _job_still_running(job_id, stop_event):
                break
            if index > 0 and pace == 'interval' and gap_max > 0:
                gap = random.uniform(gap_min, gap_max) if gap_max > gap_min else gap_min
                if _interruptible_sleep(stop_event, gap):
                    break
            if stop_event.is_set():
                break
            with _lock:
                current = _job_by_id(job_id)
                if current and current.get('status') == 'running':
                    current['progress']['current'] = key

            ok = True
            message = ''
            try:
                ok, message = _toggle_achievement(app_id, key, True)
            except Exception as error:  # noqa: BLE001 - 记录到任务失败列表
                ok = False
                message = str(error)

            with _lock:
                current = _job_by_id(job_id)
                if not current:
                    break
                progress = current.setdefault('progress', {'done': 0, 'ok': 0, 'failed': 0})
                progress['done'] = int(progress.get('done') or 0) + 1
                if ok:
                    progress['ok'] = int(progress.get('ok') or 0) + 1
                else:
                    progress['failed'] = int(progress.get('failed') or 0) + 1
                    failures = current.setdefault('failures', [])
                    if len(failures) < 50:
                        failures.append({'key': key, 'message': message})
                current['updated_at'] = _now()
                _save_locked()

        with _lock:
            current = _job_by_id(job_id)
            if current and current.get('status') == 'running':
                cancelled = stop_event.is_set() or bool(current.get('cancel_requested'))
                current['status'] = 'cancelled' if cancelled else 'done'
                current['finished_at'] = _now()
                current['updated_at'] = _now()
                current.pop('cancel_requested', None)
                _save_locked()
    except Exception as error:  # noqa: BLE001 - 任务线程不能抛出
        with _lock:
            current = _job_by_id(job_id)
            if current:
                current['status'] = 'failed'
                current['error'] = str(error)
                current['finished_at'] = _now()
                current['updated_at'] = _now()
                _save_locked()
    finally:
        with _lock:
            _stop_events.pop(job_id, None)
            _threads.pop(job_id, None)


def _scheduler_loop():
    """调度器主循环：到点启动定时任务，并周期清理过期任务。"""
    stop = _scheduler_stop
    while stop is not None and not stop.is_set():
        due = []
        next_at = None
        now = _now()
        with _lock:
            for job in _storage_jobs():
                if job.get('kind') == 'schedule' and job.get('status') == 'pending':
                    at = _to_float(job.get('at'), 0.0) or 0.0
                    if at <= now:
                        job['status'] = 'running'
                        job['started_at'] = now
                        job['updated_at'] = now
                        due.append(job['id'])
                    elif next_at is None or at < next_at:
                        next_at = at
            if due:
                _save_locked()
        for job_id in due:
            _start_worker(job_id)
        if due:
            continue
        wait = 0.25
        if next_at is not None:
            wait = max(0.005, min(0.25, next_at - _now()))
        stop.wait(wait)


# ---------------------------------------------------------------------------
# 本机 Steam 游戏库扫描（已安装 + 已拥有）
# ---------------------------------------------------------------------------

_appinfo_name_cache = {'key': None, 'names': {}}
_name_fill_lock = threading.Lock()
_name_fill = {'running': False, 'names': {}, 'failed': 0}


def _steam_name_store():
    """读取/初始化持久化游戏名称缓存。"""
    if _ctx is None:
        return {}
    with _lock:
        value = _ctx.storage.get('steam_names')
        if not isinstance(value, dict):
            value = {}
            _ctx.storage['steam_names'] = value
        return value


def _fill_app_name(appid):
    """从 Steam 商店 appdetails 接口获取单个游戏名，失败返回空串。"""
    url = ('https://store.steampowered.com/api/appdetails?appids=%d&l=schinese&cc=cn' % appid)
    request = urllib.request.Request(url, headers={
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
        'Accept': 'application/json',
    })
    try:
        with urllib.request.urlopen(request, timeout=4) as response:
            raw = response.read(200000).decode('utf-8', 'replace')
        data = json.loads(raw)
        entry = data.get(str(appid)) if isinstance(data, dict) else None
        if isinstance(entry, dict) and entry.get('success') and isinstance(entry.get('data'), dict):
            name = str(entry['data'].get('name') or '').strip()
            if name:
                return name
    except Exception:
        pass
    return ''


def _name_fill_worker(appids):
    """后台并发补全缺失游戏名并批量写回 storage。"""
    resolved = {}
    failed = 0
    try:
        workers = min(6, max(1, len(appids)))
        with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as pool:
            future_map = {pool.submit(_fill_app_name, appid): appid for appid in appids}
            for future in concurrent.futures.as_completed(future_map):
                appid = future_map[future]
                try:
                    name = future.result()
                except Exception:
                    name = ''
                if name:
                    resolved[str(appid)] = name
                    with _name_fill_lock:
                        _name_fill['names'][str(appid)] = name
                else:
                    failed += 1
    finally:
        if resolved:
            store = _steam_name_store()
            with _lock:
                for key, name in resolved.items():
                    store[key] = name
                _save_locked()
        with _name_fill_lock:
            _name_fill['failed'] = failed
            _name_fill['running'] = False


def _read_text(path):
    """读取文本文件并兼容 UTF-8/UTF-8-SIG/本地编码。"""
    with open(path, 'rb') as handle:
        raw = handle.read()
    for encoding in ('utf-8-sig', 'utf-8', 'mbcs', 'latin-1'):
        try:
            return raw.decode(encoding)
        except (UnicodeDecodeError, LookupError):
            continue
    return raw.decode('utf-8', 'replace')


def _parse_vdf_text(text):
    """解析 Steam 的文本 KeyValues VDF（localconfig / appmanifest / libraryfolders）。"""
    tokens = []
    i = 0
    n = len(text)
    while i < n:
        ch = text[i]
        if ch in ' \t\r\n\ufeff':
            i += 1
        elif ch == '/' and i + 1 < n and text[i + 1] == '/':
            j = text.find('\n', i)
            i = n if j < 0 else j + 1
        elif ch in '{}':
            tokens.append(ch)
            i += 1
        elif ch == '"':
            j = i + 1
            buf = []
            while j < n:
                c = text[j]
                if c == '\\' and j + 1 < n:
                    nxt = text[j + 1]
                    buf.append({'n': '\n', 't': '\t', '"': '"', '\\': '\\'}.get(nxt, nxt))
                    j += 2
                elif c == '"':
                    break
                else:
                    buf.append(c)
                    j += 1
            tokens.append(('s', ''.join(buf)))
            i = j + 1
        else:
            j = i
            while j < n and text[j] not in ' \t\r\n{}"':
                j += 1
            tokens.append(('s', text[i:j]))
            i = j
    pos = 0
    total = len(tokens)

    def parse_map():
        nonlocal pos
        out = {}
        while pos < total:
            token = tokens[pos]
            if token == '}':
                pos += 1
                return out
            if isinstance(token, tuple):
                key = token[1]
                pos += 1
                if pos >= total:
                    break
                val = tokens[pos]
                if val == '{':
                    pos += 1
                    out[key] = parse_map()
                elif isinstance(val, tuple):
                    out[key] = val[1]
                    pos += 1
                else:
                    pos += 1
            else:
                pos += 1
        return out

    result = {}
    while pos < total:
        token = tokens[pos]
        if isinstance(token, tuple):
            key = token[1]
            pos += 1
            if pos < total and tokens[pos] == '{':
                pos += 1
                result[key] = parse_map()
            elif pos < total and isinstance(tokens[pos], tuple):
                result[key] = tokens[pos][1]
                pos += 1
        else:
            pos += 1
    return result


def _walk_dict(data, *keys):
    """沿 VDF 解析树的键路径逐层向下取子节点。"""
    cur = data
    for key in keys:
        if not isinstance(cur, dict):
            return None
        cur = cur.get(key)
    return cur


def _parse_appinfo_map(data, off, keys, depth=0):
    """解析新版 appinfo 分片中的二进制 VDF 记录（键名用 4 字节索引引用）。"""
    if depth > 32:
        raise ValueError('appinfo nesting too deep')
    size = len(data)
    out = {}
    while True:
        if off >= size:
            raise ValueError('appinfo eof')
        kind = data[off]
        off += 1
        if kind == 0x08:
            return out, off
        if off + 4 > size:
            raise ValueError('appinfo truncated key index')
        (index,) = struct.unpack_from('<I', data, off)
        off += 4
        if index >= len(keys):
            raise ValueError('appinfo bad key index')
        key = keys[index]
        if kind == 0x00:
            value, off = _parse_appinfo_map(data, off, keys, depth + 1)
        elif kind == 0x01:
            end = data.find(b'\x00', off)
            if end < 0:
                raise ValueError('appinfo unterminated string')
            value = data[off:end].decode('utf-8', 'replace')
            off = end + 1
        elif kind == 0x02:
            if off + 4 > size:
                raise ValueError('appinfo truncated int32')
            value, = struct.unpack_from('<i', data, off)
            off += 4
        elif kind == 0x03:
            if off + 4 > size:
                raise ValueError('appinfo truncated float')
            value, = struct.unpack_from('<f', data, off)
            off += 4
        elif kind == 0x07:
            if off + 8 > size:
                raise ValueError('appinfo truncated uint64')
            value, = struct.unpack_from('<Q', data, off)
            off += 8
        elif kind == 0x0a:
            if off + 8 > size:
                raise ValueError('appinfo truncated int64')
            value, = struct.unpack_from('<q', data, off)
            off += 8
        else:
            raise ValueError('appinfo unknown type %#x' % kind)
        out[key] = value


def _parse_appinfo_chunk(path):
    """解析 appcache/appinfo 单个二进制 VDF 分块，提取 AppID、名称和类型。"""
    with open(path, 'rb') as handle:
        data = handle.read()
    if len(data) < 64:
        return {}
    start = data.find(b'appinfo\x00')
    if start < 0:
        return {}
    (key_count,) = struct.unpack_from('<I', data, 24)
    if key_count <= 0 or key_count > 200000:
        return {}
    keys = []
    off = start
    for _ in range(key_count):
        if off >= len(data) or data[off] == 0:
            return {}
        end = data.find(b'\x00', off, min(len(data), off + 512))
        if end < 0:
            return {}
        try:
            keys.append(data[off:end].decode('ascii'))
        except UnicodeDecodeError:
            return {}
        off = end + 1
    pos = off + 25  # 20 字节 SHA1 + 5 字节占位
    total = len(data)
    result = {}
    while pos < total:
        entry, end = _parse_appinfo_map(data, pos, keys)
        appid = entry.get('appid')
        if isinstance(appid, int) and appid > 0:
            common = entry.get('common')
            common = common if isinstance(common, dict) else {}
            result[appid] = {
                'name': str(common.get('name') or ''),
                'type': str(common.get('type') or ''),
            }
        if end < total and data[end] == 0x08:
            end += 1
        pos = end + 25
    return result


def _steam_appinfo_names(steam_root):
    """扫描本机 Steam appinfo 缓存，返回 {appid: {name,type}}。"""
    folder = os.path.join(steam_root, 'appcache', 'appinfo')
    paths = sorted(glob.glob(os.path.join(folder, '*.vdf')))
    if not paths:
        return {}
    key = None
    try:
        key = tuple((os.path.basename(p), os.path.getsize(p), os.path.getmtime(p)) for p in paths)
    except OSError:
        key = None
    cache = _appinfo_name_cache
    if key is not None and cache.get('key') == key:
        return cache.get('names') or {}
    names = {}
    for path in paths:
        try:
            names.update(_parse_appinfo_chunk(path))
        except Exception:
            continue
    if key is not None:
        cache['key'] = key
        cache['names'] = names
    return names


def _steam_looks_like_root(path):
    if not path or not os.path.isdir(path):
        return False
    if not os.path.isdir(os.path.join(path, 'steamapps')):
        return False
    if os.path.isfile(os.path.join(path, 'steam.exe')) or os.path.isfile(os.path.join(path, 'steam.sh')):
        return True
    if os.path.isdir(os.path.join(path, 'config')) and os.path.isdir(os.path.join(path, 'userdata')):
        return True
    return False


def _steam_fixed_drive(root):
    try:
        import ctypes
        return ctypes.windll.kernel32.GetDriveTypeW(root) == 3
    except Exception:
        try:
            return os.path.isdir(root)
        except OSError:
            return False


def _steam_candidate_roots():
    candidates = []
    for env_name in ('STEAM_PATH', 'STEAM_DIR'):
        value = os.environ.get(env_name)
        if value:
            candidates.append(value)
    try:
        import winreg
        probes = (
            (winreg.HKEY_CURRENT_USER, r'Software\Valve\Steam', 'SteamPath'),
            (winreg.HKEY_LOCAL_MACHINE, r'SOFTWARE\WOW6432Node\Valve\Steam', 'InstallPath'),
            (winreg.HKEY_LOCAL_MACHINE, r'SOFTWARE\Valve\Steam', 'InstallPath'),
        )
        for hive, subkey, value_name in probes:
            try:
                with winreg.OpenKey(hive, subkey) as key:
                    value, _ = winreg.QueryValueEx(key, value_name)
                if value:
                    candidates.append(str(value))
            except Exception:
                continue
    except Exception:
        pass
    for var in ('ProgramFiles(x86)', 'ProgramFiles'):
        base = os.environ.get(var)
        if base:
            candidates.append(os.path.join(base, 'Steam'))
    for drive in 'CDEFGHIJKLMNOPQRSTUVWXYZ':
        base = drive + ':\\'
        if not _steam_fixed_drive(base):
            continue
        for rel in (r'Program Files (x86)\Steam', r'Program Files\Steam', 'Steam', r'Games\Steam', 'SteamLibrary'):
            candidates.append(os.path.join(base, rel))
    seen = set()
    result = []
    for path in candidates:
        try:
            norm = os.path.normpath(str(path).strip().strip('"'))
        except Exception:
            continue
        key = norm.lower()
        if key and key not in seen:
            seen.add(key)
            result.append(norm)
    return result


def _steam_resolve_root(explicit=''):
    """确定 Steam 安装根目录：优先显式参数，其次注册表与常见盘符。"""
    if explicit:
        try:
            path = os.path.normpath(str(explicit).strip().strip('"'))
        except Exception:
            path = ''
        if _steam_looks_like_root(path):
            return path
    for candidate in _steam_candidate_roots():
        if _steam_looks_like_root(candidate):
            return candidate
    return ''


def _steam_library_info(steam_root):
    """读取 libraryfolders.vdf，返回库目录列表与库内已安装 AppID。"""
    roots = [steam_root]
    app_ids = set()
    path = os.path.join(steam_root, 'steamapps', 'libraryfolders.vdf')
    try:
        data = _parse_vdf_text(_read_text(path))
    except Exception:
        return roots, app_ids
    folders = data.get('libraryfolders')
    if not isinstance(folders, dict):
        return roots, app_ids
    for key, value in folders.items():
        folder = ''
        if isinstance(value, dict):
            folder = str(value.get('path') or '')
            apps = value.get('apps')
            if isinstance(apps, dict):
                for app_id in apps.keys():
                    if str(app_id).isdigit():
                        app_ids.add(int(str(app_id)))
        elif isinstance(value, str) and str(key).isdigit():
            folder = value
        if folder:
            try:
                norm = os.path.normpath(folder)
            except Exception:
                norm = ''
            if norm and all(norm.lower() != root.lower() for root in roots):
                roots.append(norm)
    return roots, app_ids


def _steam_install_manifests(roots):
    """解析 steamapps/appmanifest_*.acf，返回本机已安装游戏信息。"""
    manifests = {}
    for root in roots:
        pattern = os.path.join(root, 'steamapps', 'appmanifest_*.acf')
        for path in glob.glob(pattern):
            try:
                data = _parse_vdf_text(_read_text(path))
            except Exception:
                continue
            state = data.get('AppState') if isinstance(data.get('AppState'), dict) else data
            if not isinstance(state, dict):
                continue
            raw_id = state.get('appid')
            if raw_id is None:
                base = os.path.basename(path)
                raw_id = base.replace('appmanifest_', '').replace('.acf', '')
            try:
                appid = int(str(raw_id))
            except (TypeError, ValueError):
                continue
            if appid <= 0:
                continue
            try:
                flags = int(str(state.get('StateFlags') or '0'))
            except (TypeError, ValueError):
                flags = 4
            installed = bool(flags & 4)
            name = str(state.get('name') or '').strip()
            try:
                size_bytes = int(float(str(state.get('SizeOnDisk') or '0')))
            except (TypeError, ValueError):
                size_bytes = 0
            prev = manifests.get(appid)
            if prev:
                prev['installed'] = prev['installed'] or installed
                if not prev['name'] and name:
                    prev['name'] = name
                prev['size_bytes'] = max(prev['size_bytes'], size_bytes)
            else:
                manifests[appid] = {
                    'name': name,
                    'installed': installed,
                    'size_bytes': size_bytes,
                }
    return manifests


def _steam_owned_ids(steam_root, manifests, library_app_ids):
    """汇总所有账号 localconfig 中记录过的 AppID（用于兼容历史库）。"""
    owned = set(manifests.keys())
    # 只看当前登录账号的 localconfig 与库缓存；其它账号的残留不能算进当前库。
    account_id = _steam_active_account_id(steam_root)
    paths = []
    if account_id is not None:
        active_path = os.path.join(steam_root, 'userdata', str(account_id),
                                   'config', 'localconfig.vdf')
        if os.path.isfile(active_path):
            paths.append(active_path)
    if not paths:
        candidates = glob.glob(os.path.join(
            steam_root, 'userdata', '*', 'config', 'localconfig.vdf'))
        if candidates:
            candidates.sort(key=lambda p: os.path.getmtime(p), reverse=True)
            paths.append(candidates[0])
    for path in paths:
        try:
            data = _parse_vdf_text(_read_text(path))
        except Exception:
            continue
        apps = _walk_dict(data, 'UserLocalConfigStore', 'Software', 'Valve', 'Steam', 'apps')
        if isinstance(apps, dict):
            for key in apps.keys():
                if str(key).isdigit():
                    appid = int(str(key))
                    if appid > 0:
                        owned.add(appid)
    if account_id is not None:
        cache_dir = os.path.join(steam_root, 'userdata', str(account_id),
                                 'config', 'librarycache')
        try:
            names = os.listdir(cache_dir)
        except OSError:
            names = []
        for name in names:
            base = os.path.splitext(str(name))[0]
            if base.isdigit():
                appid = int(base)
                if appid > 0:
                    owned.add(appid)
    return owned


def _steam_game_type(raw_type):
    """把 Steam appinfo 的类型字段映射为 game/demo/mod/other。"""
    kind = str(raw_type or '').strip().lower()
    if not kind or kind == 'game':
        return 'game'
    if 'demo' in kind:
        return 'demo'
    if 'mod' in kind:
        return 'mod'
    return 'other'


def _scan_steam(steam_dir=None):
    """扫描本机 Steam 已安装与已拥有游戏，合并来源、类型和大小信息。"""
    root = _steam_resolve_root(str(steam_dir or '').strip())
    if not root:
        return {
            'ok': False,
            'message': '没有找到本机 Steam 安装目录',
            'items': [],
            'warnings': [],
            'steam_dir': '',
        }
    warnings = []
    roots, library_app_ids = _steam_library_info(root)
    manifests = _steam_install_manifests(roots)
    owned = _steam_owned_ids(root, manifests, library_app_ids)
    names = dict(_steam_appinfo_names(root))
    cached_names = _steam_name_store()
    if cached_names:
        for key, value in list(cached_names.items()):
            try:
                cached_id = int(key)
            except (TypeError, ValueError):
                continue
            text = str(value or '').strip()
            if not text:
                continue
            entry = names.get(cached_id)
            if not isinstance(entry, dict):
                names[cached_id] = {'name': text, 'type': ''}
            elif not entry.get('name'):
                entry['name'] = text
    if owned and not names:
        warnings.append('未能读取 appinfo 缓存，游戏名称可能只能显示 AppID')
    schema_ids = set()
    try:
        for name in os.listdir(os.path.join(root, 'appcache', 'stats')):
            if name.startswith('UserGameStatsSchema_') and name.endswith('.bin'):
                mid = name[len('UserGameStatsSchema_'):-4]
                if mid.isdigit():
                    schema_ids.add(int(mid))
    except OSError:
        pass
    web_ids = set()
    account_id = _steam_active_account_id(root)
    if account_id is not None:
        cache_dir = os.path.join(root, 'userdata', str(account_id), 'config', 'librarycache')
        try:
            for name in os.listdir(cache_dir):
                base = os.path.splitext(name)[0]
                if base.isdigit():
                    web_ids.add(int(base))
        except OSError:
            pass
    strong_ids = set(manifests.keys()) | schema_ids | web_ids
    candidate_ids = [appid for appid in sorted(owned) if appid not in _NON_GAME_STEAM_IDS]
    subscribed = _steam_subscribed_ids(candidate_ids)
    if subscribed is not None:
        candidate_ids = [appid for appid in candidate_ids
                         if appid in subscribed or appid in strong_ids]
    items = []
    missing_names = 0
    for appid in candidate_ids:
        info = names.get(appid)
        info = info if isinstance(info, dict) else {}
        manifest = manifests.get(appid)
        manifest = manifest if isinstance(manifest, dict) else {}
        name = str(info.get('name') or manifest.get('name') or '').strip()
        if not name:
            missing_names += 1
        raw_type = info.get('type') or ''
        items.append({
            'appid': appid,
            'name': name or ('AppID %d' % appid),
            'type': _steam_game_type(raw_type) if raw_type else 'game',
            'installed': bool(manifest.get('installed')),
            'size_bytes': int(manifest.get('size_bytes') or 0),
            'source': 'steam',
            'owned': True,
        })
    if missing_names:
        warnings.append('%d 个游戏缺少本地名称缓存，已用 AppID 占位' % missing_names)
    installed_count = sum(1 for item in items if item['installed'])
    return {
        'ok': True,
        'steam_dir': root,
        'libraries': roots,
        'items': items,
        'counts': {
            'total': len(items),
            'installed': installed_count,
            'named': len(items) - missing_names,
        },
        'warnings': warnings,
    }


# ---------------------------------------------------------------------------
# 成就定义兜底：本地 schema 缓存缺失时用社区数据 + 直接读写进度文件
# ---------------------------------------------------------------------------

# Steam 二进制 KeyValues（BKV）类型码：0=object, 1=string, 2=int32, 3=float,
# 4=uint32, 5=wstring(UTF-16LE), 6=color(4 bytes), 7=uint64, 8=结束符, 9=int64。
_BKV_END = 0x08
_FALLBACK_SCHEMA_TTL = 600.0
_FALLBACK_HTTP_TIMEOUT = 10.0
_FALLBACK_SCHEMA_CACHE = {}
_FALLBACK_SCHEMA_LOCK = threading.Lock()
_PROFILE_UNLOCK_TTL = 120.0
_PROFILE_UNLOCK_CACHE = {}
_PROFILE_UNLOCK_LOCK = threading.Lock()


def _bkv_read_cstr(data, off, end):
    """从二进制 VDF 数据中读取以 NUL 结尾的 UTF-8 字符串。"""
    stop = data.find(b'\x00', off, end)
    if stop < 0:
        raise ValueError('BKV 字符串未结束')
    return data[off:stop].decode('utf-8', 'replace'), stop + 1


def _bkv_parse_nodes(data, off, end, depth=0):
    """递归解析二进制 KeyValues 节点树，返回 [type, key, value] 列表。"""
    if depth > 32:
        raise ValueError('BKV 嵌套过深')
    nodes = []
    while off < end:
        kind = data[off]
        off += 1
        if kind == _BKV_END:
            return nodes, off, True
        key, off = _bkv_read_cstr(data, off, end)
        if kind == 0x00:
            value, off, closed = _bkv_parse_nodes(data, off, end, depth + 1)
            if not closed:
                raise ValueError('BKV 节点未闭合')
        elif kind == 0x01:
            value, off = _bkv_read_cstr(data, off, end)
        elif kind == 0x02:
            if off + 4 > end:
                raise ValueError('BKV 数据截断')
            value, = struct.unpack_from('<i', data, off)
            off += 4
        elif kind == 0x03:
            if off + 4 > end:
                raise ValueError('BKV 数据截断')
            value, = struct.unpack_from('<f', data, off)
            off += 4
        elif kind == 0x04:
            if off + 4 > end:
                raise ValueError('BKV 数据截断')
            value, = struct.unpack_from('<I', data, off)
            off += 4
        elif kind == 0x05:
            stop = off
            while stop + 1 < end and data[stop:stop + 2] != b'\x00\x00':
                stop += 2
            if stop + 1 >= end:
                raise ValueError('BKV 宽字符串未结束')
            value = data[off:stop].decode('utf-16-le', 'replace')
            off = stop + 2
        elif kind == 0x06:
            if off + 4 > end:
                raise ValueError('BKV 数据截断')
            value = bytes(data[off:off + 4])
            off += 4
        elif kind == 0x07:
            if off + 8 > end:
                raise ValueError('BKV 数据截断')
            value, = struct.unpack_from('<Q', data, off)
            off += 8
        elif kind == 0x09:
            if off + 8 > end:
                raise ValueError('BKV 数据截断')
            value, = struct.unpack_from('<q', data, off)
            off += 8
        else:
            raise ValueError('不支持的 BKV 类型 %#x' % kind)
        nodes.append([kind, key, value])
    return nodes, off, False


def _bkv_encode_nodes(nodes, out):
    """把节点树编码回二进制 KeyValues 字节流。"""
    for kind, key, value in nodes:
        out.append(int(kind))
        out.extend(str(key).encode('utf-8', 'replace'))
        out.append(0)
        if kind == 0x00:
            _bkv_encode_nodes(value, out)
            out.append(_BKV_END)
        elif kind == 0x01:
            out.extend(str(value).encode('utf-8', 'replace'))
            out.append(0)
        elif kind == 0x02:
            out.extend(struct.pack('<i', int(value)))
        elif kind == 0x03:
            out.extend(struct.pack('<f', float(value)))
        elif kind == 0x04:
            out.extend(struct.pack('<I', int(value)))
        elif kind == 0x05:
            out.extend(str(value).encode('utf-16-le', 'replace'))
            out.extend(b'\x00\x00')
        elif kind == 0x06:
            raw = bytes(value)
            out.extend(raw + b'\x00' * max(0, 4 - len(raw)))
        elif kind == 0x07:
            out.extend(struct.pack('<Q', int(value)))
        elif kind == 0x09:
            out.extend(struct.pack('<q', int(value)))
        else:
            raise ValueError('不支持的 BKV 类型 %#x' % kind)


def _bkv_child(nodes, key, kind=None):
    """在节点列表中按键或类型查找子节点。"""
    for node in nodes:
        if node[1] == key and (kind is None or node[0] == kind):
            return node
    return None


def _bkv_section(nodes, key, create=False):
    """获取（可选创建）指定键的 object 类型子节点。"""
    node = _bkv_child(nodes, key, 0x00)
    if node is None and create:
        node = [0x00, key, []]
        nodes.append(node)
    return node[2] if node is not None else None


def _bkv_int_node(nodes, key, create=False, default=0):
    """获取（可选创建）指定键的 int32 类型子节点。"""
    node = _bkv_child(nodes, key, 0x02)
    if node is None and create:
        node = [0x02, key, int(default)]
        nodes.append(node)
    return node


def _bkv_pick_text(node):
    """从本地化文本节点里优先取简中/繁中/英文文本。"""
    if node is None:
        return ''
    kind, _, value = node
    if kind in (0x01, 0x05):
        return str(value or '')
    if kind != 0x00:
        return ''
    text_map = {}
    for child in value:
        if child[0] in (0x01, 0x05):
            text = str(child[2] or '').strip()
            if text:
                text_map.setdefault(str(child[1]).lower(), text)
    for lang in ('schinese', 'tchinese', 'english'):
        if text_map.get(lang):
            return text_map[lang]
    for child in value:
        key = str(child[1]).lower()
        if child[0] in (0x01, 0x05) and key != 'token' and str(child[2] or '').strip():
            return str(child[2]).strip()
    return ''


def _bkv_int_value(node, default=0):
    """读取 int32 节点数值，节点缺失或非法时返回默认值。"""
    if node is None:
        return default
    try:
        return int(node[2])
    except (TypeError, ValueError):
        return default


def _steam_active_account_id(steam_root):
    valid_ids = []
    userdata = os.path.join(steam_root, 'userdata')
    if os.path.isdir(userdata):
        for entry in os.listdir(userdata):
            if str(entry).isdigit():
                valid_ids.append(int(entry))
    candidates = []
    loginusers = os.path.join(steam_root, 'config', 'loginusers.vdf')
    if os.path.isfile(loginusers):
        try:
            data = _parse_vdf_text(_read_text(loginusers))
            users = _walk_dict(data, 'users') or {}
            if isinstance(users, dict):
                for steam_id, info in users.items():
                    text = str(steam_id)
                    if not text.isdigit() or not isinstance(info, dict):
                        continue
                    account_id = int(text) - 76561197960265728
                    if account_id <= 0:
                        continue
                    auto = 1 if _to_bool(info.get('AutoLogin')) else 0
                    recent = 1 if _to_bool(info.get('MostRecent')) else 0
                    stamp = _to_float(info.get('Timestamp') or info.get('timestamp'), 0.0) or 0.0
                    candidates.append((auto, recent, stamp, account_id))
        except Exception:
            pass
    candidates.sort(reverse=True)
    for _, _, _, account_id in candidates:
        if account_id in valid_ids:
            return account_id
    if valid_ids:
        def _mtime(account_id):
            try:
                return os.path.getmtime(os.path.join(userdata, str(account_id)))
            except OSError:
                return 0.0
        valid_ids.sort(key=_mtime, reverse=True)
        return valid_ids[0]
    if candidates:
        return candidates[0][3]
    return None


def _steam_progress_path(steam_root, account_id, app_id):
    """定位指定账号与游戏的进度文件，优先最近修改的 legacy/modern 文件。"""
    legacy = os.path.join(steam_root, 'appcache', 'stats',
                          'UserGameStats_%d_%d.bin' % (account_id, app_id))
    modern = os.path.join(steam_root, 'userdata', str(account_id), str(app_id),
                          'stats', 'UserGameStats.bin')
    found = []
    for path in (legacy, modern):
        try:
            if os.path.isfile(path) and os.path.getsize(path) > 0:
                found.append((os.path.getmtime(path), path))
        except OSError:
            continue
    if found:
        found.sort(key=lambda item: item[0], reverse=True)
        return found[0][1], True
    return legacy, False


def _empty_progress_tree():
    """构造只有 cache/PendingChanges 字段的空进度树。"""
    return [[0x00, 'cache', [[0x02, 'crc', 0], [0x02, 'PendingChanges', 0]]]]


def _load_progress_tree(path, allow_empty=False):
    """读取并解析 Steam 进度二进制文件，失败返回 None 或空树。"""
    if not os.path.isfile(path) or os.path.getsize(path) <= 0:
        return _empty_progress_tree() if allow_empty else None
    try:
        with open(path, 'rb') as handle:
            data = handle.read()
        nodes, _, _ = _bkv_parse_nodes(data, 0, len(data))
        if _bkv_child(nodes, 'cache', 0x00) is None:
            raise ValueError('进度文件缺少 cache 节点')
        return nodes
    except Exception:
        return _empty_progress_tree() if allow_empty else None


def _read_progress_state(steam_root, app_id):
    """读取进度文件，返回每个成就组的位掩码与解锁时间戳。"""
    account_id = _steam_active_account_id(steam_root)
    if account_id is None:
        return {}, {}
    path, exists = _steam_progress_path(steam_root, account_id, app_id)
    if not exists:
        return {}, {}
    nodes = _load_progress_tree(path)
    if not nodes:
        return {}, {}
    cache = _bkv_child(nodes, 'cache', 0x00)
    if cache is None:
        return {}, {}
    group_masks = {}
    group_times = {}
    for node in cache[2]:
        if node[0] != 0x00 or not str(node[1]).isdigit():
            continue
        group_id = int(node[1])
        children = node[2]
        data_node = _bkv_child(children, 'data', 0x02)
        if data_node is not None:
            try:
                group_masks[group_id] = int(data_node[2]) & 0xFFFFFFFF
            except (TypeError, ValueError):
                pass
        times_node = _bkv_child(children, 'AchievementTimes', 0x00)
        if times_node is not None:
            times = {}
            for child in times_node[2]:
                if child[0] == 0x02 and str(child[1]).isdigit():
                    try:
                        times[int(child[1])] = int(child[2])
                    except (TypeError, ValueError):
                        pass
            if times:
                group_times[group_id] = times
    return group_masks, group_times


def _write_progress_changes(app_id, changes):
    """把成就开关改动写回本地进度文件，必要时先按公开资料补种已有解锁。"""
    root = _steam_resolve_root('')
    if not root:
        raise ValueError('找不到 Steam 安装目录')
    account_id = _steam_active_account_id(root)
    if account_id is None:
        raise ValueError('找不到 Steam 账号目录')
    path, _ = _steam_progress_path(root, account_id, app_id)
    try:
        existed = os.path.isfile(path) and os.path.getsize(path) > 0
    except OSError:
        existed = False
    nodes = _load_progress_tree(path, allow_empty=True)
    if nodes is None:
        raise ValueError('无法读取 Steam 进度文件')
    cache = _bkv_section(nodes, 'cache', create=True)
    now_ts = int(_now())
    if not existed:
        # 进度文件尚未被 Steam 下载时，先用社区个人成就页里的已有解锁初始化，
        # 避免插件直接创建文件写新解锁时丢掉之前已经解锁的成就。
        try:
            seeded = _fetch_profile_unlocked(app_id)
        except Exception:
            seeded = {}
        for seed_key, info in seeded.items():
            try:
                key_int = int(seed_key)
            except (TypeError, ValueError):
                continue
            if not isinstance(info, (tuple, list)) or not info or not info[0]:
                continue
            group_id = key_int >> 8
            bit = key_int & 0xFF
            if group_id <= 0 or bit < 0 or bit > 31:
                continue
            group = _bkv_section(cache, str(group_id), create=True)
            data_node = _bkv_int_node(group, 'data', create=True, default=0)
            current = int(data_node[2]) & 0xFFFFFFFF
            updated = current | (1 << bit)
            if updated >= 0x80000000:
                updated -= 0x100000000
            data_node[2] = updated
            stamp = 0
            if len(info) > 1 and info[1]:
                try:
                    stamp = int(info[1])
                except (TypeError, ValueError):
                    stamp = 0
            times_node = _bkv_child(group, 'AchievementTimes', 0x00)
            if times_node is None:
                times_node = [0x00, 'AchievementTimes', []]
                group.append(times_node)
            bit_key = str(bit)
            entry = _bkv_child(times_node[2], bit_key, 0x02)
            if entry is None:
                times_node[2].append([0x02, bit_key, stamp or now_ts])
            elif stamp:
                entry[2] = stamp
    for group_id, bit, unlock in changes:
        group_id = int(group_id)
        bit = int(bit)
        if group_id <= 0 or bit < 0 or bit > 31:
            raise ValueError('无效的成就位置')
        group = _bkv_section(cache, str(group_id), create=True)
        data_node = _bkv_int_node(group, 'data', create=True, default=0)
        mask = 1 << bit
        current = int(data_node[2]) & 0xFFFFFFFF
        updated = (current | mask) if unlock else (current & (~mask & 0xFFFFFFFF))
        if updated >= 0x80000000:
            updated -= 0x100000000
        data_node[2] = updated
        times_node = _bkv_child(group, 'AchievementTimes', 0x00)
        bit_key = str(bit)
        if unlock:
            if times_node is None:
                times_node = [0x00, 'AchievementTimes', []]
                group.append(times_node)
            entry = _bkv_child(times_node[2], bit_key, 0x02)
            if entry is None:
                times_node[2].append([0x02, bit_key, now_ts])
            else:
                entry[2] = now_ts
        elif times_node is not None:
            entry = _bkv_child(times_node[2], bit_key, 0x02)
            if entry is not None:
                times_node[2].remove(entry)
            if not times_node[2]:
                group.remove(times_node)
    pending = _bkv_int_node(cache, 'PendingChanges', create=True, default=0)
    pending[2] = 1
    out = bytearray()
    _bkv_encode_nodes(nodes, out)
    out.append(_BKV_END)
    folder = os.path.dirname(path)
    if folder and not os.path.isdir(folder):
        os.makedirs(folder, exist_ok=True)
    tmp_path = path + '.sam.tmp'
    try:
        with open(tmp_path, 'wb') as handle:
            handle.write(out)
            handle.flush()
            try:
                os.fsync(handle.fileno())
            except OSError:
                pass
        os.replace(tmp_path, path)
    finally:
        try:
            if os.path.exists(tmp_path):
                os.remove(tmp_path)
        except OSError:
            pass


def _steam_schema_path(steam_root, app_id):
    """返回本机成就定义 schema 文件路径。"""
    return os.path.join(steam_root, 'appcache', 'stats',
                        'UserGameStatsSchema_%d.bin' % int(app_id))


def _host_schema_available(app_id):
    """判断宿主侧是否能读取该游戏的本地成就定义。"""
    root = _steam_resolve_root('')
    if not root:
        return False
    try:
        path = _steam_schema_path(root, app_id)
        return os.path.isfile(path) and os.path.getsize(path) > 0
    except OSError:
        return False


def _entries_from_local_schema(steam_root, app_id):
    """从本机 schema 解析成就条目（内部 key、分组位、API 名、标题、图标和百分比）。"""
    path = _steam_schema_path(steam_root, app_id)
    if not os.path.isfile(path) or os.path.getsize(path) <= 0:
        return []
    try:
        with open(path, 'rb') as handle:
            data = handle.read()
        root_nodes, _, _ = _bkv_parse_nodes(data, 0, len(data))
    except Exception:
        return []
    app_node = _bkv_child(root_nodes, str(int(app_id)), 0x00)
    if app_node is None and root_nodes and root_nodes[0][0] == 0x00:
        app_node = root_nodes[0]
    if app_node is None:
        return []
    stats = _bkv_section(app_node[2], 'stats')
    if stats is None:
        return []
    entries = []
    for group_node in stats:
        if group_node[0] != 0x00 or not str(group_node[1]).isdigit():
            continue
        group_id = int(group_node[1])
        bits = _bkv_section(group_node[2], 'bits')
        if bits is None:
            continue
        for bit_node in bits:
            if bit_node[0] != 0x00 or not str(bit_node[1]).isdigit():
                continue
            bit_index = int(bit_node[1])
            children = bit_node[2]
            name_node = _bkv_child(children, 'name')
            api_name = ''
            if name_node is not None and name_node[0] in (0x01, 0x05):
                api_name = str(name_node[2] or '').strip()
            if not api_name:
                continue
            display = _bkv_section(children, 'display') or []
            title = _bkv_pick_text(_bkv_child(display, 'name')) or api_name
            desc = _bkv_pick_text(_bkv_child(display, 'desc'))
            hidden = bool(_bkv_int_value(_bkv_child(display, 'hidden'), 0))
            icon_node = _bkv_child(display, 'icon')
            gray_node = _bkv_child(display, 'icon_gray')
            icon = (str(icon_node[2] or '').strip()
                    if icon_node is not None and icon_node[0] in (0x01, 0x05) else '')
            icon_gray = (str(gray_node[2] or '').strip()
                         if gray_node is not None and gray_node[0] in (0x01, 0x05) else '')
            entries.append({
                'key': group_id * 256 + bit_index,
                'group': group_id,
                'bit': bit_index,
                'api_name': api_name,
                'title': title,
                'desc': desc,
                'hidden': hidden,
                'icon': icon,
                'icon_gray': icon_gray,
                'percent': None,
            })
    return entries


def _http_get_text(url, timeout):
    """发起简单 GET 请求并返回文本，失败抛出异常由调用方兜底。"""
    request = urllib.request.Request(url, headers={
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
                      '(KHTML, like Gecko) Chrome/120.0 Safari/537.36',
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
    })
    with urllib.request.urlopen(request, timeout=timeout) as response:
        raw = response.read()
    return raw.decode('utf-8', 'replace')


def _search_app_payload(obj, app_id, depth=0):
    """在 SSR JSON 中按 AppID 定位游戏统计 payload。"""
    if depth > 12:
        return None
    if isinstance(obj, dict):
        if obj.get('appid') == app_id and isinstance(obj.get('groups'), list):
            return obj
        for value in obj.values():
            found = _search_app_payload(value, app_id, depth + 1)
            if found is not None:
                return found
    elif isinstance(obj, list):
        for value in obj:
            found = _search_app_payload(value, app_id, depth + 1)
            if found is not None:
                return found
    elif isinstance(obj, str):
        if len(obj) > 60 and ('"groups"' in obj) and ('"appid":%d' % app_id) in obj:
            try:
                parsed = json.loads(obj)
            except Exception:
                return None
            return _search_app_payload(parsed, app_id, depth + 1)
    return None


def _extract_community_payload(html, app_id):
    """提取并解析 Steam 社区成就统计页里的 SSR 数据。"""
    # 首选：解析页面自带的 <script id="valve-ssr-data"> JSON（没有二次转义问题）
    marker = 'id="valve-ssr-data"'
    idx = html.find(marker)
    if idx >= 0:
        start_tag = html.find('>', idx)
        end_tag = html.find('</script>', start_tag)
        if start_tag >= 0 and end_tag > start_tag:
            try:
                ssr = json.loads(html[start_tag + 1:end_tag].strip())
                found = _search_app_payload(ssr, int(app_id))
                if found is not None:
                    return found
            except Exception:
                pass
    # 兜底：直接在 HTML 转义文本里找 appid 对象
    marker = '"appid":%d' % int(app_id)
    for text in (html, html.replace('\\"', '"')):
        start_pos = 0
        while True:
            pos = text.find(marker, start_pos)
            if pos < 0:
                break
            brace = text.rfind('{', 0, pos)
            if brace >= 0:
                try:
                    obj, _ = json.JSONDecoder().raw_decode(text[brace:])
                    if (isinstance(obj, dict) and obj.get('appid') == int(app_id)
                            and isinstance(obj.get('groups'), list)):
                        return obj
                except Exception:
                    pass
            start_pos = pos + 1
    return None


def _entries_from_community_payload(payload):
    """把社区统计 payload 转成与本地 schema 相同结构的成就条目。"""
    entries = []
    if not isinstance(payload, dict):
        return entries
    for group in payload.get('groups') or []:
        if not isinstance(group, dict):
            continue
        for item in group.get('achievements') or []:
            if not isinstance(item, dict):
                continue
            try:
                internal_key = int(item.get('internal_key'))
            except (TypeError, ValueError):
                continue
            if internal_key <= 0:
                continue
            api_name = str(item.get('api_name') or '').strip()
            if not api_name:
                continue
            title = str(item.get('name') or '').strip() or api_name
            entries.append({
                'key': internal_key,
                'group': internal_key >> 8,
                'bit': internal_key & 0xFF,
                'api_name': api_name,
                'title': title,
                'desc': str(item.get('description') or '').strip(),
                'hidden': bool(item.get('hidden')),
                'icon': str(item.get('icon_achieved') or '').strip(),
                'icon_gray': str(item.get('icon_unachieved') or '').strip(),
                'percent': None,
            })
    return entries


def _fetch_global_percentages(app_id):
    """获取游戏全球成就解锁率，补充社区兜底条目的稀有度。"""
    url = ('https://api.steampowered.com/ISteamUserStats/'
           'GetGlobalAchievementPercentagesForApp/v2/?gameid=%d' % int(app_id))
    try:
        text = _http_get_text(url, min(6.0, _FALLBACK_HTTP_TIMEOUT))
        data = json.loads(text)
        items = _walk_dict(data, 'achievementpercentages', 'achievements') or []
        result = {}
        for item in items:
            if isinstance(item, dict) and item.get('name'):
                value = _to_float(item.get('percent'))
                if value is not None:
                    result[str(item['name'])] = value
        return result
    except Exception:
        return {}


def _fetch_community_entries(app_id):
    """无本地 schema 时从社区统计页构造成就定义记录。"""
    url = 'https://steamcommunity.com/stats/%d/achievements/?l=schinese' % int(app_id)
    html = _http_get_text(url, _FALLBACK_HTTP_TIMEOUT)
    payload = _extract_community_payload(html, int(app_id))
    if payload is None:
        raise ValueError('Steam 社区页面没有返回成就数据')
    entries = _entries_from_community_payload(payload)
    if not entries:
        raise ValueError('该游戏没有成就，或 Steam 社区没有公开成就数据')
    return entries


def _fallback_entries(app_id):
    """带短时缓存的成就定义兜底入口：优先 local schema，其次社区页面。"""
    app_id = int(app_id)
    now = _now()
    with _FALLBACK_SCHEMA_LOCK:
        cached = _FALLBACK_SCHEMA_CACHE.get(app_id)
        if cached and now - cached.get('at', 0) < _FALLBACK_SCHEMA_TTL:
            return cached
    root = _steam_resolve_root('')
    entries = _entries_from_local_schema(root, app_id) if root else []
    source = 'local'
    if not entries:
        entries = _fetch_community_entries(app_id)
        source = 'community'
    percentages = _fetch_global_percentages(app_id)
    for entry in entries:
        entry['percent'] = percentages.get(entry['api_name'])
    record = {'entries': entries, 'source': source, 'at': now}
    with _FALLBACK_SCHEMA_LOCK:
        _FALLBACK_SCHEMA_CACHE[app_id] = record
    return record


def _extract_ssr_data(html):
    """从 HTML 中定位并解析 id=valve-ssr-data 的 JSON。"""
    pos = html.find('id="valve-ssr-data"')
    if pos < 0:
        pos = html.find("id='valve-ssr-data'")
    if pos < 0:
        return None
    start = html.find('>', pos)
    end = html.find('</script>', start)
    if start < 0 or end < 0:
        return None
    raw = html[start + 1:end].strip()
    if not raw:
        return None
    try:
        return json.loads(raw)
    except Exception:
        return None


def _search_profile_user_payload(obj, app_id, steam_id, depth=0):
    """在个人资料 SSR 数据中定位指定 SteamID 与 AppID 的成就数据。"""
    if depth > 18:
        return None
    if isinstance(obj, dict):
        achievements = obj.get('achievements')
        if (obj.get('appid') == app_id
                and str(obj.get('steamid') or '') == steam_id
                and isinstance(achievements, dict)):
            return obj
        for value in obj.values():
            found = _search_profile_user_payload(value, app_id, steam_id, depth + 1)
            if found is not None:
                return found
    elif isinstance(obj, list):
        for value in obj:
            found = _search_profile_user_payload(value, app_id, steam_id, depth + 1)
            if found is not None:
                return found
    elif isinstance(obj, str):
        if len(obj) < 30:
            return None
        if '"achievements"' not in obj and '\\"achievements\\"' not in obj:
            return None
        for candidate in (obj, obj.replace('\\"', '"')):
            try:
                parsed = json.loads(candidate)
            except Exception:
                continue
            found = _search_profile_user_payload(parsed, app_id, steam_id, depth + 1)
            if found is not None:
                return found
    return None


def _fetch_profile_unlocked(app_id):
    """本机进度文件还没下载时，从当前账号公开的 Steam 社区成就页读取已解锁项。"""
    try:
        app_id = int(app_id)
    except (TypeError, ValueError):
        return {}
    root = _steam_resolve_root('')
    if not root:
        return {}
    account_id = _steam_active_account_id(root)
    if not account_id:
        return {}
    steam_id = str(int(account_id) + 76561197960265728)
    cache_key = (steam_id, app_id)
    now = _now()
    with _PROFILE_UNLOCK_LOCK:
        cached = _PROFILE_UNLOCK_CACHE.get(cache_key)
        if cached and now - cached.get('at', 0) < cached.get('ttl', _PROFILE_UNLOCK_TTL):
            return cached.get('map') or {}
    result = {}
    ttl = _PROFILE_UNLOCK_TTL
    try:
        url = ('https://steamcommunity.com/profiles/%s/stats/%d/achievements/?l=schinese'
               % (steam_id, app_id))
        html = _http_get_text(url, min(8.0, _FALLBACK_HTTP_TIMEOUT))
        data = _extract_ssr_data(html)
        if data is not None:
            payload = _search_profile_user_payload(data, app_id, steam_id)
            rows = (payload or {}).get('achievements')
            if isinstance(rows, dict):
                for key_text, item in rows.items():
                    if not isinstance(item, dict):
                        continue
                    try:
                        key = int(item.get('internal_key') or key_text)
                    except (TypeError, ValueError):
                        continue
                    try:
                        stamp = int(item.get('unlock_time') or 0)
                    except (TypeError, ValueError):
                        stamp = 0
                    result[key] = (bool(item.get('unlocked')), stamp)
    except Exception:
        result = {}
        ttl = 15.0
    with _PROFILE_UNLOCK_LOCK:
        _PROFILE_UNLOCK_CACHE[cache_key] = {'at': now, 'map': result, 'ttl': ttl}
    return result


def _local_progress_overrides(app_id):
    """把本机进度文件的解锁位换算成 {内部 key: 是否解锁} 以及解锁时间。

    本机还没有进度文件（Steam 只在打开游戏成就页或运行游戏时才下载本地缓存）时，
    改从当前账号公开的 Steam 社区成就页获取已解锁项，避免插件里全部显示未解锁。
    """
    root = _steam_resolve_root('')
    if not root:
        return {}, {}, {}, {}
    masks, times = _read_progress_state(root, app_id)
    by_key = {}
    time_by_key = {}
    if masks:
        for group_id, mask in masks.items():
            try:
                gid = int(group_id)
                value = int(mask) & 0xFFFFFFFF
            except (TypeError, ValueError):
                continue
            group_times = times.get(gid) or {}
            for bit in range(32):
                key = gid * 256 + bit
                by_key[key] = bool(value & (1 << bit))
                stamp = group_times.get(bit)
                if stamp:
                    time_by_key[key] = int(stamp)
    else:
        profile = _fetch_profile_unlocked(app_id)
        if not profile:
            return {}, {}, {}, {}
        for key, value in profile.items():
            try:
                key_int = int(key)
            except (TypeError, ValueError):
                continue
            if isinstance(value, (tuple, list)) and value:
                by_key[key_int] = bool(value[0])
                if len(value) > 1 and value[1]:
                    time_by_key[key_int] = int(value[1])
            else:
                by_key[key_int] = bool(value)
    by_api = {}
    time_by_api = {}
    for entry in _entries_from_local_schema(root, app_id):
        try:
            key = int(entry.get('key'))
        except (TypeError, ValueError):
            continue
        api_name = str(entry.get('api_name') or '').strip()
        if not api_name or key not in by_key:
            continue
        by_api[api_name] = by_key[key]
        if key in time_by_key:
            time_by_api[api_name] = time_by_key[key]
    return by_key, by_api, time_by_key, time_by_api


def _apply_local_progress(app_id, payload):
    """用本机进度文件校正宿主返回的 unlocked 状态，避免宿主缓存滞后显示未解锁。"""
    if not isinstance(payload, dict):
        return payload
    by_key, by_api, time_by_key, time_by_api = _local_progress_overrides(app_id)
    if not by_key:
        return payload
    result = copy.deepcopy(payload)
    total = 0
    unlocked_total = 0
    for group in result.get('groups') or []:
        if not isinstance(group, dict):
            continue
        rows = group.get('achievements')
        if not isinstance(rows, list):
            continue
        group_unlocked = 0
        for row in rows:
            if not isinstance(row, dict):
                continue
            total += 1
            api_name = str(row.get('name') or row.get('api_name') or '').strip()
            key_int = None
            try:
                key_int = int(row.get('key'))
            except (TypeError, ValueError):
                key_int = None
            unlocked = None
            stamp = 0
            if key_int is not None and key_int in by_key:
                unlocked = by_key[key_int]
                stamp = time_by_key.get(key_int, 0)
            elif api_name in by_api:
                unlocked = by_api[api_name]
                stamp = time_by_api.get(api_name, 0)
            if unlocked is None:
                if row.get('unlocked'):
                    group_unlocked += 1
                continue
            row['unlocked'] = unlocked
            if unlocked:
                group_unlocked += 1
                if stamp and not row.get('unlock_time'):
                    row['unlock_time'] = stamp
        group['unlocked'] = group_unlocked
        unlocked_total += group_unlocked
    if isinstance(result.get('totals'), dict) and total:
        totals = result['totals']
        totals['total'] = total
        totals['unlocked'] = unlocked_total
        totals['percent'] = round(unlocked_total * 100.0 / total, 2)
    return result


def _fallback_achievements(app_id):
    """用本地/社区条目与解锁状态拼装兜底成就列表。"""
    app_id = int(app_id)
    record = _fallback_entries(app_id)
    root = _steam_resolve_root('') or ''
    masks, times = _read_progress_state(root, app_id) if root else ({}, {})
    profile_map = {} if masks or not root else _fetch_profile_unlocked(app_id)
    rows = []
    unlocked_count = 0
    for entry in record['entries']:
        group_id = int(entry['group'])
        bit = int(entry['bit'])
        unlock_time = 0
        if masks:
            unlocked = bool(masks.get(group_id, 0) & (1 << bit))
            unlock_time = int((times.get(group_id) or {}).get(bit) or 0)
        else:
            info = profile_map.get(int(entry['key']))
            if isinstance(info, (tuple, list)) and info:
                unlocked = bool(info[0])
                if len(info) > 1 and info[1]:
                    unlock_time = int(info[1])
            else:
                unlocked = False
        if unlocked:
            unlocked_count += 1
        rows.append({
            'key': entry['key'],
            'name': entry['api_name'],
            'api_name': entry['api_name'],
            'title': entry['title'],
            'description': entry['desc'],
            'hidden': bool(entry['hidden']),
            'unlocked': unlocked,
            'unlock_time': unlock_time,
            'icon': entry.get('icon') or '',
            'icon_gray': entry.get('icon_gray') or '',
            'percent': entry.get('percent'),
            'protected': False,
        })
    groups = []
    if rows:
        groups.append({
            'name': '',
            'total': len(rows),
            'unlocked': unlocked_count,
            'achievements': rows,
        })
    return {
        'ok': True,
        'fallback': True,
        'source': record.get('source') or 'fallback',
        'game': {'appid': app_id},
        'totals': {'total': len(rows), 'unlocked': unlocked_count},
        'groups': groups,
    }


_HELPER_SOURCE = r'''using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

/// <summary>
/// SAM 成就管理器辅助进程：
/// - 默认模式（ACH）：以指定 AppID 短暂连接 Steam 客户端并写入/同步成就；
/// - SUB：批量查询当前账号是否拥有指定 AppID；
/// - NAMES：从 Steam 客户端本地接口读取游戏名称。
/// 每次调用只处理一个游戏/一批查询，写完后立即退出，Steam 会自动清除“运行中”状态。
/// </summary>
internal static class Program
{
    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern IntPtr LoadLibraryEx(string path, IntPtr file, uint flags);

    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern bool SetDllDirectory(string path);

    [DllImport("kernel32.dll")]
    private static extern bool FreeLibrary(IntPtr module);

    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Ansi)]
    private static extern IntPtr GetProcAddress(IntPtr module, string name);

    [UnmanagedFunctionPointer(CallingConvention.Cdecl, CharSet = CharSet.Ansi)]
    private delegate IntPtr NativeCreateInterface(string version, IntPtr returnCode);

    [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
    private delegate int CreateSteamPipeFn(IntPtr self);

    [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
    [return: MarshalAs(UnmanagedType.I1)]
    private delegate bool ReleaseSteamPipeFn(IntPtr self, int pipe);

    [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
    private delegate int ConnectToGlobalUserFn(IntPtr self, int pipe);

    [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
    private delegate void ReleaseUserFn(IntPtr self, int pipe, int user);

    [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
    private delegate IntPtr GetISteamUtilsFn(IntPtr self, int pipe, IntPtr version);

    [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
    private delegate IntPtr GetISteamUserStatsFn(IntPtr self, int user, int pipe, IntPtr version);

    [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
    private delegate uint GetAppIdFn(IntPtr self);

    [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
    [return: MarshalAs(UnmanagedType.I1)]
    private delegate bool GetAchievementFn(IntPtr self, IntPtr name, out bool achieved);

    [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
    [return: MarshalAs(UnmanagedType.I1)]
    private delegate bool SetAchievementFn(IntPtr self, IntPtr name);

    [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
    [return: MarshalAs(UnmanagedType.I1)]
    private delegate bool StoreStatsFn(IntPtr self);

    [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
    private delegate IntPtr GetISteamAppsFn(IntPtr self, int user, int pipe, IntPtr version);

    [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
    [return: MarshalAs(UnmanagedType.I1)]
    private delegate bool IsSubscribedAppFn(IntPtr self, uint appId);

    [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
    private delegate int GetAppDataFn(IntPtr self, uint appId, IntPtr key, IntPtr value, int maxLen);

    /// <summary>查询本地 Steam 应用名（STEAMAPPS_INTERFACE_VERSION001.GetAppData），不访问网络。</summary>
    private static bool QueryNames(string root, List<uint> appIds, StringBuilder output)
    {
        Environment.SetEnvironmentVariable("SteamAppId", null);
        Environment.SetEnvironmentVariable("SteamGameId", null);
        SetDllDirectory(root);
        string dllName = IntPtr.Size == 8 ? "steamclient64.dll" : "steamclient.dll";
        string path = Path.Combine(root, dllName);
        if (File.Exists(path) == false) throw new Exception("Steam 客户端接口库不存在：" + dllName);
        IntPtr module = LoadLibraryEx(path, IntPtr.Zero, 8);
        if (module == IntPtr.Zero) throw new Exception("无法加载 Steam 客户端接口库");
        int pipe = 0;
        int user = 0;
        IntPtr iface = IntPtr.Zero;
        ReleaseUserFn releaseUser = null;
        ReleaseSteamPipeFn releasePipe = null;
        try
        {
            IntPtr createPtr = GetProcAddress(module, "CreateInterface");
            if (createPtr == IntPtr.Zero) throw new Exception("Steam 客户端接口库缺少 CreateInterface");
            var create = (NativeCreateInterface)Marshal.GetDelegateForFunctionPointer(createPtr, typeof(NativeCreateInterface));
            iface = create("SteamClient018", IntPtr.Zero);
            if (iface == IntPtr.Zero) throw new Exception("无法创建 SteamClient018");
            var createPipe = Fn<CreateSteamPipeFn>(iface, 0);
            releasePipe = Fn<ReleaseSteamPipeFn>(iface, 1);
            var connect = Fn<ConnectToGlobalUserFn>(iface, 2);
            releaseUser = Fn<ReleaseUserFn>(iface, 4);
            var getApps = Fn<GetISteamAppsFn>(iface, 15);
            pipe = createPipe(iface);
            if (pipe == 0) throw new Exception("无法创建 Steam 连接");
            user = connect(iface, pipe);
            if (user == 0) throw new Exception("Steam 账号未登录或连接失败");
            IntPtr verApps = Ansi("STEAMAPPS_INTERFACE_VERSION001");
            IntPtr apps = getApps(iface, user, pipe, verApps);
            Marshal.FreeHGlobal(verApps);
            if (apps == IntPtr.Zero) throw new Exception("无法读取 Steam 应用名称接口");
            var getAppData = Fn<GetAppDataFn>(apps, 0);
            output.AppendLine("RAN\t1");
            IntPtr key = Ansi("name");
            IntPtr buffer = Marshal.AllocHGlobal(1024);
            try
            {
                foreach (uint appId in appIds)
                {
                    for (int i = 0; i < 1024; i++) Marshal.WriteByte(buffer, i, 0);
                    int len = getAppData(apps, appId, key, buffer, 1024);
                    string name = len > 0 ? (Marshal.PtrToStringAnsi(buffer) ?? string.Empty) : string.Empty;
                    name = name.Replace('\t', ' ').Replace('\r', ' ').Replace('\n', ' ').Trim();
                    if (name.Length > 0)
                    {
                        output.Append("NAME\t").Append(appId.ToString(CultureInfo.InvariantCulture))
                            .Append('\t').Append(name).AppendLine();
                    }
                }
            }
            finally
            {
                Marshal.FreeHGlobal(key);
                Marshal.FreeHGlobal(buffer);
            }
            return true;
        }
        finally
        {
            try
            {
                if (iface != IntPtr.Zero && pipe != 0)
                {
                    if (user != 0 && releaseUser != null) { try { releaseUser(iface, pipe, user); } catch { } }
                    if (releasePipe != null) { try { releasePipe(iface, pipe); } catch { } }
                }
            }
            finally
            {
                try { FreeLibrary(module); } catch { }
            }
        }
    }

    /// <summary>通过 ISteamApps008.IsSubscribedApp 判断当前账号是否拥有这些游戏。</summary>
    private static bool QuerySubscriptions(string root, List<uint> appIds, StringBuilder output)
    {
        Environment.SetEnvironmentVariable("SteamAppId", null);
        Environment.SetEnvironmentVariable("SteamGameId", null);
        SetDllDirectory(root);
        string dllName = IntPtr.Size == 8 ? "steamclient64.dll" : "steamclient.dll";
        string path = Path.Combine(root, dllName);
        if (File.Exists(path) == false) throw new Exception("Steam 客户端接口库不存在：" + dllName);
        IntPtr module = LoadLibraryEx(path, IntPtr.Zero, 8);
        if (module == IntPtr.Zero) throw new Exception("无法加载 Steam 客户端接口库");
        int pipe = 0;
        int user = 0;
        IntPtr iface = IntPtr.Zero;
        ReleaseUserFn releaseUser = null;
        ReleaseSteamPipeFn releasePipe = null;
        try
        {
            IntPtr createPtr = GetProcAddress(module, "CreateInterface");
            if (createPtr == IntPtr.Zero) throw new Exception("Steam 客户端接口库缺少 CreateInterface");
            var create = (NativeCreateInterface)Marshal.GetDelegateForFunctionPointer(createPtr, typeof(NativeCreateInterface));
            iface = create("SteamClient018", IntPtr.Zero);
            if (iface == IntPtr.Zero) throw new Exception("无法创建 SteamClient018");
            var createPipe = Fn<CreateSteamPipeFn>(iface, 0);
            releasePipe = Fn<ReleaseSteamPipeFn>(iface, 1);
            var connect = Fn<ConnectToGlobalUserFn>(iface, 2);
            releaseUser = Fn<ReleaseUserFn>(iface, 4);
            var getApps = Fn<GetISteamAppsFn>(iface, 15);
            pipe = createPipe(iface);
            if (pipe == 0) throw new Exception("无法创建 Steam 连接");
            user = connect(iface, pipe);
            if (user == 0) throw new Exception("Steam 账号未登录或连接失败");
            IntPtr verApps = Ansi("STEAMAPPS_INTERFACE_VERSION008");
            IntPtr apps = getApps(iface, user, pipe, verApps);
            Marshal.FreeHGlobal(verApps);
            if (apps == IntPtr.Zero) throw new Exception("无法读取 Steam 应用接口");
            var isSubscribedApp = Fn<IsSubscribedAppFn>(apps, 6);
            output.AppendLine("RAN\t1");
            foreach (uint appId in appIds)
            {
                bool ok = isSubscribedApp(apps, appId);
                output.Append("SUB\t").Append(appId.ToString(CultureInfo.InvariantCulture))
                    .Append('\t').Append(ok ? "1" : "0").AppendLine();
            }
            return true;
        }
        finally
        {
            try
            {
                if (iface != IntPtr.Zero && pipe != 0)
                {
                    if (user != 0 && releaseUser != null) { try { releaseUser(iface, pipe, user); } catch { } }
                    if (releasePipe != null) { try { releasePipe(iface, pipe); } catch { } }
                }
            }
            finally
            {
                try { FreeLibrary(module); } catch { }
            }
        }
    }

    private static T Fn<T>(IntPtr obj, int index) where T : class
    {
        IntPtr vtable = Marshal.ReadIntPtr(obj);
        IntPtr fp = Marshal.ReadIntPtr(vtable, index * IntPtr.Size);
        return (T)(object)Marshal.GetDelegateForFunctionPointer(fp, typeof(T));
    }

    private static IntPtr Ansi(string text)
    {
        return Marshal.StringToHGlobalAnsi(text);
    }

    /// <summary>一次 SteamClient018 → ISteamUserStats013 的临时会话，负责加载 Steam DLL 与接口。</summary>
    private sealed class Session : IDisposable
    {
        public IntPtr Module;
        public IntPtr Iface;
        public int Pipe;
        public int User;
        public IntPtr Stats;
        public GetAchievementFn GetAch;
        public SetAchievementFn SetAch;
        public StoreStatsFn Store;
        private ReleaseUserFn _releaseUser;
        private ReleaseSteamPipeFn _releasePipe;

        /// <summary>
        /// 设置进程环境变量 SteamAppId/SteamGameId 后连接 Steam，并轮询探针成就，
        /// 等待 Steam 异步加载完该游戏的成就数据（冷启动时可能耗时数秒）。
        /// </summary>
        public void Open(string root, int appId, string probe)
        {
            Environment.SetEnvironmentVariable("SteamAppId", appId.ToString(CultureInfo.InvariantCulture));
            Environment.SetEnvironmentVariable("SteamGameId", appId.ToString(CultureInfo.InvariantCulture));
            SetDllDirectory(root);
            string dllName = IntPtr.Size == 8 ? "steamclient64.dll" : "steamclient.dll";
            string path = Path.Combine(root, dllName);
            if (File.Exists(path) == false)
            {
                throw new Exception("Steam 客户端接口库不存在：" + dllName);
            }
            Module = LoadLibraryEx(path, IntPtr.Zero, 8);
            if (Module == IntPtr.Zero)
            {
                throw new Exception("无法加载 Steam 客户端接口库");
            }
            IntPtr createPtr = GetProcAddress(Module, "CreateInterface");
            if (createPtr == IntPtr.Zero)
            {
                throw new Exception("Steam 客户端接口库缺少 CreateInterface");
            }
            var create = (NativeCreateInterface)Marshal.GetDelegateForFunctionPointer(
                createPtr, typeof(NativeCreateInterface));
            Iface = create("SteamClient018", IntPtr.Zero);
            if (Iface == IntPtr.Zero)
            {
                throw new Exception("无法创建 SteamClient018");
            }
            var createPipe = Fn<CreateSteamPipeFn>(Iface, 0);
            _releasePipe = Fn<ReleaseSteamPipeFn>(Iface, 1);
            var connect = Fn<ConnectToGlobalUserFn>(Iface, 2);
            _releaseUser = Fn<ReleaseUserFn>(Iface, 4);
            var getUtils = Fn<GetISteamUtilsFn>(Iface, 9);
            var getStats = Fn<GetISteamUserStatsFn>(Iface, 13);
            Pipe = createPipe(Iface);
            if (Pipe == 0)
            {
                throw new Exception("无法创建 Steam 连接");
            }
            User = connect(Iface, Pipe);
            if (User == 0)
            {
                throw new Exception("Steam 账号未登录或连接失败");
            }
            IntPtr verUtils = Ansi("SteamUtils005");
            IntPtr utils = getUtils(Iface, Pipe, verUtils);
            Marshal.FreeHGlobal(verUtils);
            if (utils != IntPtr.Zero)
            {
                var getAppId = Fn<GetAppIdFn>(utils, 9);
                uint reported = getAppId(utils);
                if (reported != 0 && reported != (uint)appId)
                {
                    throw new Exception("Steam 当前会话 AppID 不匹配");
                }
            }
            IntPtr verStats = Ansi("STEAMUSERSTATS_INTERFACE_VERSION013");
            Stats = getStats(Iface, User, Pipe, verStats);
            Marshal.FreeHGlobal(verStats);
            if (Stats == IntPtr.Zero)
            {
                throw new Exception("Steam 尚未加载该游戏的成就数据");
            }
            GetAch = Fn<GetAchievementFn>(Stats, 5);
            SetAch = Fn<SetAchievementFn>(Stats, 6);
            Store = Fn<StoreStatsFn>(Stats, 9);
            if (string.IsNullOrEmpty(probe) == false)
            {
                var deadline = DateTime.UtcNow.AddSeconds(8.0);
                while (true)
                {
                    bool achieved;
                    IntPtr name = Ansi(probe);
                    bool ok;
                    try { ok = GetAch(Stats, name, out achieved); }
                    finally { Marshal.FreeHGlobal(name); }
                    if (ok) break;
                    if (DateTime.UtcNow >= deadline)
                    {
                        throw new Exception("Steam 尚未加载完该游戏的成就数据，请稍后重试");
                    }
                    Thread.Sleep(50);
                }
            }
        }

        [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Ansi)]
        private static extern IntPtr GetProcAddress(IntPtr module, string name);

        public bool Set(string name, bool unlock)
        {
            IntPtr p = Ansi(name);
            try
            {
                return unlock ? SetAch(Stats, p) : ClearAch(Stats, p);
            }
            finally { Marshal.FreeHGlobal(p); }
        }

        public bool Clear(string name)
        {
            return Set(name, false);
        }

        private ClearAchievementFn ClearAch;
        [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
        [return: MarshalAs(UnmanagedType.I1)]
        private delegate bool ClearAchievementFn(IntPtr self, IntPtr name);

        // ClearAchievement shares the slot right after SetAchievement
        public void BindClear()
        {
            ClearAch = Fn<ClearAchievementFn>(Stats, 7);
        }

        public void Dispose()
        {
            try
            {
                if (Iface != IntPtr.Zero && Pipe != 0)
                {
                    if (User != 0 && _releaseUser != null)
                    {
                        try { _releaseUser(Iface, Pipe, User); } catch { }
                        User = 0;
                    }
                    if (_releasePipe != null)
                    {
                        try { _releasePipe(Iface, Pipe); } catch { }
                    }
                }
            }
            finally
            {
                Pipe = 0;
                Iface = IntPtr.Zero;
                Stats = IntPtr.Zero;
                if (Module != IntPtr.Zero)
                {
                    try { FreeLibrary(Module); } catch { }
                    Module = IntPtr.Zero;
                }
            }
        }
    }

    private static string SafeField(string[] parts, int index)
    {
        return index < parts.Length ? parts[index] : string.Empty;
    }

    /// <summary>入口：读取输入指令文件，执行后把 RAN/STORED/OK/ERR 等结果写入输出文件。</summary>
    private static int Main(string[] args)
    {
        if (args.Length < 2)
        {
            return 2;
        }
        string inputPath = args[0];
        string outputPath = args[1];
        var output = new StringBuilder();
        var order = new List<string>();
        var sync = new Dictionary<string, bool>(StringComparer.Ordinal);
        var targets = new Dictionary<string, bool>(StringComparer.Ordinal);
        var targetOrder = new List<string>();
        var queryIds = new List<uint>();
        string mode = "ACH";
        string root = string.Empty;
        int appId = 0;
        try
        {
            foreach (string raw in File.ReadAllLines(inputPath, Encoding.UTF8))
            {
                string line = raw.TrimEnd('\r');
                if (line.Length == 0) continue;
                string[] parts = line.Split('\t');
                string kind = parts[0];
                if (kind == "ROOT")
                {
                    root = SafeField(parts, 1);
                }
                else if (kind == "MODE")
                {
                    mode = SafeField(parts, 1).Trim();
                }
                else if (kind == "Q")
                {
                    uint qid;
                    if (uint.TryParse(SafeField(parts, 1), NumberStyles.Integer, CultureInfo.InvariantCulture, out qid) && qid > 0)
                    {
                        queryIds.Add(qid);
                    }
                }
                else if (kind == "APPID")
                {
                    int.TryParse(SafeField(parts, 1), NumberStyles.Integer, CultureInfo.InvariantCulture, out appId);
                }
                else if (kind == "S")
                {
                    string name = SafeField(parts, 1);
                    if (name.Length == 0) continue;
                    bool value = SafeField(parts, 2) == "1";
                    if (sync.ContainsKey(name) == false) order.Add(name);
                    sync[name] = value;
                }
                else if (kind == "T")
                {
                    string name = SafeField(parts, 1);
                    if (name.Length == 0) continue;
                    bool value = SafeField(parts, 2) == "1";
                    if (targets.ContainsKey(name) == false) targetOrder.Add(name);
                    targets[name] = value;
                }
            }
            if (root.Length == 0) throw new Exception("缺少 Steam 安装目录");
            if (mode == "SUB")
            {
                QuerySubscriptions(root, queryIds, output);
                File.WriteAllText(outputPath, output.ToString(), new UTF8Encoding(false));
                return 0;
            }
            if (mode == "NAMES")
            {
                QueryNames(root, queryIds, output);
                File.WriteAllText(outputPath, output.ToString(), new UTF8Encoding(false));
                return 0;
            }
            if (appId <= 0) throw new Exception("缺少游戏 AppID");
            if (targets.Count == 0) throw new Exception("没有需要写入的成就");
            foreach (string name in targetOrder)
            {
                if (sync.ContainsKey(name) == false)
                {
                    sync[name] = targets[name];
                    order.Add(name);
                }
            }
            string probe = targetOrder.Count > 0 ? targetOrder[0] : (order.Count > 0 ? order[0] : string.Empty);
            using (var session = new Session())
            {
                session.Open(root, appId, probe);
                session.BindClear();
                output.AppendLine("RAN\t1");
                output.AppendLine("READY\t1");
                var outcomes = new Dictionary<string, bool>(StringComparer.Ordinal);
                var syncOk = new Dictionary<string, bool>(StringComparer.Ordinal);
                // 冷启动时部分成就可能尚未就绪：对失败的条目最多重试 4 轮。
                for (int round = 0; round < 5; round++)
                {
                    foreach (string name in order)
                    {
                        if (round > 0)
                        {
                            bool prevOk;
                            if (targets.ContainsKey(name))
                            {
                                if (outcomes.TryGetValue(name, out prevOk) && prevOk) continue;
                            }
                            else
                            {
                                if (syncOk.TryGetValue(name, out prevOk) && prevOk) continue;
                            }
                        }
                        bool ok = session.Set(name, sync[name]);
                        if (targets.ContainsKey(name))
                        {
                            outcomes[name] = ok;
                        }
                        else
                        {
                            syncOk[name] = ok;
                        }
                    }
                    bool allGood = true;
                    foreach (string name in targetOrder)
                    {
                        bool targetOk;
                        if (outcomes.TryGetValue(name, out targetOk) == false || targetOk == false)
                        {
                            allGood = false;
                            break;
                        }
                    }
                    if (allGood)
                    {
                        foreach (string name in order)
                        {
                            if (targets.ContainsKey(name)) continue;
                            bool want;
                            if (sync.TryGetValue(name, out want) == false || want == false) continue;
                            bool synced;
                            if (syncOk.TryGetValue(name, out synced) == false || synced == false)
                            {
                                allGood = false;
                                break;
                            }
                        }
                    }
                    if (allGood) break;
                    if (round < 4) Thread.Sleep(180);
                }
                bool risky = false;
                foreach (string name in order)
                {
                    if (targets.ContainsKey(name)) continue;
                    bool want;
                    if (sync.TryGetValue(name, out want) == false || want == false) continue;
                    bool synced;
                    if (syncOk.TryGetValue(name, out synced) == false || synced == false)
                    {
                        risky = true;
                        break;
                    }
                }
                bool anyOk = false;
                foreach (string name in targetOrder)
                {
                    if (outcomes.ContainsKey(name) && outcomes[name]) anyOk = true;
                }
                bool stored = false;
                if (anyOk && risky == false)
                {
                    for (int attempt = 0; attempt < 2 && stored == false; attempt++)
                    {
                        stored = session.Store(session.Stats);
                        if (stored == false) Thread.Sleep(180);
                    }
                    if (stored) Thread.Sleep(50);
                }
                output.AppendLine("STORED\t" + (stored ? "1" : "0"));
                if (risky) output.AppendLine("ERR\t部分本地已解锁成就在 Steam 中未就绪，已跳过保存");
                foreach (string name in targetOrder)
                {
                    bool ok = outcomes.ContainsKey(name) && outcomes[name];
                    string message = string.Empty;
                    if (ok == false)
                    {
                        message = stored || anyOk == false
                            ? "Steam 拒绝写入（可能受保护、未拥有或成就名不匹配）"
                            : "Steam 未能保存成就状态";
                    }
                    output.Append("OK\t").Append(name).Append('\t').Append(ok ? "1" : "0");
                    if (message.Length > 0) output.Append('\t').Append(message.Replace('\t', ' ').Replace('\r', ' ').Replace('\n', ' '));
                    output.AppendLine();
                }
            }
        }
        catch (Exception error)
        {
            if (output.ToString().IndexOf("RAN\t1", StringComparison.Ordinal) < 0)
            {
                output.AppendLine("RAN\t0");
            }
            output.AppendLine("ERR\t" + (error.Message ?? "未知错误").Replace('\t', ' ').Replace('\r', ' ').Replace('\n', ' '));
        }
        File.WriteAllText(outputPath, output.ToString(), new UTF8Encoding(false));
        return 0;
    }
}
'''
_HELPER_LOCK = threading.Lock()
_HELPER_BUILD = {'path': None, 'failed': False}


def _helper_work_dir():
    """返回放置 helper 源码、exe 与临时输入输出文件的目录。"""
    base = os.path.join(tempfile.gettempdir(), 'sam-achievement-helper')
    try:
        os.makedirs(base, exist_ok=True)
    except OSError:
        return ''
    return base


def _helper_exe_path():
    """返回已缓存或用本机 PowerShell 编译出的 C# helper 可执行文件路径。"""
    if _HELPER_BUILD['path']:
        return _HELPER_BUILD['path']
    if _HELPER_BUILD['failed']:
        return ''
    with _HELPER_LOCK:
        if _HELPER_BUILD['path']:
            return _HELPER_BUILD['path']
        if _HELPER_BUILD['failed']:
            return ''
        work = _helper_work_dir()
        if not work:
            _HELPER_BUILD['failed'] = True
            return ''
        digest = hashlib.sha1(_HELPER_SOURCE.encode('utf-8')).hexdigest()[:12]
        exe = os.path.join(work, 'sam-ach-helper-%s.exe' % digest)
        try:
            if os.path.isfile(exe) and os.path.getsize(exe) > 0:
                _HELPER_BUILD['path'] = exe
                return exe
        except OSError:
            pass
        cs = os.path.join(work, 'sam-ach-helper-%s.cs' % digest)
        ps1 = os.path.join(work, 'compile-%s.ps1' % digest)
        script = (
            "param([string]$Source, [string]$Output)\n"
            "$ErrorActionPreference = 'Stop'\n"
            "if (Test-Path -LiteralPath $Output) { Remove-Item -LiteralPath $Output -Force }\n"
            "Add-Type -Path $Source -OutputAssembly $Output -OutputType ConsoleApplication\n"
        )
        try:
            with open(cs, 'w', encoding='utf-8') as handle:
                handle.write(_HELPER_SOURCE)
            with open(ps1, 'w', encoding='utf-8') as handle:
                handle.write(script)
            system_root = os.environ.get('SystemRoot') or r'C:\Windows'
            shell_exe = os.path.join(system_root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
            if not os.path.isfile(shell_exe):
                shell_exe = shutil.which('powershell.exe') or shutil.which('powershell') or ''
            if not shell_exe:
                raise RuntimeError('找不到 PowerShell')
            subprocess.run(
                [shell_exe, '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
                 '-File', ps1, '-Source', cs, '-Output', exe],
                timeout=25, creationflags=0x08000000, capture_output=True)
        except Exception:
            _HELPER_BUILD['failed'] = True
            return ''
        if os.path.isfile(exe) and os.path.getsize(exe) > 0:
            _HELPER_BUILD['path'] = exe
            return exe
        _HELPER_BUILD['failed'] = True
        return ''


def _steam_subscribed_ids(app_ids):
    ids = []
    seen = set()
    for value in app_ids or []:
        try:
            appid = int(value)
        except (TypeError, ValueError):
            continue
        if appid > 0 and appid not in seen:
            seen.add(appid)
            ids.append(appid)
    if not ids:
        return set()
    root = _steam_resolve_root('')
    if not root:
        return None
    exe = _helper_exe_path()
    work = _helper_work_dir()
    if not exe or not work:
        return None
    token = uuid.uuid4().hex
    inp = os.path.join(work, 'sub-in-%s.txt' % token)
    outp = os.path.join(work, 'sub-out-%s.txt' % token)
    lines = [
        'ROOT\t%s' % root.replace('\t', ' ').replace('\r', ' ').replace('\n', ' '),
        'MODE\tSUB',
    ]
    lines.extend('Q\t%d' % appid for appid in ids)
    try:
        with open(inp, 'w', encoding='utf-8') as handle:
            handle.write('\n'.join(lines))
        subprocess.run([exe, inp, outp], timeout=15, creationflags=0x08000000, capture_output=True)
        if not os.path.isfile(outp):
            return None
        try:
            raw = open(outp, 'r', encoding='utf-8', errors='replace').read()
        except OSError:
            return None
        ran = False
        result = set()
        for line in raw.splitlines():
            parts = line.split('\t')
            if len(parts) >= 2 and parts[0] == 'RAN' and parts[1] == '1':
                ran = True
            elif len(parts) >= 3 and parts[0] == 'SUB' and parts[2] == '1':
                try:
                    result.add(int(parts[1]))
                except ValueError:
                    pass
        return result if ran else None
    except Exception:
        return None
    finally:
        for path in (inp, outp):
            try:
                if os.path.isfile(path):
                    os.remove(path)
            except OSError:
                pass


def _steam_helper_names(app_ids):
    """通过 Steam 客户端本地应用名称接口查询游戏名，无需联网。"""
    ids = []
    seen = set()
    for value in app_ids or []:
        try:
            appid = int(value)
        except (TypeError, ValueError):
            continue
        if appid > 0 and appid not in seen:
            seen.add(appid)
            ids.append(appid)
    if not ids:
        return {}
    root = _steam_resolve_root('')
    exe = _helper_exe_path()
    work = _helper_work_dir()
    if not root or not exe or not work:
        return {}
    token = uuid.uuid4().hex
    inp = os.path.join(work, 'names-in-%s.txt' % token)
    outp = os.path.join(work, 'names-out-%s.txt' % token)
    lines = [
        'ROOT\t%s' % root.replace('\t', ' ').replace('\r', ' ').replace('\n', ' '),
        'MODE\tNAMES',
    ]
    lines.extend('Q\t%d' % appid for appid in ids[:400])
    try:
        with open(inp, 'w', encoding='utf-8') as handle:
            handle.write('\n'.join(lines))
        subprocess.run([exe, inp, outp], timeout=20, creationflags=0x08000000, capture_output=True)
        if not os.path.isfile(outp):
            return {}
        raw = open(outp, 'r', encoding='utf-8', errors='replace').read()
        result = {}
        for line in raw.splitlines():
            parts = line.split('\t')
            if len(parts) >= 3 and parts[0] == 'NAME':
                appid = parts[1].strip()
                name = parts[2].strip()
                if appid.isdigit() and name:
                    result[appid] = name
        return result
    except Exception:
        return {}
    finally:
        for path in (inp, outp):
            try:
                if os.path.isfile(path):
                    os.remove(path)
            except OSError:
                pass


def _steam_client_apply(app_id, toggles, state_sync=None):
    """在独立子进程里连接 Steam 客户端写入成就；子进程退出后 Steam 自动清掉运行状态。"""
    results = []
    for name, unlock in toggles:
        results.append({'key': str(name or ''), 'unlock': bool(unlock), 'ok': False, 'message': ''})
    if not results:
        return False, results
    root = _steam_resolve_root('')
    if not root:
        return False, results
    exe = _helper_exe_path()
    if not exe:
        return False, results
    work = _helper_work_dir()
    if not work:
        return False, results
    token = uuid.uuid4().hex
    inp = os.path.join(work, 'in-%s.txt' % token)
    outp = os.path.join(work, 'out-%s.txt' % token)
    lines = [
        'ROOT\t%s' % root.replace('\t', ' ').replace('\r', ' ').replace('\n', ' '),
        'APPID\t%d' % int(app_id),
    ]
    sync_plan = {}
    for name, unlocked in (state_sync or []):
        key = str(name or '')
        if key:
            sync_plan[key] = bool(unlocked)
    for item in results:
        sync_plan[item['key']] = bool(item['unlock'])
    for key, unlocked in sync_plan.items():
        lines.append('S\t%s\t%s' % (key, '1' if unlocked else '0'))
    for item in results:
        lines.append('T\t%s\t%s' % (item['key'], '1' if item['unlock'] else '0'))
    ran = False
    try:
        with open(inp, 'w', encoding='utf-8') as handle:
            handle.write('\n'.join(lines))
        raw = ''
        for attempt in range(2):
            try:
                subprocess.run([exe, inp, outp], timeout=25, creationflags=0x08000000, capture_output=True)
            except Exception:
                raw = ''
                continue
            if not os.path.isfile(outp):
                raw = ''
                continue
            try:
                raw = open(outp, 'r', encoding='utf-8', errors='replace').read()
            except OSError:
                raw = ''
                continue
            if 'RAN\t1' in raw or attempt == 1:
                break
            time.sleep(0.35)
            try:
                if os.path.isfile(outp):
                    os.remove(outp)
            except OSError:
                pass
            raw = ''
        if not raw:
            for item in results:
                item['message'] = '无法连接 Steam 客户端写入成就，请确认 Steam 正在运行后重试'
            return False, results
        outcomes = {}
        stored = False
        errors = []
        for line in raw.splitlines():
            parts = line.split('\t')
            kind = parts[0] if parts else ''
            if kind == 'RAN' and len(parts) > 1 and parts[1] == '1':
                ran = True
            elif kind == 'STORED' and len(parts) > 1 and parts[1] == '1':
                stored = True
            elif kind == 'ERR' and len(parts) > 1 and parts[1]:
                errors.append(parts[1])
            elif kind == 'OK' and len(parts) > 2:
                outcomes[parts[1]] = (parts[2] == '1', parts[3] if len(parts) > 3 else '')
        if not ran:
            fail_message = ('Steam 写入失败：' + '；'.join(errors)) if errors else 'Steam 尚未准备好该游戏的成就数据，请稍后重试'
            for item in results:
                item['message'] = fail_message
            return False, results
        err = '；'.join(errors)
        for item in results:
            info = outcomes.get(item['key'])
            if info is None:
                item['ok'] = False
                item['message'] = err or 'Steam 写入失败'
                continue
            ok, message = info
            if not stored and ok:
                ok = False
                message = message or err or 'Steam 未能保存成就状态'
            item['ok'] = bool(ok)
            item['message'] = '' if ok else message
        return True, results
    except Exception:
        return False, results
    finally:
        for path in (inp, outp):
            try:
                if os.path.isfile(path):
                    os.remove(path)
            except OSError:
                pass


def _apply_toggles(app_id, toggles):
    """解锁/锁定成就：优先通过运行中的 Steam 客户端写入，再落本地进度文件。"""
    pending = []
    if toggles:
        for item in toggles:
            if isinstance(item, dict):
                key = str(item.get('key') or '')
                unlock = bool(item.get('unlock'))
            elif isinstance(item, (tuple, list)) and len(item) >= 2:
                key = str(item[0] or '')
                unlock = bool(item[1])
            else:
                continue
            if key:
                pending.append((key, unlock))
    results = [{'key': key, 'unlock': unlock, 'ok': False, 'message': ''}
               for key, unlock in pending]
    if not results:
        return {'ok': True, 'saved': 0, 'failed': 0, 'results': []}
    try:
        record = _fallback_entries(app_id)
    except Exception as error:  # noqa: BLE001
        message = str(error) or '读取成就定义失败'
        for item in results:
            item['message'] = message
        return {'ok': False, 'saved': 0, 'failed': len(results), 'results': results}
    lookup = {}
    for entry in record.get('entries') or []:
        lookup.setdefault(str(entry.get('key')), entry)
        lookup.setdefault(str(entry.get('api_name')), entry)
    plan = []
    for item in results:
        entry = lookup.get(item['key'])
        if not entry:
            item['message'] = '找不到对应的成就：%s' % item['key']
            continue
        try:
            group_id = int(entry['group'])
            bit = int(entry['bit'])
        except (KeyError, TypeError, ValueError):
            item['message'] = '成就位置无效'
            continue
        api_name = str(entry.get('api_name') or item['key'])
        item['api_name'] = api_name
        plan.append((item, group_id, bit, api_name))
    if not plan:
        failed = sum(1 for item in results if not item['ok'])
        return {'ok': False, 'saved': 0, 'failed': failed, 'results': results}
    local_schema = record.get('source') == 'local'
    if True:
        root = _steam_resolve_root('')
        masks = {}
        if root:
            try:
                masks, _ = _read_progress_state(root, app_id)
            except Exception:  # noqa: BLE001
                masks = {}
        state_sync = []
        if masks:
            for entry in record.get('entries') or []:
                api = str(entry.get('api_name') or '')
                if not api:
                    continue
                try:
                    group_id = int(entry.get('group') or 0)
                    bit = int(entry.get('bit') or 0)
                except (TypeError, ValueError):
                    continue
                state_sync.append((api, bool(masks.get(group_id, 0) & (1 << bit))))
        ran, steam_results = _steam_client_apply(
            app_id, [(api_name, item['unlock']) for item, _, _, api_name in plan],
            state_sync=state_sync)
        if ran:
            by_key = {r['key']: r for r in steam_results}
            delivered = []
            for item, group_id, bit, api_name in plan:
                result = by_key.get(api_name)
                if result is not None:
                    item['ok'] = bool(result.get('ok'))
                    item['message'] = str(result.get('message') or '')
                if item['ok']:
                    delivered.append((group_id, bit, item['unlock']))
            if delivered:
                try:
                    _write_progress_changes(app_id, delivered)
                except Exception as error:  # noqa: BLE001
                    message = str(error) or '写入 Steam 进度文件失败'
                    for item, _, _, _ in plan:
                        if item['ok']:
                            item['ok'] = False
                            item['message'] = message
            saved = sum(1 for item in results if item['ok'])
            failed = len(results) - saved
            return {'ok': failed == 0, 'saved': saved, 'failed': failed, 'results': results}
        # helper 已尝试连接 Steam 但失败：明确报错，不再悄悄只写本地进度文件伪装成功
        failed_by_key = {r['key']: r for r in steam_results}
        helper_failed = False
        for item, _, _, api_name in plan:
            failure = failed_by_key.get(api_name)
            if failure is not None and str(failure.get('message') or ''):
                helper_failed = True
                item['message'] = str(failure.get('message') or '')
        if helper_failed:
            failed = sum(1 for item in results if not item['ok'])
            return {'ok': False, 'saved': 0, 'failed': failed or len(results), 'results': results}
    # 没有本地架构或无法连接 Steam 客户端时：和以前一样直接写本地进度文件
    changes = [(group_id, bit, item['unlock']) for item, group_id, bit, _ in plan]
    try:
        _write_progress_changes(app_id, changes)
    except Exception as error:  # noqa: BLE001
        message = str(error) or '写入 Steam 进度文件失败'
        for item in results:
            item['message'] = message
        return {'ok': False, 'saved': 0, 'failed': len(results), 'results': results}
    for item, _, _, _ in plan:
        item['ok'] = True
        item['message'] = ''
    saved = sum(1 for item in results if item['ok'])
    failed = len(results) - saved
    return {'ok': failed == 0, 'saved': saved, 'failed': failed, 'results': results}


def _local_reset_achievements(app_id):
    """直接清除本地进度文件里的全部成就位。"""
    record = _fallback_entries(app_id)
    changes = []
    seen = set()
    for entry in record['entries']:
        pos = (int(entry['group']), int(entry['bit']))
        if pos in seen:
            continue
        seen.add(pos)
        changes.append((pos[0], pos[1], False))
    if not changes:
        raise ValueError('没有可重置的成就')
    _write_progress_changes(app_id, changes)


def _toggle_achievement(app_id, key, unlock):
    """单个成就开关的统一入口：经 _apply_toggles 写入并返回 (ok, message)。"""
    res = _apply_toggles(app_id, [(str(key or ''), bool(unlock))])
    items = res.get('results') or []
    if items:
        return bool(items[0].get('ok')), str(items[0].get('message') or '')
    return False, ''


# ---------------------------------------------------------------------------
# 暴露给 JS 的接口
# ---------------------------------------------------------------------------

_LIB_PROGRESS_LOCK = threading.Lock()
_LIB_PROGRESS_QUEUE = []
_LIB_PROGRESS_QUEUED = set()
_LIB_PROGRESS_ACTIVE = 0
_LIB_PROGRESS_FAILED = {}
_LIB_PROGRESS_MAX_WORKERS = 4


def _library_local_progress(root, app_id):
    """仅用本地 schema 与进度文件快速计算游戏库卡片的已解锁/总数。"""
    if not root:
        return None
    entries = _entries_from_local_schema(root, app_id)
    if not entries:
        return None
    masks, _ = _read_progress_state(root, app_id)
    if not masks:
        return None
    unlocked = 0
    for entry in entries:
        try:
            group_id = int(entry.get('group') or 0)
            bit = int(entry.get('bit') or 0)
        except (TypeError, ValueError):
            continue
        if int(masks.get(group_id, 0)) & (1 << bit):
            unlocked += 1
    return {'unlocked': unlocked, 'total': len(entries)}


def _resolve_library_progress(app_id):
    """为无本地缓存的游戏解析成就总数与已解锁数（社区页 + 公开资料）。"""
    root = _steam_resolve_root('') or ''
    entries = _entries_from_local_schema(root, app_id) if root else []
    if entries:
        masks, _ = _read_progress_state(root, app_id) if root else ({}, {})
        if masks:
            unlocked = 0
            for entry in entries:
                try:
                    group_id = int(entry.get('group') or 0)
                    bit = int(entry.get('bit') or 0)
                except (TypeError, ValueError):
                    continue
                if int(masks.get(group_id, 0)) & (1 << bit):
                    unlocked += 1
            return {'unlocked': unlocked, 'total': len(entries)}
        profile = _fetch_profile_unlocked(app_id)
        unlocked = sum(1 for value in profile.values() if value and value[0]) if profile else 0
        return {'unlocked': max(0, min(unlocked, len(entries))), 'total': len(entries)}
    try:
        record = _fallback_entries(app_id)
    except Exception:
        return None
    items = record.get('entries') or []
    total = len(items)
    if total <= 0:
        return None
    masks, _ = _read_progress_state(root, app_id) if root else ({}, {})
    if masks:
        unlocked = 0
        for entry in items:
            try:
                group_id = int(entry.get('group') or 0)
                bit = int(entry.get('bit') or 0)
            except (TypeError, ValueError):
                continue
            if int(masks.get(group_id, 0)) & (1 << bit):
                unlocked += 1
        return {'unlocked': unlocked, 'total': total}
    profile = _fetch_profile_unlocked(app_id)
    unlocked = sum(1 for value in profile.values() if value and value[0]) if profile else 0
    return {'unlocked': max(0, min(unlocked, total)), 'total': total}


def _library_progress_worker():
    """后台消费库进度队列，逐个解析并写回进度缓存。"""
    global _LIB_PROGRESS_ACTIVE
    while True:
        with _LIB_PROGRESS_LOCK:
            if not _LIB_PROGRESS_QUEUE:
                _LIB_PROGRESS_ACTIVE = max(0, _LIB_PROGRESS_ACTIVE - 1)
                return
            appid = _LIB_PROGRESS_QUEUE.pop(0)
        value = None
        try:
            value = _resolve_library_progress(appid)
        except Exception:
            value = None
        if value and int(value.get('total') or 0) > 0:
            with _lock:
                progress = _storage_progress()
                if progress.get(str(appid)) != value:
                    progress[str(appid)] = value
                    _save_locked()
        with _LIB_PROGRESS_LOCK:
            _LIB_PROGRESS_QUEUED.discard(str(appid))
            if value:
                _LIB_PROGRESS_FAILED.pop(str(appid), None)
            else:
                _LIB_PROGRESS_FAILED[str(appid)] = _now()


def _library_progress_start_workers():
    """按队列长度和并发上限启动库进度解析线程。"""
    global _LIB_PROGRESS_ACTIVE
    with _LIB_PROGRESS_LOCK:
        need = min(_LIB_PROGRESS_MAX_WORKERS - _LIB_PROGRESS_ACTIVE, len(_LIB_PROGRESS_QUEUE))
        for _ in range(max(0, need)):
            _LIB_PROGRESS_ACTIVE += 1
            thread = threading.Thread(target=_library_progress_worker,
                                      name='sam-lib-progress', daemon=True)
            thread.start()


def _library_progress_snapshot(app_ids=None):
    """批量返回游戏库进度：本地立即计算，缺失项入队后台解析并返回待处理数。"""
    root = _steam_resolve_root('') or ''
    requested = []
    seen = set()
    for raw in app_ids or []:
        try:
            appid = int(raw)
        except (TypeError, ValueError):
            continue
        if appid > 0 and appid not in seen:
            seen.add(appid)
            requested.append(appid)
            if len(requested) >= 600:
                break
    with _lock:
        stored = copy.deepcopy(_storage_progress())
    progress_map = {}
    updates = {}
    missing = []
    for appid in requested:
        key = str(appid)
        local = _library_local_progress(root, appid)
        if local:
            progress_map[key] = local
            if stored.get(key) != local:
                updates[key] = local
        else:
            cached = stored.get(key)
            if isinstance(cached, dict) and int(cached.get('total') or 0) > 0:
                progress_map[key] = {
                    'unlocked': max(0, int(cached.get('unlocked') or 0)),
                    'total': int(cached.get('total') or 0),
                }
            else:
                missing.append(appid)
    if updates:
        with _lock:
            progress = _storage_progress()
            changed = False
            for key, value in updates.items():
                if progress.get(key) != value:
                    progress[key] = value
                    changed = True
            if changed:
                _save_locked()
    now = _now()
    with _LIB_PROGRESS_LOCK:
        for appid in missing:
            key = str(appid)
            failed_at = _LIB_PROGRESS_FAILED.get(key)
            if failed_at and now - failed_at < 30.0:
                continue
            if key in _LIB_PROGRESS_QUEUED:
                continue
            _LIB_PROGRESS_QUEUED.add(key)
            _LIB_PROGRESS_QUEUE.append(appid)
        pending = sum(1 for appid in missing if str(appid) in _LIB_PROGRESS_QUEUED)
        running = bool(_LIB_PROGRESS_QUEUE or _LIB_PROGRESS_ACTIVE)
    _library_progress_start_workers()
    return {'ok': True, 'progress': progress_map, 'pending': pending, 'running': running}


_MEDIA_CACHE_LOCK = threading.Lock()
_MEDIA_CACHE_MAX_TEXT = 4 * 1024 * 1024  # 单个图标/封面 dataURL 上限 4MB


def _plugin_cache_root():
    """返回插件目录下的 cache 根目录（优先使用 ctx.plugin_dir）。"""
    base = ''
    try:
        base = str(getattr(_ctx, 'plugin_dir', '') or '') if _ctx is not None else ''
    except Exception:
        base = ''
    if not base:
        base = os.path.dirname(os.path.abspath(__file__))
    return os.path.join(base, 'cache')


def _media_cache_path(kind, app_id, ref=None):
    """返回图标（按 ref）或封面缓存的本地文件路径。"""
    folder = os.path.join(_plugin_cache_root(), kind, str(int(app_id)))
    if ref is None:
        return os.path.join(folder, 'cover.txt')
    safe = hashlib.sha1(str(ref).encode('utf-8')).hexdigest() + '.txt'
    return os.path.join(folder, safe)


def _read_media_cache(path):
    """读取本地图标/封面缓存文本并校验是否为合法图片数据。"""
    try:
        if not os.path.isfile(path) or os.path.getsize(path) <= 0:
            return ''
        if os.path.getsize(path) > _MEDIA_CACHE_MAX_TEXT:
            return ''
        with open(path, 'r', encoding='utf-8') as handle:
            value = handle.read().strip()
    except OSError:
        return ''
    if value.startswith('data:image/') or value.startswith('http://') or value.startswith('https://'):
        return value
    return ''


def _write_media_cache(path, value):
    """原子写入图标/封面缓存文件，限制单文件大小并校验内容前缀。"""
    if not isinstance(value, str):
        return False
    value = value.strip()
    if not value or len(value) > _MEDIA_CACHE_MAX_TEXT:
        return False
    if not (value.startswith('data:image/') or value.startswith('http://') or value.startswith('https://')):
        return False
    try:
        folder = os.path.dirname(path)
        os.makedirs(folder, exist_ok=True)
        tmp = '%s.tmp-%d-%d' % (path, os.getpid(), threading.get_ident())
        with _MEDIA_CACHE_LOCK:
            with open(tmp, 'w', encoding='utf-8') as handle:
                handle.write(value)
            os.replace(tmp, path)
        return True
    except OSError:
        return False


def _parse_positive_int(value):
    """解析正整数 ID，非法输入返回 None。"""
    try:
        app_id = int(value)
    except (TypeError, ValueError):
        return None
    return app_id if app_id > 0 else None


def load_icon_cache(app_id, refs=None):
    """按 AppID 与图标 ref 列表批量读取本地图标缓存。"""
    app_id = _parse_positive_int(app_id)
    if app_id is None:
        return {'ok': False, 'icons': {}, 'message': '缺少游戏 AppID'}
    icons = {}
    for raw in refs or []:
        ref = str(raw or '')
        if not ref:
            continue
        value = _read_media_cache(_media_cache_path('icons', app_id, ref))
        if value:
            icons[ref] = value
    return {'ok': True, 'icons': icons}


def save_icon_cache(app_id, icons=None):
    """批量写入成就图标缓存（ref -> dataURL）。"""
    app_id = _parse_positive_int(app_id)
    if app_id is None:
        return {'ok': False, 'saved': 0, 'message': '缺少游戏 AppID'}
    saved = 0
    if isinstance(icons, dict):
        items = icons.items()
    elif isinstance(icons, list):
        items = [(item.get('ref'), item.get('value')) for item in icons if isinstance(item, dict)]
    else:
        items = []
    for ref, value in items:
        ref = str(ref or '')
        if not ref:
            continue
        if _write_media_cache(_media_cache_path('icons', app_id, ref), value):
            saved += 1
    return {'ok': True, 'saved': saved}


def load_cover_cache(app_id):
    """读取指定游戏的本地封面缓存。"""
    app_id = _parse_positive_int(app_id)
    if app_id is None:
        return {'ok': False, 'url': ''}
    return {'ok': True, 'url': _read_media_cache(_media_cache_path('covers', app_id))}


def save_cover_cache(app_id, url=None):
    """写入指定游戏的本地封面缓存。"""
    app_id = _parse_positive_int(app_id)
    if app_id is None:
        return {'ok': False}
    return {'ok': _write_media_cache(_media_cache_path('covers', app_id), url)}


def load_cover_cache_many(app_ids=None):
    """批量读取已有封面缓存，用于游戏库首屏预填充。"""
    covers = {}
    for raw in app_ids or []:
        app_id = _parse_positive_int(raw)
        if app_id is None:
            continue
        value = _read_media_cache(_media_cache_path('covers', app_id))
        if value:
            covers[str(app_id)] = value
    return {'ok': True, 'covers': covers}


def _expose_all(ctx):
    def _guard(func, *args):
        try:
            return func(*args)
        except Exception as error:  # noqa: BLE001 - 统一转成 ok:false
            return {'ok': False, 'message': str(error)}

    def ping():
        return {
            'ok': True,
            'version': VERSION,
            'started_at': _started_at,
            'now': _now(),
        }

    def get_progress():
        with _lock:
            return {'ok': True, 'progress': copy.deepcopy(_storage_progress())}

    def cache_progress(entries=None):
        changed = False
        with _lock:
            progress = _storage_progress()
            for entry in entries or []:
                if not isinstance(entry, dict):
                    continue
                app_id = str(entry.get('app_id') or '').strip()
                if not app_id:
                    continue
                try:
                    unlocked = int(entry.get('unlocked') or 0)
                    total = int(entry.get('total') or 0)
                except (TypeError, ValueError):
                    continue
                if total <= 0:
                    continue
                value = {'unlocked': max(0, min(unlocked, total)), 'total': total}
                if progress.get(app_id) != value:
                    progress[app_id] = value
                    changed = True
            if changed:
                _save_locked()
        return {'ok': True}

    def library_progress(app_ids=None):
        return _library_progress_snapshot(app_ids)

    def icon_cache_load(app_id, refs=None):
        return load_icon_cache(app_id, refs)

    def icon_cache_save(app_id, icons=None):
        return save_icon_cache(app_id, icons)

    def cover_cache_load(app_id):
        return load_cover_cache(app_id)

    def cover_cache_save(app_id, url=None):
        return save_cover_cache(app_id, url)

    def cover_cache_many(app_ids=None):
        return load_cover_cache_many(app_ids)

    def save_changes(app_id, toggles=None):
        try:
            app_id = int(app_id)
        except (TypeError, ValueError):
            return {'ok': False, 'message': '缺少游戏 AppID'}
        pending = []
        for toggle in toggles or []:
            if not isinstance(toggle, dict):
                continue
            key = str(toggle.get('key') or '')
            if not key:
                continue
            pending.append((key, bool(toggle.get('unlock'))))
        if not pending:
            return {'ok': True, 'saved': 0, 'failed': 0, 'results': []}
        return _apply_toggles(app_id, pending)

    def load_achievements(app_id):
        try:
            app_id = int(app_id)
        except (TypeError, ValueError):
            return {'ok': False, 'message': '缺少游戏 AppID'}
        host_error = ''
        try:
            raw = _ctx.call('game_achievements', app_id)
            if not (isinstance(raw, dict) and raw.get('ok') is False):
                return _apply_local_progress(app_id, raw)
            host_error = _result_message(raw) or '读取成就失败'
        except Exception as error:  # noqa: BLE001
            host_error = str(error)
        try:
            return _fallback_achievements(app_id)
        except Exception as error:  # noqa: BLE001
            detail = str(error)
            return {
                'ok': False,
                'message': host_error or '读取成就失败',
                'fallback_message': detail,
            }

    def reset_achievements(app_id):
        try:
            app_id = int(app_id)
        except (TypeError, ValueError):
            return {'ok': False, 'message': '缺少游戏 AppID'}
        if not _host_schema_available(app_id):
            try:
                _local_reset_achievements(app_id)
                return {'ok': True}
            except Exception as error:  # noqa: BLE001
                return {'ok': False, 'message': str(error) or '重置失败'}
        try:
            raw = _ctx.call('achievement_toggle_all', app_id, False)
            ok = _result_ok(raw)
            message = _result_message(raw)
        except Exception as error:  # noqa: BLE001
            ok = False
            message = str(error)
        if not ok:
            return {'ok': False, 'message': message or '重置失败'}
        return {'ok': True}

    def start_random(payload=None):
        payload = dict(payload or {})
        payload['kind'] = 'random'
        payload['pace'] = 'interval'
        payload['at'] = _now()
        try:
            app_id = int(payload.get('app_id'))
        except (TypeError, ValueError):
            return {'ok': False, 'message': '缺少游戏 AppID'}
        with _lock:
            for job in _storage_jobs():
                if (job.get('kind') == 'random' and job.get('app_id') == app_id
                        and job.get('status') in ('running', 'pending')):
                    return {'ok': False, 'message': '该游戏已有一轮随机解锁正在进行'}
        job = _new_job(payload)
        job['status'] = 'running'
        job['started_at'] = _now()
        with _lock:
            _storage_jobs().append(job)
            _save_locked()
        _start_worker(job['id'])
        return {
            'ok': True,
            'job_id': job['id'],
            'total': job['total'],
            'job': copy.deepcopy(job),
        }

    def create_scheduled(payload=None):
        payload = dict(payload or {})
        payload['kind'] = 'schedule'
        _parse_target_time(payload)
        job = _new_job(payload)
        with _lock:
            _storage_jobs().append(job)
            _save_locked()
        return {'ok': True, 'job': copy.deepcopy(job)}

    def create_scheduled_batch(payload=None):
        payload = dict(payload or {})
        try:
            _parse_target_time(payload)
            pace, gap_min, gap_max = _parse_gaps(payload)
        except ValueError as error:
            return {'ok': False, 'message': str(error)}
        games = payload.get('games') or []
        if not isinstance(games, list) or not games:
            return {'ok': False, 'message': '请先选择至少一个游戏'}
        created = []
        skipped = []
        for game in games:
            if not isinstance(game, dict):
                continue
            game_payload = {
                'kind': 'schedule',
                'app_id': game.get('app_id'),
                'game_name': game.get('game_name') or '',
                'at': payload.get('at'),
                'pace': pace,
                'gap_min': gap_min,
                'gap_max': gap_max,
                'mode': game.get('mode') or 'count',
                'scope': game.get('scope') or 'all',
                'order': game.get('order') or 'random',
                'count': game.get('count') or 0,
                'keys': game.get('keys') or [],
            }
            name = game_payload['game_name'] or ('AppID %s' % game_payload['app_id'])
            try:
                job = _new_job(game_payload)
            except ValueError as error:
                skipped.append({'app_id': game_payload['app_id'], 'name': name,
                                'reason': str(error)})
                continue
            created.append(job)
        if not created:
            reason = skipped[0]['reason'] if skipped else '没有可执行的任务'
            return {'ok': False, 'message': reason, 'skipped': skipped}
        with _lock:
            _storage_jobs().extend(created)
            _save_locked()
        return {
            'ok': True,
            'at': float(payload.get('at') or 0),
            'created': [{'id': job['id'], 'app_id': job['app_id'],
                         'name': job['game_name'], 'total': job['total']}
                        for job in created],
            'skipped': skipped,
        }

    def jobs_list():
        now = _now()
        with _lock:
            if _prune_jobs_locked(now):
                _save_locked()
            jobs = [copy.deepcopy(job) for job in _storage_jobs()
                    if job.get('status') in ('pending', 'running')]
        jobs.sort(key=lambda job: (job.get('at') or 0, job.get('created_at') or 0))
        return {'ok': True, 'now': now, 'jobs': jobs}

    def job_get(job_id=None):
        with _lock:
            job = _job_by_id(str(job_id or ''))
            if not job:
                return {'ok': False, 'message': '任务不存在'}
            return {'ok': True, 'now': _now(), 'job': copy.deepcopy(job)}

    def cancel_job(job_id=None):
        job_id = str(job_id or '')
        with _lock:
            job = _job_by_id(job_id)
            if not job:
                return {'ok': False, 'message': '任务不存在'}
            status = job.get('status')
            if status == 'pending':
                job['status'] = 'cancelled'
                job['finished_at'] = _now()
                job['updated_at'] = _now()
                _save_locked()
                return {'ok': True, 'status': 'cancelled'}
            if status == 'running':
                job['cancel_requested'] = True
                job['updated_at'] = _now()
                _save_locked()
                event = _stop_events.get(job_id)
                if event is not None:
                    event.set()
                return {'ok': True, 'status': 'stopping'}
            return {'ok': False, 'message': '任务已经结束'}

    def start_job_now(job_id=None):
        job_id = str(job_id or '')
        now = _now()
        with _lock:
            job = _job_by_id(job_id)
            if not job:
                return {'ok': False, 'message': '任务不存在'}
            if job.get('kind') != 'schedule' or job.get('status') != 'pending':
                return {'ok': False, 'message': '这个任务已经开始了'}
            job['status'] = 'running'
            job['at'] = now
            job['started_at'] = now
            job['updated_at'] = now
            _save_locked()
        _start_worker(job_id)
        return {'ok': True}

    def remove_job(job_id=None):
        job_id = str(job_id or '')
        with _lock:
            job = _job_by_id(job_id)
            if not job:
                return {'ok': False, 'message': '任务不存在'}
            if job.get('status') in ('pending', 'running'):
                return {'ok': False, 'message': '任务还在进行中，先取消它'}
            jobs = _storage_jobs()
            _ctx.storage['jobs'] = [item for item in jobs if item.get('id') != job_id]
            _save_locked()
        return {'ok': True}

    def scan_steam(steam_dir=None):
        return _scan_steam(steam_dir)

    def resolve_steam_names(appids=None):
        wanted = []
        seen = set()
        for raw in appids or []:
            try:
                appid = int(raw)
            except (TypeError, ValueError):
                continue
            if appid <= 0 or appid in seen:
                continue
            seen.add(appid)
            wanted.append(appid)
            if len(wanted) >= 400:
                break
        store = _steam_name_store()
        names = {}
        missing = []
        for appid in wanted:
            cached = store.get(str(appid))
            if isinstance(cached, str) and cached.strip():
                names[str(appid)] = cached.strip()
            else:
                missing.append(appid)
        if not missing:
            return {'ok': True, 'running': False, 'names': names}
        try:
            helper_names = _steam_helper_names(missing)
        except Exception:
            helper_names = {}
        if helper_names:
            store = _steam_name_store()
            with _lock:
                for key, value in helper_names.items():
                    store[key] = value
                _save_locked()
            names.update(helper_names)
            missing = [appid for appid in missing if str(appid) not in helper_names]
        if not missing:
            return {'ok': True, 'running': False, 'names': names}
        with _name_fill_lock:
            if _name_fill.get('running'):
                merged = dict(_name_fill.get('names') or {})
                merged.update(names)
                return {'ok': True, 'running': True, 'names': merged}
            _name_fill['running'] = True
            _name_fill['failed'] = 0
            _name_fill['names'] = dict(names)
        thread = threading.Thread(target=_name_fill_worker, args=(missing,),
                                   name='sam-steam-names', daemon=True)
        thread.start()
        return {'ok': True, 'running': True, 'names': dict(names)}

    def steam_names_status():
        with _name_fill_lock:
            return {
                'ok': True,
                'running': bool(_name_fill.get('running')),
                'names': dict(_name_fill.get('names') or {}),
                'failed': int(_name_fill.get('failed') or 0),
            }

    handlers = {
        'ping': ping,
        'get_progress': get_progress,
        'cache_progress': cache_progress,
        'library_progress': library_progress,
        'load_icon_cache': icon_cache_load,
        'save_icon_cache': icon_cache_save,
        'load_cover_cache': cover_cache_load,
        'save_cover_cache': cover_cache_save,
        'load_cover_cache_many': cover_cache_many,
        'load_achievements': load_achievements,
        'save_changes': save_changes,
        'reset_achievements': reset_achievements,
        'start_random': start_random,
        'create_scheduled': create_scheduled,
        'create_scheduled_batch': create_scheduled_batch,
        'jobs_list': jobs_list,
        'job_get': job_get,
        'cancel_job': cancel_job,
        'start_job_now': start_job_now,
        'remove_job': remove_job,
        'scan_steam': scan_steam,
        'resolve_steam_names': resolve_steam_names,
        'steam_names_status': steam_names_status,
    }
    for name, func in handlers.items():
        ctx.expose(func, name)


def activate(ctx):
    global _ctx, _scheduler_stop, _scheduler_thread, _started_at
    _ctx = ctx
    _started_at = _now()
    _init_storage(ctx)
    _recover_jobs()
    _scheduler_stop = threading.Event()
    _scheduler_thread = threading.Thread(target=_scheduler_loop,
                                         name='sam-scheduler', daemon=True)
    _scheduler_thread.start()
    _expose_all(ctx)

    def deactivate():
        global _scheduler_stop, _scheduler_thread
        stop = _scheduler_stop
        if stop is not None:
            stop.set()
        with _lock:
            for event in list(_stop_events.values()):
                event.set()
        thread = _scheduler_thread
        if thread is not None and thread.is_alive():
            thread.join(timeout=1.0)

    return deactivate
