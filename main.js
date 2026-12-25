/**
 * SAM 成就管理器 — SteamUnlock 插件版。
 *
 * 在 SteamUnlock 中浏览游戏库与成就、筛选稀有成就，并暂存或解锁 Steam 成就。
 * 入口：export default activate(ctx)，页面路由 /plugins/steamunlock-sam-main/home。
 */

const PLUGIN_VERSION = '1.2.12';
const RARE_PERCENT = 5;

/* ------------------------------------------------------------------ icons */

const ICON_PATHS = {
  trophy: '<path d="M5 2.5h6v3.2a3 3 0 0 1-6 0V2.5Z"/><path d="M5 3.6H3.2a2 2 0 0 0 2 2M11 3.6h1.8a2 2 0 0 1-2 2"/><path d="M8 8.7V11M5.8 13.2h4.4M6.6 11h2.8"/>',
  search: '<circle cx="7" cy="7" r="4.2"/><path d="m10.2 10.2 3 3"/>',
  close: '<path d="m4 4 8 8M12 4l-8 8"/>',
  chevLeft: '<path d="m10 3-5 5 5 5"/>',
  chevRight: '<path d="m6 3 5 5-5 5"/>',
  gear: '<circle cx="8" cy="8" r="2.2"/><path d="M8 1.8v1.6M8 12.6v1.6M1.8 8h1.6M12.6 8h1.6M3.6 3.6l1.1 1.1M11.3 11.3l1.1 1.1M12.4 3.6l-1.1 1.1M4.7 11.3l-1.1 1.1"/>',
  bolt: '<path d="M9.4 1.6 3.6 9h3.6l-.8 5.4L12.4 7H8.8l.6-5.4Z"/>',
  clock: '<circle cx="8" cy="8" r="6"/><path d="M8 4.6V8l2.4 1.5"/>',
  refresh: '<path d="M13.2 8A5.2 5.2 0 1 1 11.7 4.3"/><path d="M13.2 2.4v3.2H10"/>',
  lock: '<rect x="3.5" y="7" width="9" height="6.5" rx="1.5"/><path d="M5.5 7V5.2a2.5 2.5 0 0 1 5 0V7"/>',
  check: '<path d="m3.4 8.4 3 3 6.2-6.6"/>',
  checkAll: '<path d="m1.8 8.6 2.4 2.4 4-4.6"/><path d="m7 9.4 1.5 1.5 5-5.6"/>',
  invert: '<path d="M2.5 5.5h9.5l-2.4-2.4M13.5 10.5H4l2.4 2.4"/>',
  warning: '<path d="M8 2.2 14.2 13.4H1.8L8 2.2Z"/><path d="M8 6.2v3.4M8 11.4v.2"/>',
  info: '<circle cx="8" cy="8" r="6"/><path d="M8 7.2v4M8 4.9v.2"/>',
  sort: '<path d="M5 2.6v10.8M5 13.4l-2.2-2.2M5 13.4l2.2-2.2M11 13.4V2.6M11 2.6 8.8 4.8M11 2.6l2.2 2.2"/>',
  external: '<path d="M9 2.8h4.2V7M13.2 2.8 7.4 8.6M11 9.4v3.2H3V4.6h3.2"/>',
  diamond: '<path d="M8 3.4 12.6 8 8 12.6 3.4 8 8 3.4Z"/>',
  dot: '<circle cx="8" cy="8" r="4" fill="currentColor" stroke="none"/>',
  play: '<path d="M5 3.4 12 8l-7 4.6V3.4Z"/>',
  stop: '<rect x="3.6" y="3.6" width="8.8" height="8.8" rx="1.4"/>',
  edit: '<path d="M9.6 2.6 13.4 6.4 6 13.8H2.2V10L9.6 2.6Z"/>',
  star: '<path d="m8 2 1.8 3.8 4.2.6-3 3 .7 4.2L8 11.6 4.3 13.6l.7-4.2-3-3 4.2-.6L8 2Z"/>',
  list: '<path d="M5.5 4h8M5.5 8h8M5.5 12h8M2.6 4h.2M2.6 8h.2M2.6 12h.2"/>',
  folder: '<path d="M2 4.2h4l1.2 1.6H14v6.8H2V4.2Z"/>',
  users: '<circle cx="6" cy="6" r="2.2"/><path d="M2 13c.4-2.2 1.9-3.4 4-3.4S9.6 10.8 10 13M10.8 4a2 2 0 0 1 0 3.9M11.6 9.9c1.3.3 2.1 1.3 2.4 3.1"/>',
  copy: '<rect x="5.4" y="5.4" width="8" height="8" rx="1.6"/><path d="M10.6 5.4V4a1.6 1.6 0 0 0-1.6-1.6H4A1.6 1.6 0 0 0 2.4 4v5a1.6 1.6 0 0 0 1.6 1.6h1.4"/>',
};

function svg(name, size = 14, cls = '') {
  const body = ICON_PATHS[name] || '';
  return `<svg class="sam-svg ${cls}" width="${size}" height="${size}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

/* ------------------------------------------------------------------ styles */

const CSS = `
.sam-app {
  --sam-bg0: #f9f9f9;
  --sam-bg1: #f3f3f3;
  --sam-bg2: #eaeaec;
  --sam-bg3: #dddfe3;
  --sam-line: #e2e3e7;
  --sam-text1: #161718;
  --sam-text2: #54565c;
  --sam-text3: #86888f;
  --sam-accent: #2f6fec;
  --sam-accent-soft: rgba(47, 111, 236, .11);
  --sam-danger: #d63a2f;
  --sam-radius: 8px;
  --sam-shadow: 0 12px 32px -8px rgba(22, 23, 24, .18), 0 2px 8px rgba(22, 23, 24, .06);
  position: relative;
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 640px;
  min-width: 0;
  overflow: hidden;
  background: var(--sam-bg0);
  color: var(--sam-text1);
  border: 1px solid var(--sam-line);
  border-radius: 10px;
  font-family: -apple-system, "SF Pro Text", system-ui, "Segoe UI Variable Text", "Segoe UI", "Microsoft YaHei UI", "Microsoft YaHei", sans-serif;
  font-size: 13px;
  line-height: 1.5;
  text-align: left;
  isolation: isolate;
  -webkit-font-smoothing: antialiased;
}
.sam-app *, .sam-app *::before, .sam-app *::after { box-sizing: border-box; }
.sam-app :where(button) { font: inherit; color: inherit; border: 0; padding: 0; background: none; cursor: pointer; }
.sam-app input, .sam-app select { font: inherit; color: inherit; }
.sam-app h2, .sam-app h3, .sam-app p, .sam-app dl, .sam-app dd, .sam-app dt { margin: 0; }
.sam-app img { display: block; }
.sam-app ::selection { background: rgba(47, 111, 236, .22); }
.sam-app :where(button, a):focus-visible { outline: 2px solid rgba(47, 111, 236, .55); outline-offset: 2px; }
.sam-app input:focus, .sam-app input:focus-visible, .sam-app select:focus, .sam-app select:focus-visible, .sam-app textarea:focus, .sam-app textarea:focus-visible { outline: none !important; box-shadow: none; }
.sam-app :where(button):disabled { cursor: not-allowed; opacity: .4; }
.sam-svg { flex: none; display: inline-block; vertical-align: -2px; }

/* 标题栏 */
.sam-titlebar {
  display: flex; align-items: center; gap: 10px;
  flex: none; height: 44px; padding: 0 14px 0 16px;
  background: var(--sam-bg0); border-bottom: 1px solid var(--sam-line);
  min-width: 0;
}
.sam-brand { display: flex; align-items: center; gap: 8px; min-width: 0; color: var(--sam-text1); }
.sam-brand__logo { color: var(--sam-accent); display: inline-flex; }
.sam-brand__title { font-size: 15px; font-weight: 600; white-space: nowrap; }
.sam-brand__sub { font-size: 12px; color: var(--sam-text3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sam-titlebar__right { margin-left: auto; display: flex; align-items: center; gap: 6px; flex: none; }
#sam-chip-slot:empty { display: none; }
.sam-chip {
  display: inline-flex; align-items: center; gap: 6px; height: 28px; padding: 0 10px;
  border-radius: 999px; background: var(--sam-bg2); color: var(--sam-text1); font-size: 12px;
  white-space: nowrap; transition: background 140ms;
}
.sam-chip:hover { background: var(--sam-bg3); }
.sam-chip__dot { width: 6px; height: 6px; border-radius: 999px; background: var(--sam-accent); flex: none; }
.sam-chip__dot--warn { background: #e09a1a; }
.sam-iconbtn {
  display: inline-flex; align-items: center; justify-content: center; width: 30px; height: 30px;
  border-radius: var(--sam-radius); color: var(--sam-text2); transition: background 140ms, color 140ms;
}
.sam-iconbtn:hover { background: var(--sam-bg2); color: var(--sam-text1); }

/* 主区 */
.sam-main { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; }
.sam-status {
  flex: none; height: 30px; display: flex; align-items: center; gap: 12px;
  padding: 0 16px; border-top: 1px solid var(--sam-line);
  color: var(--sam-text3); font-size: 11px; white-space: nowrap; overflow: hidden;
}
.sam-status__right { margin-left: auto; display: flex; gap: 12px; align-items: center; }
.sam-status b { color: var(--sam-text2); font-weight: 600; }

/* 通用控件 */
.sam-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  height: 30px; padding: 0 10px; border-radius: var(--sam-radius);
  color: var(--sam-text2); font-size: 12px; white-space: nowrap;
  transition: background 140ms, color 140ms, opacity 140ms;
}
.sam-btn:hover { background: var(--sam-bg2); color: var(--sam-text1); }
.sam-btn--primary {
  background: #e6f0ff; border: 1px solid #6d9ff0; color: var(--sam-accent);
  padding: 0 16px; height: 32px; font-size: 13px; font-weight: 600; border-radius: 999px;
}
.sam-btn--primary:hover { background: #dceaff; border-color: #4f8bec; color: #1f5bd8; }
.sam-btn--danger { color: var(--sam-danger); }
.sam-btn--danger:hover { background: rgba(214, 58, 47, .08); color: var(--sam-danger); }
.sam-btn--ghost { padding: 0 8px; }
.sam-btn--lg { height: 34px; font-size: 13px; padding: 0 14px; }
.sam-link { color: var(--sam-accent); font-size: 12px; padding: 0 2px; }
.sam-link:hover { text-decoration: underline; }
.sam-link--danger { color: var(--sam-danger); }

.sam-app .sam-search {
  display: flex; align-items: center; gap: 8px; height: 34px; padding: 0 10px;
  background: #fff; border: 1px solid var(--sam-line); border-radius: var(--sam-radius);
  color: var(--sam-text3); min-width: 0; transition: border-color 140ms;
}
.sam-app .sam-search:focus-within { border-color: #cfd2d8; }
.sam-app .sam-search input {
  flex: 1; min-width: 0; height: 100%; border: 0; outline: none; background: transparent;
  color: var(--sam-text1); font-size: 12px;
}
.sam-app .sam-search input::placeholder { color: var(--sam-text3); }
.sam-search--sm { height: 30px; }
.sam-batch-search { width: 100%; margin: 2px 0 10px; }
.sam-search__clear { display: inline-flex; align-items: center; color: var(--sam-text3); width: 18px; height: 18px; justify-content: center; border-radius: 4px; }
.sam-search__clear:hover { color: var(--sam-text1); background: var(--sam-bg3); }

.sam-app .sam-pill {
  display: inline-flex; align-items: center; justify-content: center; gap: 5px;
  height: 32px; min-height: 32px; padding: 0 14px; border-radius: 999px;
  border: 1px solid #e3e4e8; background: #fff; color: #303237;
  font-size: 13px; font-weight: 500; line-height: 1; white-space: nowrap;
  transition: background 140ms, color 140ms, border-color 140ms, box-shadow 140ms;
}
.sam-app .sam-pill:hover { background: #f4f8ff; border-color: #c9dbf8; color: var(--sam-text1); }
.sam-app .sam-pill.is-active {
  background: #e6f0ff; border-color: #6d9ff0; color: var(--sam-accent); font-weight: 600;
  box-shadow: 0 1px 2px rgba(47, 111, 236, .1);
}
.sam-app .sam-pill.is-active:hover { background: #dceaff; border-color: #4f8bec; color: #1f5bd8; }
.sam-app .sam-pill:disabled { opacity: 1; background: #f5f5f6; border-color: #ececee; color: #a6a8ad; }
.sam-app .sam-pill__num { opacity: 1; font-size: 12px; font-weight: 400; color: #8a8d94; }
.sam-app .sam-pill.is-active .sam-pill__num { color: #3d7ce8; font-weight: 500; }
.sam-pills { display: flex; flex-wrap: wrap; gap: 8px; }

.sam-tag {
  display: inline-flex; align-items: center; height: 20px; padding: 0 7px; border-radius: 5px;
  font-size: 11px; line-height: 1; background: rgba(22, 23, 24, .72); color: #fff;
  white-space: nowrap;
}
.sam-tag--danger { background: rgba(214, 58, 47, .94); color: #fff; font-weight: 600; }
.sam-tag--accent { background: rgba(47, 111, 236, .94); color: #fff; }

/* 游戏库 */
.sam-toolbar {
  flex: none; display: flex; align-items: center; flex-wrap: wrap; gap: 8px;
  padding: 10px 16px; border-bottom: 1px solid var(--sam-line); background: var(--sam-bg0);
}
.sam-toolbar .sam-search { flex: 0 1 168px; min-width: 132px; }
.sam-segs { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; }
.sam-app .sam-cap {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  height: 32px; min-height: 32px; padding: 0 14px;
  border-radius: 999px; border: 1px solid #e3e4e8; background: #fff;
  color: #303237; font-size: 13px; font-weight: 500; line-height: 1; white-space: nowrap;
  transition: background 140ms, color 140ms, border-color 140ms, box-shadow 140ms;
}
.sam-app .sam-cap:hover { background: #f4f8ff; border-color: #c9dbf8; color: var(--sam-text1); }
.sam-app .sam-cap.is-active {
  background: #e6f0ff; border-color: #6d9ff0; color: var(--sam-accent); font-weight: 600;
  box-shadow: 0 1px 2px rgba(47, 111, 236, .1);
}
.sam-app .sam-cap.is-active:hover { background: #dceaff; border-color: #4f8bec; color: #1f5bd8; }
.sam-app .sam-cap:disabled { opacity: 1; background: #f5f5f6; border-color: #ececee; color: #a6a8ad; }
.sam-app .sam-cap:disabled .sam-pill__num { color: #b3b5ba; }
.sam-app .sam-cap svg { color: currentColor; opacity: .85; }
.sam-app .sam-cap .sam-pill__num { opacity: 1; font-size: 12px; font-weight: 400; color: #8a8d94; }
.sam-app .sam-cap.is-active .sam-pill__num { color: #3d7ce8; font-weight: 500; }
.sam-app .sam-source {
  display: inline-flex; align-items: center; gap: 6px; flex: none; height: 32px;
  padding: 0 8px 0 12px; border-radius: 999px; background: #fff;
  border: 1px solid #e3e4e8; color: #303237; font-size: 13px; white-space: nowrap;
  transition: background 140ms, border-color 140ms;
}
.sam-app .sam-source:hover { background: #f7f7f8; border-color: #d9dade; }
.sam-app .sam-source:focus-within { border-color: #cfd2d8; box-shadow: none; outline: none; }
.sam-app .sam-source select {
  height: 30px; max-width: 190px; border: 0; outline: 0; background: transparent;
  color: #303237; font-size: 13px; cursor: pointer;
}
.sam-app .sam-source select:focus, .sam-source select:focus-visible { outline: none; box-shadow: none; }
.sam-app .sam-source select option { background: #fff; color: var(--sam-text1); }
.sam-lib-scroll { flex: 1; min-height: 0; overflow-y: auto; padding: 16px 20px 24px; }
.sam-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(175px, 1fr)); gap: 16px; }
.sam-card { display: flex; flex-direction: column; gap: 7px; min-width: 0; text-align: left; border-radius: 9px; color: inherit; }
.sam-card__cover {
  position: relative; aspect-ratio: 460 / 215; border-radius: var(--sam-radius); overflow: hidden;
  background: linear-gradient(135deg, #eceef1, #e1e4e9); display: flex; align-items: center; justify-content: center;
  transition: transform 160ms ease-out, box-shadow 160ms;
}
.sam-card:hover .sam-card__cover { transform: translateY(-1px); box-shadow: 0 0 0 1px rgba(47, 111, 236, .5); }
.sam-card__cover img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.sam-card__ph { font-size: 26px; font-weight: 600; color: var(--sam-text3); letter-spacing: 1px; }
.sam-card__tags { position: absolute; left: 7px; top: 7px; display: flex; gap: 5px; z-index: 1; }
.sam-card__name { font-size: 13px; font-weight: 600; color: var(--sam-text1); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sam-card__meta { font-size: 11px; color: var(--sam-text3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sam-empty { padding: 60px 20px; text-align: center; color: var(--sam-text2); }
.sam-empty__title { font-size: 15px; font-weight: 600; color: var(--sam-text1); margin-bottom: 8px; }
.sam-empty__text { font-size: 12px; color: var(--sam-text3); line-height: 1.7; }
.sam-empty .sam-link { margin-top: 14px; display: inline-block; font-size: 12px; }
.sam-skeleton { padding: 40px 20px; color: var(--sam-text3); font-size: 12px; display: flex; flex-direction: column; gap: 12px; align-items: center; justify-content: center; height: 100%; }
.sam-spinner { width: 22px; height: 22px; border-radius: 999px; border: 2px solid var(--sam-bg3); border-top-color: var(--sam-accent); animation: sam-spin .8s linear infinite; }
@keyframes sam-spin { to { transform: rotate(360deg); } }

/* 游戏页 */
.sam-gwrap { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.sam-gamebar {
  flex: none; display: flex; align-items: center; gap: 4px;
  height: 55px; min-height: 55px; padding: 10px 16px;
  border-bottom: 1px solid var(--sam-line);
}
.sam-gamebar__spacer { flex: 1; }
.sam-gamebar .sam-btn { color: var(--sam-text2); }
.sam-gamebar .sam-btn--accent { color: var(--sam-accent); }
.sam-gamebar .sam-btn--accent:hover { background: var(--sam-accent-soft); color: var(--sam-accent); }
.sam-save {
  display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 12px;
  border-radius: var(--sam-radius); font-size: 12px; color: var(--sam-text2);
  transition: background 140ms, color 140ms;
}
.sam-save:hover { background: var(--sam-bg2); color: var(--sam-text1); }
.sam-save.is-primary { background: var(--sam-accent); color: #fff; font-weight: 600; padding: 0 12px 0 14px; }
.sam-save.is-primary:hover { background: #1f5bd8; }
.sam-save__badge { display: inline-flex; align-items: center; justify-content: center; min-width: 18px; height: 18px; padding: 0 5px; border-radius: 999px; background: rgba(0, 0, 0, .18); color: #fff; font-size: 11px; font-weight: 600; }
.sam-save.is-idle .sam-save__badge { background: var(--sam-bg3); color: var(--sam-text2); }

.sam-banner { padding: 0 16px; }
.sam-banner:empty { display: none; }
.sam-progresscard {
  display: flex; align-items: center; gap: 14px; margin-top: 10px; padding: 10px 14px;
  border-radius: var(--sam-radius); background: var(--sam-bg1); border: 1px solid rgba(47, 111, 236, .28);
}
.sam-progresscard__text { flex: 1; min-width: 0; font-size: 12px; color: var(--sam-text1); }
.sam-progresscard__sub { color: var(--sam-text3); font-size: 11px; margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sam-progresscard .sam-bar { width: 180px; flex: none; margin: 0; }
.sam-progresscard .sam-btn { flex: none; height: 28px; background: var(--sam-bg2); color: var(--sam-text1); }

.sam-game-layout { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(212px, 264px) minmax(0, 1fr); gap: 20px; padding: 16px 20px 0; }
.sam-side {
  align-self: start; max-height: 100%; overflow-y: auto; display: flex; flex-direction: column; gap: 10px;
  padding: 14px 14px 16px; background: var(--sam-bg1); border-radius: 10px; border: 1px solid var(--sam-line);
}
.sam-side__cover { position: relative; width: 100%; aspect-ratio: 16 / 9; border-radius: var(--sam-radius); overflow: hidden; background: linear-gradient(135deg, #eceef1, #e1e4e9); display: flex; align-items: center; justify-content: center; flex: none; }
.sam-side__cover img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.sam-side__cover-ph { color: var(--sam-text3); display: inline-flex; }
.sam-side__name { font-size: 15px; font-weight: 600; line-height: 1.35; word-break: break-word; }
.sam-side__meta { display: flex; flex-wrap: wrap; gap: 4px 10px; color: var(--sam-text3); font-size: 11px; }
.sam-app .sam-copyable { display: inline-flex; align-items: center; gap: 4px; max-width: 100%; cursor: copy; color: inherit; border-radius: 5px; transition: background 120ms, color 120ms; }
.sam-app .sam-copyable:hover { background: rgba(47, 111, 236, .09); color: #1f5bd8; }
.sam-app .sam-copyable:active { background: rgba(47, 111, 236, .16); }
.sam-copyable__text { min-width: 0; }
.sam-copyable__icon { opacity: .5; flex: none; }
.sam-app .sam-copyable:hover .sam-copyable__icon { opacity: 1; }
.sam-app .sam-side .sam-side__name.sam-copyable { margin: -2px -5px; padding: 2px 5px; text-align: left; }
.sam-app .sam-side .sam-side__meta .sam-copyable { margin: -2px -4px; padding: 2px 4px; border-radius: 4px; font-size: inherit; color: var(--sam-text3); }
.sam-app .sam-side .sam-side__meta .sam-copyable:hover { color: #1f5bd8; }
.sam-side__dynamic { display: flex; flex-direction: column; gap: 8px; }
.sam-progress-num { font-size: 24px; font-weight: 600; line-height: 1.1; letter-spacing: -.3px; }
.sam-progress-num span { font-size: 14px; font-weight: 400; color: var(--sam-text3); }
.sam-bar { height: 3px; border-radius: 99px; background: var(--sam-bg3); overflow: hidden; margin: 2px 0 0; }
.sam-bar > i { display: block; height: 100%; border-radius: 99px; background: var(--sam-accent); transition: width 180ms ease-out; }
.sam-progress-meta { display: flex; align-items: baseline; justify-content: space-between; font-size: 12px; color: var(--sam-text3); }
.sam-progress-meta strong { color: var(--sam-text1); font-size: 13px; font-weight: 600; }
.sam-facts { display: flex; flex-direction: column; margin-top: 6px; }
.sam-facts > div { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; padding: 3px 0; font-size: 12px; }
.sam-facts dt { color: var(--sam-text3); }
.sam-facts dd { color: var(--sam-text2); text-align: right; }
.sam-side__actions { display: flex; flex-direction: column; gap: 2px; margin-top: 6px; }
.sam-side__actions .sam-btn { justify-content: flex-start; gap: 8px; height: 30px; padding: 0 6px; margin-left: -6px; }
.sam-side__actions .sam-btn--danger { color: var(--sam-danger); }
.sam-side__actions .sam-btn--danger:hover { background: rgba(214, 58, 47, .08); }

.sam-panel { min-width: 0; min-height: 0; display: flex; flex-direction: column; }
.sam-panel__head {
  flex: none; display: flex; align-items: center; flex-wrap: wrap; gap: 8px 10px; padding: 0 0 12px;
  border-bottom: 1px solid var(--sam-line);
}
.sam-tabs { display: flex; align-items: center; gap: 2px; flex: none; }
.sam-tab {
  position: relative; height: 30px; padding: 0 10px; border-radius: 6px; font-size: 13px; color: var(--sam-text2);
  transition: color 140ms, background 140ms;
}
.sam-tab:hover { color: var(--sam-text1); background: var(--sam-bg2); }
.sam-tab.is-active { color: var(--sam-text1); font-weight: 600; }
.sam-tab.is-active::after { content: ''; position: absolute; left: 10px; right: 10px; bottom: -13px; height: 2px; background: var(--sam-accent); border-radius: 2px; }
.sam-panel__head .sam-search { flex: 1 1 140px; min-width: 110px; max-width: 220px; height: 30px; }
.sam-filters { display: flex; align-items: center; gap: 6px; flex: none; }
.sam-filters .sam-pill { height: 28px; min-height: 28px; padding: 0 11px; font-size: 12px; gap: 4px; }
.sam-icons { margin-left: auto; display: flex; align-items: center; gap: 0; flex: none; }
.sam-icons .sam-iconbtn { width: 28px; height: 28px; }
.sam-icons .sam-iconbtn.is-on { color: var(--sam-accent); }
.sam-ach-scroll { flex: 1; min-height: 0; overflow-y: auto; margin-right: -8px; padding-right: 8px; }
.sam-ach-list { display: flex; flex-direction: column; padding-bottom: 16px; }
.sam-ach {
  display: flex; align-items: center; gap: 12px; padding: 10px 8px; border-radius: 7px;
  border-bottom: 1px solid rgba(22, 23, 24, .06); cursor: pointer; transition: background 120ms;
  min-width: 0; position: relative;
}
.sam-ach:hover { background: var(--sam-bg1); }
.sam-ach__icon { position: relative; width: 40px; height: 40px; flex: none; border-radius: 6px; overflow: hidden; background: var(--sam-bg2); display: flex; align-items: center; justify-content: center; color: var(--sam-text3); }
.sam-ach__icon img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.sam-ach.is-locked .sam-ach__icon img { filter: grayscale(1); opacity: .55; }
.sam-ach.is-locked .sam-ach__name { color: var(--sam-text2); }
.sam-ach.is-staged { background: rgba(47, 111, 236, .07); }
.sam-ach__text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.sam-ach__name { font-size: 13px; font-weight: 600; color: var(--sam-text1); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sam-ach__desc { font-size: 12px; color: var(--sam-text2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sam-ach__right { flex: none; display: flex; flex-direction: column; align-items: flex-end; gap: 3px; max-width: 160px; font-size: 11px; white-space: nowrap; }
.sam-rare { color: var(--sam-accent); display: inline-flex; align-items: center; gap: 3px; }
.sam-pct { color: var(--sam-text3); }
.sam-stage-tag { color: var(--sam-accent); display: inline-flex; align-items: center; gap: 3px; font-weight: 600; }
.sam-unlocked-tag { color: var(--sam-accent); display: inline-flex; align-items: center; }
.sam-protect-tag { color: var(--sam-text3); }
.sam-hidden-tag { color: var(--sam-text3); }
.sam-hint-row { padding: 10px 8px; color: var(--sam-text3); font-size: 11px; }

/* 统计占位 */
.sam-stats-placeholder { padding: 56px 24px; text-align: center; color: var(--sam-text3); font-size: 12px; line-height: 1.8; }
.sam-stats-placeholder strong { display: block; font-size: 14px; color: var(--sam-text1); margin-bottom: 8px; }
.sam-stats-placeholder code { background: var(--sam-bg2); border-radius: 4px; padding: 1px 5px; color: var(--sam-text2); font-size: 11px; }

/* 浮层与弹窗 */
.sam-layer { position: absolute; inset: 0; z-index: 40; pointer-events: none; }
.sam-layer.is-open { pointer-events: auto; }
.sam-overlay {
  position: absolute; inset: 0; display: flex; align-items: center; justify-content: center;
  padding: 18px; background: rgba(22, 23, 24, .34); backdrop-filter: blur(2px);
  animation: sam-fade 140ms ease-out;
}
@keyframes sam-fade { from { opacity: 0; } to { opacity: 1; } }
.sam-modal {
  display: flex; flex-direction: column; width: min(680px, 100%); max-height: 90%; min-height: 0;
  background: var(--sam-bg1); border: 1px solid var(--sam-line); border-radius: 11px;
  box-shadow: var(--sam-shadow); animation: sam-pop 180ms cubic-bezier(.23, 1, .32, 1);
  overflow: hidden;
}
.sam-modal--sm { width: min(470px, 100%); }
.sam-modal--wide { width: min(780px, 100%); }
@keyframes sam-pop { from { opacity: 0; transform: translateY(8px) scale(.985); } to { opacity: 1; transform: none; } }
.sam-modal__head { flex: none; display: flex; align-items: center; gap: 8px; padding: 16px 22px 8px; }
.sam-modal__head svg { color: var(--sam-accent); }
.sam-modal__head--warn svg { color: var(--sam-danger); }
.sam-modal__title { font-size: 15px; font-weight: 600; color: var(--sam-text1); }
.sam-modal__body { flex: 1; min-height: 0; overflow-y: auto; padding: 4px 22px 10px; }
.sam-modal__lead { font-size: 13px; color: var(--sam-text1); line-height: 1.7; margin: 4px 0 12px; }
.sam-modal__lead b { font-weight: 600; color: var(--sam-text1); }
.sam-modal__text { font-size: 12px; color: var(--sam-text2); line-height: 1.7; margin-bottom: 10px; }
.sam-modal__note { font-size: 12px; color: var(--sam-text3); line-height: 1.7; margin: 2px 0 12px; }
.sam-modal__foot { flex: none; display: flex; align-items: center; justify-content: flex-end; gap: 8px; padding: 10px 22px 16px; }
.sam-modal__foot .sam-btn {
  height: 32px; padding: 0 14px; font-size: 13px; border-radius: 999px;
  background: #fff; border: 1px solid #e3e4e8; color: #303237;
  transition: background 140ms, color 140ms, border-color 140ms;
}
.sam-modal__foot .sam-btn:hover { background: #f4f8ff; border-color: #c9dbf8; color: var(--sam-text1); }
.sam-modal__foot .sam-btn--ghost { color: #303237; }
.sam-modal__foot .sam-btn--ghost:hover { background: #f4f8ff; border-color: #c9dbf8; color: var(--sam-text1); }
.sam-modal__foot .sam-btn--primary {
  background: #e6f0ff; border-color: #6d9ff0; color: var(--sam-accent); font-weight: 600;
}
.sam-modal__foot .sam-btn--primary:hover { background: #dceaff; border-color: #4f8bec; color: #1f5bd8; }
.sam-modal__foot .sam-btn--danger { color: var(--sam-danger); }
.sam-modal__foot .sam-btn--danger:hover { background: rgba(214, 58, 47, .08); border-color: #e6b8b3; color: var(--sam-danger); }
.sam-modal__foot .sam-spacer { flex: 1; }

.sam-optgroup { margin-bottom: 14px; }
.sam-optlabel { font-size: 12px; color: var(--sam-text3); margin-bottom: 6px; display: block; }
.sam-opt-hint { font-size: 11px; color: var(--sam-text3); margin-top: 5px; line-height: 1.6; }
.sam-error { font-size: 12px; color: var(--sam-danger); margin-top: 5px; }
.sam-field { display: flex; align-items: center; gap: 10px; }
.sam-app .sam-input {
  height: 38px; width: 100%; padding: 0 12px; background: #fff; border: 1px solid var(--sam-line);
  border-radius: var(--sam-radius); color: var(--sam-text1); font-size: 14px; outline: none;
  transition: border-color 140ms;
}
.sam-app .sam-input:focus { border-color: #7ba7f0; }
.sam-app .sam-input::placeholder { color: var(--sam-text3); }
.sam-field__hint { font-size: 12px; color: var(--sam-text3); margin-top: 8px; }

.sam-timegrid { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.sam-timebox { display: flex; align-items: center; gap: 6px; }
.sam-app .sam-timeinput {
  width: 62px; height: 38px; text-align: center; background: #fff; border: 1px solid var(--sam-line);
  border-radius: var(--sam-radius); color: var(--sam-text1); font-size: 16px; font-weight: 600; outline: none;
  padding: 0 4px;
}
.sam-app .sam-timeinput:focus { border-color: #7ba7f0; }
.sam-timeunit { color: var(--sam-text3); font-size: 12px; }
.sam-quickrow { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
.sam-app .sam-quick {
  height: 28px; padding: 0 11px; border-radius: 999px; font-size: 12px;
  color: #303237; background: #fff; border: 1px solid #e3e4e8;
  transition: background 140ms, color 140ms, border-color 140ms;
}
.sam-app .sam-quick:hover { background: #f4f8ff; border-color: #c9dbf8; color: var(--sam-text1); }
.sam-whenline { font-size: 12px; color: var(--sam-text2); margin-top: 8px; }
.sam-whenline b { color: var(--sam-text1); font-weight: 600; }

.sam-gap-panel { background: rgba(22, 23, 24, .04); border-radius: var(--sam-radius); padding: 12px 12px 10px; margin-top: 8px; }
.sam-gapgrid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.sam-gapcol__label { font-size: 11px; color: var(--sam-text3); margin-bottom: 5px; }
.sam-gapinputs { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
.sam-gapinputs input {
  width: 42px; height: 30px; text-align: center; background: #fff; border: 1px solid var(--sam-line);
  border-radius: 6px; color: var(--sam-text1); font-size: 12px; outline: none;
}
.sam-gapinputs input:focus { border-color: #7ba7f0; }
.sam-gapinputs span { font-size: 11px; color: var(--sam-text3); }

.sam-pick { margin-top: 2px; }
.sam-pick__bar { display: flex; align-items: center; justify-content: space-between; font-size: 12px; color: var(--sam-text3); margin-bottom: 6px; gap: 8px; }
.sam-pick__bar b { color: var(--sam-text1); font-weight: 600; }
.sam-pick__acts { display: inline-flex; gap: 8px; }
.sam-pick__list {
  margin-top: 8px; max-height: 218px; overflow-y: auto; background: rgba(22, 23, 24, .04);
  border-radius: var(--sam-radius); padding: 4px;
}
.sam-pickrow {
  display: flex; align-items: center; gap: 8px; padding: 6px 8px; border-radius: 6px; cursor: pointer;
  color: var(--sam-text2); font-size: 12px; line-height: 1.4;
}
.sam-pickrow:hover { background: var(--sam-bg2); color: var(--sam-text1); }
.sam-pickrow input[type="checkbox"] { width: 14px; height: 14px; accent-color: var(--sam-accent); flex: none; margin: 0; }
.sam-pickrow__name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sam-pickrow__pct { flex: none; font-size: 11px; color: var(--sam-text3); }
.sam-pickrow.is-checked .sam-pickrow__name { color: var(--sam-text1); }
.sam-pickrow__order { flex: none; min-width: 18px; height: 18px; border-radius: 999px; background: var(--sam-accent); color: #fff; font-size: 10px; font-weight: 600; display: inline-flex; align-items: center; justify-content: center; padding: 0 4px; }
.sam-pickrow__order:empty { display: none; }
.sam-pick-empty { padding: 14px 8px; text-align: center; color: var(--sam-text3); font-size: 12px; }

.sam-sch-game-list { max-height: 190px; overflow-y: auto; background: rgba(22, 23, 24, .04); border-radius: var(--sam-radius); padding: 4px; }
.sam-sch-game {
  display: flex; align-items: center; gap: 9px; padding: 7px 8px; border-radius: 6px; cursor: pointer;
  color: var(--sam-text2); font-size: 12px; line-height: 1.4;
}
.sam-sch-game:hover { background: var(--sam-bg2); color: var(--sam-text1); }
.sam-sch-game input[type="checkbox"] { width: 14px; height: 14px; accent-color: var(--sam-accent); flex: none; margin: 0; }
.sam-sch-game__name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sam-sch-game__type { flex: none; font-size: 11px; color: var(--sam-text3); }
.sam-sch-game.is-checked .sam-sch-game__name { color: var(--sam-text1); }
.sam-batch-tabs { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 8px; }
.sam-batch-tabs .sam-pill { height: 30px; min-height: 30px; padding: 0 12px; font-size: 12px; gap: 5px; }
.sam-app .sam-pill__count { display: inline-flex; align-items: center; justify-content: center; min-width: 16px; height: 16px; padding: 0 4px; border-radius: 999px; background: #eef0f3; color: #6f7278; font-size: 10px; font-weight: 600; }
.sam-app .sam-pill.is-active .sam-pill__count { background: rgba(47, 111, 236, .16); color: var(--sam-accent); }
.sam-app .sam-pill:not(.is-active) .sam-pill__count { background: #eef0f3; color: #6f7278; }

.sam-joblist { display: flex; flex-direction: column; gap: 8px; margin: 8px 0 4px; }
.sam-job {
  display: flex; align-items: center; gap: 12px; padding: 10px 12px; border-radius: var(--sam-radius);
  background: var(--sam-bg0); border: 1px solid var(--sam-line);
}
.sam-job__main { flex: 1; min-width: 0; }
.sam-job__name { font-size: 13px; font-weight: 600; color: var(--sam-text1); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sam-job__sub { font-size: 11px; color: var(--sam-text3); margin-top: 2px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sam-job__side { flex: none; display: flex; flex-direction: column; align-items: flex-end; gap: 2px; font-size: 12px; color: var(--sam-text2); white-space: nowrap; }
.sam-job__acts { display: flex; gap: 6px; flex: none; }
.sam-job__acts .sam-btn { height: 28px; padding: 0 9px; background: var(--sam-bg2); color: var(--sam-text1); font-size: 12px; }
.sam-job__acts .sam-btn:hover { background: var(--sam-bg3); }

.sam-settings-list { display: flex; flex-direction: column; gap: 8px; margin: 4px 0 6px; }
.sam-setting {
  display: flex; align-items: center; gap: 10px; width: 100%; padding: 12px 14px; text-align: left;
  background: var(--sam-bg0); border: 1px solid var(--sam-line); border-radius: var(--sam-radius);
  transition: background 140ms, border-color 140ms;
}
.sam-setting:hover { background: var(--sam-bg2); border-color: rgba(47, 111, 236, .4); }
.sam-setting__main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.sam-setting__title { font-size: 13px; font-weight: 600; color: var(--sam-text1); }
.sam-setting__sub { font-size: 12px; color: var(--sam-text3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sam-setting__sub.is-ok { color: #1a9155; }
.sam-setting__sub.is-err { color: var(--sam-danger); }
.sam-setting__arrow { color: var(--sam-text3); flex: none; }
.sam-setting--plain { cursor: default; }
.sam-setting--plain:hover { background: var(--sam-bg0); border-color: var(--sam-line); }

.sam-about { display: flex; flex-direction: column; gap: 10px; font-size: 12px; color: var(--sam-text2); line-height: 1.8; }
.sam-about b { color: var(--sam-text1); }
.sam-about a { color: var(--sam-accent); text-decoration: none; }
.sam-about a:hover { text-decoration: underline; }
.sam-reset-check { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--sam-text2); margin-top: 12px; cursor: pointer; }
.sam-reset-check input { width: 14px; height: 14px; accent-color: var(--sam-accent); margin: 0; }

/* Toast */
.sam-toasts { position: absolute; right: 16px; bottom: 40px; z-index: 70; display: flex; flex-direction: column; align-items: flex-end; gap: 8px; pointer-events: none; }
.sam-toast {
  display: flex; align-items: flex-start; gap: 8px; max-width: 340px; padding: 10px 10px 10px 12px;
  background: #fff; border: 1px solid var(--sam-line); border-radius: 9px;
  box-shadow: var(--sam-shadow); color: var(--sam-text1); pointer-events: auto;
  animation: sam-toast-in 180ms cubic-bezier(.23, 1, .32, 1);
}
@keyframes sam-toast-in { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
.sam-toast__icon { flex: none; color: var(--sam-accent); margin-top: 1px; }
.sam-toast--success .sam-toast__icon { color: #1a9155; }
.sam-toast--warning .sam-toast__icon { color: #d18a00; }
.sam-toast--error .sam-toast__icon { color: var(--sam-danger); }
.sam-toast__body { min-width: 0; flex: 1; }
.sam-toast__title { font-size: 12px; font-weight: 600; }
.sam-toast__text { font-size: 11px; color: var(--sam-text2); margin-top: 1px; line-height: 1.55; word-break: break-word; }
.sam-toast__close { flex: none; color: var(--sam-text3); width: 18px; height: 18px; display: inline-flex; align-items: center; justify-content: center; border-radius: 4px; }
.sam-toast__close:hover { background: var(--sam-bg3); color: var(--sam-text1); }

/* 滚动条 */
.sam-app ::-webkit-scrollbar { width: 8px; height: 8px; }
.sam-app ::-webkit-scrollbar-thumb { background: #c9cbd0; border-radius: 99px; border: 2px solid transparent; background-clip: content-box; }
.sam-app ::-webkit-scrollbar-thumb:hover { background: #aeb1b8; background-clip: content-box; border: 2px solid transparent; }
.sam-app ::-webkit-scrollbar-track { background: transparent; }

/* 窄窗口适配 */
@media (max-width: 860px) {
  .sam-game-layout { grid-template-columns: minmax(190px, 224px) minmax(0, 1fr); gap: 14px; padding: 12px 12px 0; }
  .sam-toolbar { padding: 8px 12px; }
  .sam-lib-scroll { padding: 12px 12px 20px; }
  .sam-grid { grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 12px; }
  .sam-status { padding: 0 12px; }
  .sam-gamebar { height: 51px; min-height: 51px; padding: 8px 12px; }
  .sam-banner { padding: 0 12px; }
}
`;

/* ------------------------------------------------------------------ utils */

function esc(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function num(value, fallback = null) {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return fallback;
  const n = typeof value === 'number' ? value : Number(String(value).trim());
  return Number.isFinite(n) ? n : fallback;
}

function pickFirst(obj, names) {
  if (!obj || typeof obj !== 'object') return undefined;
  for (const name of names) {
    if (obj[name] !== undefined && obj[name] !== null) return obj[name];
  }
  return undefined;
}

function toBool(value) {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') return ['1', 'true', 'yes', 'unlocked', 'earned'].includes(value.trim().toLowerCase());
  return Boolean(value);
}

function pad2(n) { return String(n).padStart(2, '0'); }
function fmtPct(value) {
  if (value === null || value === undefined || !Number.isFinite(value)) return '';
  return (value < 10 ? value.toFixed(1) : Math.round(value * 10) / 10) + '%';
}
function fmtInt(n) { return Number(n || 0).toLocaleString('en-US'); }

function fmtGap(seconds) {
  let s = Math.max(0, Math.round(num(seconds, 0)));
  if (s < 60) return s + ' 秒';
  if (s < 3600) {
    const m = Math.floor(s / 60); const rs = s % 60;
    return rs > 0 ? m + ' 分 ' + rs + ' 秒' : m + ' 分钟';
  }
  if (s < 86400) {
    const h = Math.floor(s / 3600); const rm = Math.floor((s % 3600) / 60);
    return rm > 0 ? h + ' 小时 ' + rm + ' 分' : h + ' 小时';
  }
  const d = Math.floor(s / 86400); const rh = Math.floor((s % 86400) / 3600);
  return rh > 0 ? d + ' 天 ' + rh + ' 小时' : d + ' 天';
}

function fmtClock(ts, withSeconds = true) {
  const d = new Date(ts * 1000);
  if (Number.isNaN(d.getTime())) return '--:--';
  const base = pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  return withSeconds ? base + ':' + pad2(d.getSeconds()) : base;
}

function fmtClockAuto(ts) {
  const d = new Date(ts * 1000);
  return d.getSeconds() === 0 ? fmtClock(ts, false) : fmtClock(ts, true);
}

function dayLabel(ts) {
  const d = new Date(ts * 1000);
  const now = new Date();
  const startOf = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((startOf(d) - startOf(now)) / 86400000);
  if (diff === 0) return '今天';
  if (diff === 1) return '明天';
  if (diff === 2) return '后天';
  return (d.getMonth() + 1) + ' 月 ' + d.getDate() + ' 日';
}

function relativeFromNow(ts) {
  const diff = Date.now() / 1000 - ts;
  if (diff < 60) return '刚刚';
  if (diff < 3600) return Math.max(1, Math.floor(diff / 60)) + ' 分钟前';
  if (diff < 86400) return Math.floor(diff / 3600) + ' 小时前';
  return Math.floor(diff / 86400) + ' 天前';
}

function countdownText(seconds) {
  let s = Math.max(0, Math.ceil(seconds));
  if (s < 60) return s + ' 秒';
  if (s < 3600) {
    const m = Math.floor(s / 60); const rs = s % 60;
    return rs ? m + ' 分 ' + rs + ' 秒' : m + ' 分钟';
  }
  if (s < 86400) {
    const h = Math.floor(s / 3600); const rm = Math.floor((s % 3600) / 60);
    return rm ? h + ' 小时 ' + rm + ' 分' : h + ' 小时';
  }
  const d = Math.floor(s / 86400); const rh = Math.floor((s % 86400) / 3600);
  return rh ? d + ' 天 ' + rh + ' 小时' : d + ' 天';
}

function clampInt(value, min, max, fallback = 0) {
  const n = parseInt(value, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function initialOf(name) {
  const text = String(name || '').trim();
  if (!text) return '?';
  const first = Array.from(text).slice(0, 2).join('');
  return first.toUpperCase();
}

function shuffleArray(list) {
  const arr = list.slice();
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/* ----------------------------------------------------- game data normalize */

const TYPE_LABELS = { all: '全部', game: '正式版', demo: '试玩', mod: '模组', other: '其他' };
const TYPE_ORDER = ['all', 'game', 'demo', 'mod', 'other'];
const SOURCE_LABELS = { all: '全部来源', host: 'SteamUnlock', installed: '本机已安装', steam: 'Steam 拥有' };
const SOURCE_ORDER = ['all', 'host', 'installed', 'steam'];

function classifyType(item) {
  const raw = String(pickFirst(item, ['type', 'type_name', 'typeName', 'category']) || '').trim().toLowerCase();
  if (!raw || raw === 'game' || raw === 'games' || raw === '游戏' || raw === '正式版') return 'game';
  if (raw.includes('demo') || raw.includes('试玩') || raw.includes('trial') || raw.includes('playtest')) return 'demo';
  if (raw.includes('mod') || raw.includes('模组')) return 'mod';
  return 'other';
}

function normalizeGameItem(item) {
  if (!item || typeof item !== 'object') return null;
  const appid = num(pickFirst(item, ['appid', 'app_id', 'appId', 'id']), null);
  if (appid === null || appid <= 0) return null;
  const name = String(pickFirst(item, ['name', 'title', 'game_name', 'localized_name']) || ('AppID ' + appid));
  return {
    appid: Math.trunc(appid),
    name,
    type: classifyType(item),
    installed: toBool(item.installed),
  };
}

function toUnlockEpoch(value) {
  const n = num(value, null);
  if (n !== null && n > 0) return n > 1e12 ? n / 1000 : n;
  if (typeof value === 'string' && value.trim()) {
    const t = Date.parse(value);
    if (Number.isFinite(t)) return t / 1000;
  }
  return null;
}

function normalizeAchievement(item, index) {
  if (!item || typeof item !== 'object') return null;
  // 宿主 game_achievements 的行结构：
  //   key   内部行标识（storage_group << 8 | bit），例如 792，仅用于界面定位
  //   name  Steam 成就 API 名（schema 里的 name），例如 NO_PLANTERBOX，写入时必须用它
  //   title 本地化显示标题，例如「散养家」
  const keyRaw = pickFirst(item, ['key', 'id', 'row_key', 'rowKey', 'name_id', 'nameId', 'stat_id', 'statId']);
  const hasKey = keyRaw !== undefined && keyRaw !== null && String(keyRaw) !== '';
  const key = String(hasKey ? keyRaw : ('ach_' + index));
  const hasTitleField = Object.prototype.hasOwnProperty.call(item, 'title');
  let apiRaw = pickFirst(item, ['api_name', 'apiName', 'ach_name', 'achName']);
  if (apiRaw === undefined) {
    const hostShape = hasTitleField || /^\d+$/.test(key);
    if (hostShape && item.name !== undefined && item.name !== null && String(item.name) !== '') apiRaw = item.name;
  }
  if (apiRaw === undefined) apiRaw = hasKey ? keyRaw : undefined;
  if (apiRaw === undefined) apiRaw = item.name;
  const apiName = String(apiRaw !== undefined && apiRaw !== null && String(apiRaw) !== '' ? apiRaw : key);
  const titleRaw = pickFirst(item, ['title', 'display_name', 'displayName', 'display_name_en', 'localized_name', 'name']);
  const title = String(titleRaw !== undefined && titleRaw !== null && String(titleRaw) !== '' ? titleRaw : apiName || key);
  const desc = String(pickFirst(item, ['description', 'desc', 'unlock_description', 'unlockDescription', 'hint', 'text']) || '');
  const hidden = toBool(pickFirst(item, ['hidden', 'is_hidden', 'isHidden', 'secret', 'is_secret', 'isSecret']));
  const unlocked = toBool(pickFirst(item, ['unlocked', 'is_unlocked', 'isUnlocked', 'achieved', 'earned', 'is_achieved', 'isAchieved']));
  const unlockTime = toUnlockEpoch(pickFirst(item, ['unlock_time', 'unlockTime', 'unlocked_at', 'unlockedAt', 'time_unlocked', 'earned_at', 'earnedAt']));
  const icon = String(pickFirst(item, ['icon', 'icon_key', 'iconKey', 'icon_name', 'iconName', 'image', 'img']) || '');
  const iconGray = String(pickFirst(item, ['icon_gray', 'iconGray', 'gray_icon', 'grayIcon']) || '');
  const percentRaw = num(pickFirst(item, [
    'percent', 'global_percent', 'globalPercent', 'unlock_percent', 'unlockPercent',
    'rarity_percent', 'rarityPercent', 'rarity', 'global_unlock_percentage', 'unlock_rate', 'rate', 'ratio',
  ]), null);
  const protectedFlag = toBool(pickFirst(item, ['protected', 'is_protected', 'isProtected', 'protect']));
  return {
    index,
    key,
    apiName,
    name: title,
    description: desc,
    hidden,
    unlocked,
    unlockTime,
    icon,
    iconGray,
    percentRaw: percentRaw,
    percent: percentRaw,
    protected: protectedFlag,
  };
}

function normalizeGameResult(raw, appid, fallbackName) {
  const data = raw && typeof raw === 'object' ? raw : {};
  const rawItems = [];
  if (Array.isArray(data.groups)) {
    for (const group of data.groups) {
      if (!group || typeof group !== 'object') continue;
      const list = Array.isArray(group.achievements) ? group.achievements
        : (Array.isArray(group.items) ? group.items : null);
      if (list) rawItems.push(...list);
    }
  }
  if (!rawItems.length && Array.isArray(data.achievements)) rawItems.push(...data.achievements);
  if (!rawItems.length && Array.isArray(data.items)) rawItems.push(...data.items);

  const achievements = [];
  const seenKeys = new Set();
  rawItems.forEach((item, index) => {
    const a = normalizeAchievement(item, index);
    if (!a) return;
    if (seenKeys.has(a.key)) return;
    seenKeys.add(a.key);
    achievements.push(a);
  });

  // 百分比归一：全部 <= 1 视为 0–1 比例，其余视为 0–100
  const rawPercents = achievements.map((a) => a.percentRaw).filter((v) => v !== null);
  const values = rawPercents.filter((v) => v > 0);
  if (values.length) {
    const scale = Math.max(...values) <= 1 ? 100 : 1;
    for (const a of achievements) {
      a.percent = a.percentRaw === null ? null : a.percentRaw * scale;
    }
  }
  for (const a of achievements) delete a.percentRaw;

  const info = data.game && typeof data.game === 'object' ? data.game
    : (data.info && typeof data.info === 'object' ? data.info : {});
  const name = String(pickFirst(info, ['name', 'title', 'game_name']) || fallbackName || ('AppID ' + appid));
  const totals = data.totals && typeof data.totals === 'object' ? data.totals : {};
  const totalRaw = num(pickFirst(totals, ['total', 'count', 'total_count', 'all']), null);
  const unlockedRaw = num(pickFirst(totals, ['unlocked', 'earned', 'unlocked_count', 'achieved']), null);
  const total = achievements.length || (totalRaw !== null ? Math.trunc(totalRaw) : 0);
  const unlocked = achievements.length
    ? achievements.filter((a) => a.unlocked).length
    : (unlockedRaw !== null ? Math.trunc(unlockedRaw) : 0);
  return {
    appid,
    name,
    achievements,
    total,
    unlocked,
    ok: data.ok !== false,
    message: String(data.message || data.error || ''),
  };
}

/* -------------------------------------------------------------- icon cache */

const iconCache = new Map();      // `${appid}|${ref}` -> dataURL | ''
const iconPending = new Map();    // key -> { targets: [img] }
const iconQueue = [];
let iconActive = 0;
const ICON_CONCURRENCY = 6;

function requestAchIcon(appid, ref, img) {
  if (!ref) return;
  const cacheKey = appid + '|' + ref;
  if (iconCache.has(cacheKey)) {
    const url = iconCache.get(cacheKey);
    if (url) applyIcon(img, url);
    else img.dataset.iconMissing = '1';
    return;
  }
  const existing = iconPending.get(cacheKey);
  if (existing) {
    if (!existing.targets.includes(img)) existing.targets.push(img);
    return;
  }
  const entry = { key: cacheKey, appid, ref, targets: [img] };
  iconPending.set(cacheKey, entry);
  iconQueue.push(entry);
  pumpIconQueue();
}

function applyIcon(img, url) {
  if (!img || !img.isConnected) return;
  img.src = url;
  img.hidden = false;
  img.classList.add('is-loaded');
  delete img.dataset.achIcon;
}

function pumpIconQueue() {
  while (iconActive < ICON_CONCURRENCY && iconQueue.length) {
    const entry = iconQueue.shift();
    iconActive += 1;
    Promise.resolve(callHost('achievement_icon', entry.appid, entry.ref))
      .then((url) => {
        const value = typeof url === 'string' ? url : (url && typeof url === 'object' ? String(url.data || url.url || '') : '');
        iconCache.set(entry.key, value || '');
        if (value) queueIconCacheSave(entry.appid, entry.ref, value);
        for (const target of entry.targets) {
          if (value) applyIcon(target, value);
          else if (target && target.isConnected) { target.dataset.iconMissing = '1'; target.hidden = true; }
        }
      })
      .catch(() => {
        iconCache.set(entry.key, '');
        for (const target of entry.targets) {
          if (target && target.isConnected) { target.dataset.iconMissing = '1'; target.hidden = true; }
        }
      })
      .finally(() => {
        iconPending.delete(entry.key);
        iconActive -= 1;
        pumpIconQueue();
      });
  }
}

/* ------------------------------------------------- 插件目录持久化图标缓存 */

let iconCacheSaveTimer = null;
const iconCacheSavePending = new Map();

/** 将宿主返回的新成就图标延迟合并写入插件目录 cache/icons。 */
function queueIconCacheSave(appid, ref, value) {
  if (!state.backendReady || !value || !ref) return;
  const key = String(appid);
  let bucket = iconCacheSavePending.get(key);
  if (!bucket) {
    bucket = {};
    iconCacheSavePending.set(key, bucket);
  }
  bucket[ref] = value;
  if (iconCacheSaveTimer) return;
  iconCacheSaveTimer = setTimeout(flushIconCacheSave, 220);
}

/** 立即冲刷待写入的图标缓存（页面离开或定时器到点时调用）。 */
function flushIconCacheSave() {
  if (iconCacheSaveTimer) {
    clearTimeout(iconCacheSaveTimer);
    iconCacheSaveTimer = null;
  }
  if (!state.backendReady || !iconCacheSavePending.size) return;
  const entries = [...iconCacheSavePending.entries()];
  iconCacheSavePending.clear();
  for (const [appid, icons] of entries) {
    callBackend('save_icon_cache', Number(appid), icons).catch(() => {});
  }
}

/** 游戏库首屏前批量读取已缓存的封面，避免逐张卡片请求后端。 */
async function preloadCoverCaches(appids) {
  if (!state.backendReady || !appids || !appids.length) return;
  try {
    const res = await callBackend('load_cover_cache_many', appids);
    const covers = res && res.covers;
    if (!covers || typeof covers !== 'object') return;
    for (const [key, value] of Object.entries(covers)) {
      if (typeof value === 'string' && value) coverCache.set(Number(key), value);
    }
  } catch (_) { /* 读取缓存失败时仍按原逻辑逐个加载 */ }
}

/** 打开游戏前批量载入已缓存的成就图标（图标/灰图标），命中后无需再走宿主接口。 */
async function preloadAchIcons(appid, achievements) {
  if (!state.backendReady || !achievements || !achievements.length) return;
  const refs = [];
  const seen = new Set();
  for (const ach of achievements) {
    for (const ref of [ach.icon, ach.iconGray]) {
      if (!ref || seen.has(ref)) continue;
      const cacheKey = appid + '|' + ref;
      if (iconCache.has(cacheKey)) continue;
      seen.add(ref);
      refs.push(ref);
    }
  }
  if (!refs.length) return;
  try {
    const res = await callBackend('load_icon_cache', appid, refs);
    const icons = res && res.icons;
    if (!icons || typeof icons !== 'object') return;
    for (const [ref, value] of Object.entries(icons)) {
      if (typeof value === 'string' && value) iconCache.set(appid + '|' + ref, value);
    }
  } catch (_) { /* 读不到缓存时走宿主接口兜底 */ }
}

let coverCacheSaveTimer = null;
const coverCacheSavePending = new Map();

/** 将宿主返回的新封面延迟合并写入插件目录 cache/covers。 */
function queueCoverCacheSave(appid, value) {
  if (!state.backendReady || !value) return;
  coverCacheSavePending.set(String(appid), value);
  if (coverCacheSaveTimer) return;
  coverCacheSaveTimer = setTimeout(flushCoverCacheSave, 220);
}

function flushCoverCacheSave() {
  if (coverCacheSaveTimer) {
    clearTimeout(coverCacheSaveTimer);
    coverCacheSaveTimer = null;
  }
  if (!state.backendReady || !coverCacheSavePending.size) return;
  const entries = [...coverCacheSavePending.entries()];
  coverCacheSavePending.clear();
  for (const [appid, value] of entries) {
    callBackend('save_cover_cache', Number(appid), value).catch(() => {});
  }
}

/* ------------------------------------------------------------- cover cache */

const coverCache = new Map();      // appid -> dataURL | ''
const coverPending = new Map();    // appid -> [img]
const coverQueue = [];
let coverActive = 0;
const COVER_CONCURRENCY = 4;

function requestCover(appid, img) {
  if (coverCache.has(appid)) {
    const url = coverCache.get(appid);
    if (url) applyCover(img, url);
    return coverCache.get(appid);
  }
  const list = coverPending.get(appid);
  if (list) {
    if (!list.includes(img)) list.push(img);
    return undefined;
  }
  coverPending.set(appid, [img]);
  coverQueue.push(appid);
  pumpCoverQueue();
  return undefined;
}

function applyCover(img, url) {
  if (!img || !img.isConnected) return;
  img.src = url;
  img.hidden = false;
  img.classList.add('is-loaded');
  delete img.dataset.cover;
}

function pumpCoverQueue() {
  while (coverActive < COVER_CONCURRENCY && coverQueue.length) {
    const appid = coverQueue.shift();
    coverActive += 1;
    const loadCover = () => {
      const fromHost = () => Promise.resolve(callHost('game_cover', appid)).then((url) => {
        const value = typeof url === 'string' ? url : '';
        if (value) queueCoverCacheSave(appid, value);
        return value;
      });
      if (!state.backendReady) return fromHost();
      return callBackend('load_cover_cache', appid)
        .then((res) => {
          const cached = res && typeof res.url === 'string' ? res.url : '';
          return cached || fromHost();
        })
        .catch(fromHost);
    };
    loadCover()
      .then((value) => {
        const url = typeof value === 'string' ? value : '';
        coverCache.set(appid, url);
        for (const img of coverPending.get(appid) || []) {
          if (url) applyCover(img, url);
        }
      })
      .catch(() => { coverCache.set(appid, ''); })
      .finally(() => {
        coverPending.delete(appid);
        coverActive -= 1;
        pumpCoverQueue();
      });
  }
}

/* --------------------------------------------------------- progress queue */

// 库卡片进度缓存：queueProgressFetch 读单卡缓存，queueProgressSave 汇总后延迟写回插件 storage。
const progressQueued = new Set();
let progressSaveTimer = null;
const pendingProgressSave = new Map();

function queueProgressFetch(appid) {
  const key = String(appid);
  if (state.progressCache[key] || progressQueued.has(key) || !state.backendReady) return;
  progressQueued.add(key);
  callBackend('library_progress', [appid])
    .then((res) => {
      const value = res && res.progress && res.progress[key];
      if (!value || !Number(value.total)) return;
      const prog = { unlocked: Math.max(0, Number(value.unlocked) || 0), total: Number(value.total) || 0 };
      const cur = state.progressCache[key];
      if (cur) return;
      state.progressCache[key] = prog;
      updateLibraryCardProgress(appid, prog);
    })
    .catch(() => {})
    .finally(() => { progressQueued.delete(key); });
}

function queueProgressSave(appid, unlocked, total) {
  if (!total) return;
  pendingProgressSave.set(String(appid), { app_id: Number(appid), unlocked, total });
  if (progressSaveTimer) return;
  progressSaveTimer = setTimeout(() => {
    progressSaveTimer = null;
    const entries = [...pendingProgressSave.values()];
    pendingProgressSave.clear();
    if (!entries.length || !state.backendReady) return;
    callBackend('cache_progress', entries).catch(() => {});
  }, 900);
}

/* ------------------------------------------------------------ host calls */

let hostCallRunner = null;

function callHost(method, ...args) {
  if (!hostCallRunner) throw new Error('插件尚未初始化');
  return hostCallRunner(method, ...args);
}

function callBackend(method, ...args) {
  if (!state.ctx || !state.ctx.backend) {
    return Promise.reject(new Error('Python 后端没有加载：请确认插件已启用并授权 python 权限。'));
  }
  return state.ctx.backend.call(method, ...args);
}
/* ------------------------------------------------------------------ state */

const state = {
  ctx: null,
  root: null,
  container: null,
  baseTop: 0,
  backendReady: false,
  view: 'library',
  library: { loaded: false, loading: false, error: null, items: [], query: '', type: 'all', source: 'all', steamError: null, steamDir: '', steamWarnings: [], namesResolving: false, savedScroll: 0 },
  progressCache: {},
  game: null,
  staged: new Map(),
  gameTab: 'achievements',
  achFilter: 'all',
  achQuery: '',
  achSort: 'default',
  saving: false,
  gameSeq: 0,
  jobs: [],
  watchedJobId: null,
  lastRunningIds: new Set(),
  finalizing: new Set(),
  polling: false,
  modal: null,
  settings: { sub: 'main', update: { status: 'idle', text: '', url: '' } },
  observers: { lib: null, ach: null },
  timers: new Set(),
  cleanupFns: [],
  pendingPickScroll: null,
};

function effectiveUnlocked(ach) {
  return state.staged.has(ach.key) ? state.staged.get(ach.key) : ach.unlocked;
}

function effectiveCount() {
  const g = state.game;
  if (!g || !g.achievements) return 0;
  let count = 0;
  for (const a of g.achievements) if (effectiveUnlocked(a)) count += 1;
  return count;
}

function findAch(key) {
  if (!state.game) return null;
  return state.game.achievements.find((a) => a.key === key) || null;
}

/* ------------------------------------------------------------------ toast */

function toast(kind, title, text) {
  if (!state.root) return;
  const holder = state.root.querySelector('#sam-toasts');
  if (!holder) return;
  while (holder.children.length >= 3) holder.removeChild(holder.firstElementChild);
  const iconName = kind === 'success' ? 'check' : kind === 'warning' ? 'warning' : kind === 'error' ? 'warning' : 'info';
  const el = document.createElement('div');
  el.className = 'sam-toast sam-toast--' + kind;
  el.innerHTML = `<span class="sam-toast__icon">${svg(iconName, 15)}</span>
    <div class="sam-toast__body"><div class="sam-toast__title">${esc(title)}</div>${text ? `<div class="sam-toast__text">${esc(text)}</div>` : ''}</div>
    <button class="sam-toast__close" type="button" data-act="toast-close" title="关闭">${svg('close', 12)}</button>`;
  holder.appendChild(el);
  setTimeout(() => removeToast(el), 5200);
}

function removeToast(el) {
  if (!el || !el.parentNode) return;
  el.parentNode.removeChild(el);
}

/* ----------------------------------------------------------- title / status */

function titlebarHtml() {
  const g = state.game;
  let sub = '';
  if (state.view === 'game' && g) {
    sub = g.name || ('AppID ' + g.appid);
  } else if (state.library.loading && !state.library.loaded) {
    sub = '正在扫描游戏库…';
  } else if (state.library.error && !state.library.loaded) {
    sub = '游戏库读取失败';
  } else {
    sub = `共 ${state.library.items.length} 个游戏 · 选择要管理的游戏`;
  }
  return `<div class="sam-brand">
      <span class="sam-brand__logo">${svg('trophy', 18)}</span>
      <span class="sam-brand__title">Steam 成就管理器 · SAM</span>
      <span class="sam-brand__sub">${esc(sub)}</span>
    </div>
    <div class="sam-titlebar__right">
      <span id="sam-chip-slot">${chipHtml()}</span>
      <button class="sam-iconbtn" type="button" data-act="open-settings" title="设置">${svg('gear', 16)}</button>
      <button class="sam-cap" type="button" data-act="rescan" title="重新读取 SteamUnlock 与本机 Steam 游戏库">${svg('refresh', 14)} 重新扫描</button>
    </div>`;
}

function chipHtml() {
  const jobs = state.jobs || [];
  const pending = jobs.filter((j) => j.kind === 'schedule' && j.status === 'pending');
  const running = jobs.filter((j) => j.status === 'running');
  if (!pending.length && !running.length) return '';
  const parts = [];
  if (pending.length) {
    const next = Math.min(...pending.map((j) => Number(j.at) || 0));
    parts.push(`<span class="sam-chip__dot"></span>${pending.length} 个定时 · ${fmtClockAuto(next)}`);
  }
  if (running.length) {
    const first = running[0];
    const done = first.progress ? first.progress.done : 0;
    const total = first.total || 0;
    parts.push(`<span class="sam-chip__dot sam-chip__dot--warn"></span>${running.length > 1 ? running.length + ' 个解锁中' : `解锁中 ${done} / ${total}`}`);
  }
  return `<button class="sam-chip" type="button" data-act="open-jobs" title="查看定时解锁任务">${parts.join('<span style="opacity:.35">·</span>')}</button>`;
}

function updateChipDom() {
  const slot = state.root && state.root.querySelector('#sam-chip-slot');
  if (slot) slot.innerHTML = chipHtml();
}

function renderTitlebar() {
  if (!state.root) return;
  const tb = state.root.querySelector('#sam-titlebar');
  if (tb) tb.innerHTML = titlebarHtml();
}

function libraryStatus() {
  const lib = state.library;
  let left = '';
  if (lib.loading) left = lib.loaded ? '正在重新扫描游戏库…' : '正在扫描游戏库…';
  else if (lib.error) left = '游戏库读取失败';
  else if (lib.loaded) left = `已加载 ${lib.items.length} 个游戏。`;
  const right = [];
  if (lib.type !== 'all') right.push(`只看 ${TYPE_LABELS[lib.type]}`);
  if (lib.source && lib.source !== 'all') right.push(`来源 ${SOURCE_LABELS[lib.source] || lib.source}`);
  if (lib.steamError) right.push('本机 Steam 扫描不可用');
  if (lib.items.length) right.push(`共 ${lib.items.length} 个游戏`);
  return { left, right };
}

function gameStatus() {
  const g = state.game;
  let left = '';
  const right = [];
  if (!g) return { left, right };
  if (g.loading) left = '正在读取成就数据…';
  else if (g.error) left = '成就数据读取失败';
  else {
    left = `已载入 ${g.total} 个成就。`;
    right.push(`成就 ${effectiveCount()} / ${g.total}`);
    if (state.staged.size) right.push(`待保存 ${state.staged.size}`);
    if (state.saving) right.push('保存中…');
  }
  return { left, right };
}

function updateStatus() {
  if (!state.root) return;
  const leftEl = state.root.querySelector('#sam-status-left');
  const rightEl = state.root.querySelector('#sam-status-right');
  if (!leftEl || !rightEl) return;
  const info = state.view === 'game' ? gameStatus() : libraryStatus();
  leftEl.textContent = info.left || '';
  rightEl.innerHTML = info.right.map((item) => `<span>${esc(item)}</span>`).join('');
}

/* ---------------------------------------------------------------- library */

function libraryItems() {
  return state.library.items || [];
}

function typeCounts() {
  const counts = { all: 0, game: 0, demo: 0, mod: 0, other: 0 };
  for (const item of libraryItems()) {
    counts.all += 1;
    counts[item.type] = (counts[item.type] || 0) + 1;
  }
  return counts;
}

function typeSegsHtml() {
  const counts = typeCounts();
  return TYPE_ORDER.map((key) => {
    const count = counts[key] || 0;
    const active = state.library.type === key;
    const disabled = count === 0 && key !== 'all' ? 'disabled' : '';
    return `<button class="sam-cap ${active ? 'is-active' : ''}" type="button" data-act="lib-type" data-type="${key}" ${disabled}>${TYPE_LABELS[key]} <span class="sam-pill__num">${fmtInt(count)}</span></button>`;
  }).join('');
}

function sourceOptionsHtml() {
  const counts = { all: 0, host: 0, installed: 0, steam: 0 };
  for (const item of libraryItems()) {
    counts.all += 1;
    if (item.fromHost) counts.host += 1;
    if (item.installed) counts.installed += 1;
    if (item.fromSteam) counts.steam += 1;
  }
  const cur = state.library.source || 'all';
  return SOURCE_ORDER.map((key) => `<option value="${key}" ${cur === key ? 'selected' : ''}>${esc(SOURCE_LABELS[key])}（${counts[key] || 0}）</option>`).join('');
}

function filteredLibrary() {
  const q = (state.library.query || '').trim().toLowerCase();
  const type = state.library.type;
  const source = state.library.source || 'all';
  return libraryItems().filter((item) => {
    if (source === 'host' && !item.fromHost) return false;
    if (source === 'installed' && !item.installed) return false;
    if (source === 'steam' && !item.fromSteam) return false;
    if (type !== 'all' && item.type !== type) return false;
    if (!q) return true;
    return item.name.toLowerCase().includes(q)
      || String(item.appid).includes(q)
      || ('appid ' + item.appid).includes(q);
  });
}

function cardHtml(item) {
  const appid = item.appid;
  const prog = state.progressCache[String(appid)];
  const meta = prog ? `${prog.unlocked} / ${prog.total} 成就` : `AppID ${appid}`;
  const tags = [];
  if (item.type !== 'game') tags.push(`<span class="sam-tag">${TYPE_LABELS[item.type] || '其他'}</span>`);
  if (item.installed) tags.push('<span class="sam-tag sam-tag--accent">已安装</span>');
  if (item.fromSteam && !item.fromHost) tags.push('<span class="sam-tag">Steam 库</span>');
  let coverHtml;
  if (coverCache.has(appid)) {
    const url = coverCache.get(appid);
    coverHtml = url ? `<img src="${esc(url)}" alt="">` : '';
  } else {
    coverHtml = `<img data-cover="${appid}" alt="" hidden>`;
  }
  return `<button class="sam-card" type="button" data-act="open-game" data-appid="${appid}" title="${esc(item.name)} · AppID ${appid}">
    <div class="sam-card__cover">
      ${tags.length ? `<div class="sam-card__tags">${tags.join('')}</div>` : ''}
      <span class="sam-card__ph">${esc(initialOf(item.name))}</span>
      ${coverHtml}
    </div>
    <div class="sam-card__name">${esc(item.name)}</div>
    <div class="sam-card__meta" data-prog="${appid}">${esc(meta)}</div>
  </button>`;
}

function emptyLibraryHtml() {
  const q = (state.library.query || '').trim();
  const type = state.library.type;
  const source = state.library.source || 'all';
  const filters = [];
  if (source !== 'all') filters.push(`来源：${SOURCE_LABELS[source] || source}`);
  if (type !== 'all') filters.push(`类型：${TYPE_LABELS[type] || type}`);
  let detail;
  if (q && filters.length) detail = `「${esc(filters.join(' · '))}」中没有名称或 AppID 包含「${esc(q)}」的游戏。`;
  else if (q) detail = `没有名称或 AppID 包含「${esc(q)}」的游戏。`;
  else detail = `「${esc(filters.join(' · ') || '当前筛选')}」下没有任何游戏。`;
  return `<div class="sam-empty"><div class="sam-empty__title">没有匹配的游戏</div><div class="sam-empty__text">${detail}</div><button class="sam-link" type="button" data-act="clear-filters">清空筛选</button></div>`;
}

function libraryBodyHtml() {
  const lib = state.library;
  if (lib.error && !lib.loaded) {
    return `<div class="sam-empty"><div class="sam-empty__title">游戏库读取失败</div><div class="sam-empty__text">${esc(lib.error)}${lib.steamError ? `<br>本机 Steam 扫描：${esc(lib.steamError)}` : ''}</div><button class="sam-link" type="button" data-act="retry-library">重试</button></div>`;
  }
  if (!lib.loaded) {
    return `<div class="sam-skeleton"><div class="sam-spinner"></div><span>正在扫描游戏库…</span></div>`;
  }
  if (!lib.items.length) {
    return `<div class="sam-empty"><div class="sam-empty__title">游戏库是空的</div><div class="sam-empty__text">SteamUnlock 没有返回游戏，本机 Steam 扫描也没有结果。确认 Steam 已安装并登录，或先在 SteamUnlock「游戏」页添加游戏后点「重新扫描」。${lib.steamError ? `<br>本机 Steam 扫描：${esc(lib.steamError)}` : ''}</div><button class="sam-link" type="button" data-act="rescan">重新扫描</button></div>`;
  }
  const list = filteredLibrary();
  if (!list.length) return emptyLibraryHtml();
  return `<div class="sam-grid">${list.map(cardHtml).join('')}</div>`;
}

function renderLibraryMain() {
  const main = state.root && state.root.querySelector('#sam-main');
  if (!main) return;
  main.innerHTML = `<div class="sam-toolbar">
      <label class="sam-search">${svg('search', 14)}<input id="sam-lib-search" type="text" placeholder="搜索游戏名称..." value="${esc(state.library.query || '')}" autocomplete="off" spellcheck="false"><button class="sam-search__clear" type="button" data-act="clear-lib-search" title="清空搜索" ${state.library.query ? '' : 'hidden'}>${svg('close', 12)}</button></label>
      <div class="sam-segs" id="sam-lib-segs">${typeSegsHtml()}</div>
      <label class="sam-source" title="按游戏来源筛选">${svg('folder', 13)}<select id="sam-lib-source" aria-label="按游戏来源筛选">${sourceOptionsHtml()}</select></label>
      <button class="sam-cap" type="button" data-act="open-appid" title="按 AppID 打开">${svg('search', 13)} 按 AppID 打开</button>
      <button class="sam-cap" type="button" data-act="batch-schedule" title="选择多个游戏，在同一秒开始解锁">${svg('clock', 14)} 定时批量解锁</button>
    </div>
    <div class="sam-lib-scroll" id="sam-lib-scroll">${libraryBodyHtml()}</div>`;
  restoreLibraryScroll();
  setupLibraryObserver();
  updateStatus();
}

function restoreLibraryScroll() {
  const scroll = state.root && state.root.querySelector('#sam-lib-scroll');
  if (!scroll) return;
  if (!scroll.dataset.scrollBound) {
    scroll.dataset.scrollBound = '1';
    scroll.addEventListener('scroll', () => {
      state.library.savedScroll = scroll.scrollTop;
    }, { passive: true });
  }
  const saved = Math.max(0, Number(state.library.savedScroll) || 0);
  if (!saved) return;
  scroll.scrollTop = saved;
  state.library.savedScroll = scroll.scrollTop;
  const first = scroll.scrollTop;
  if (first < saved) {
    requestAnimationFrame(() => {
      if (!scroll.isConnected || scroll.scrollTop !== first) return;
      scroll.scrollTop = saved;
      state.library.savedScroll = scroll.scrollTop;
    });
  }
}

function renderLibraryContent({ preserveScroll = true } = {}) {
  const scroll = state.root && state.root.querySelector('#sam-lib-scroll');
  if (!scroll) return;
  const top = preserveScroll ? scroll.scrollTop : 0;
  scroll.innerHTML = libraryBodyHtml();
  scroll.scrollTop = top;
  state.library.savedScroll = scroll.scrollTop;
  const segs = state.root.querySelector('#sam-lib-segs');
  if (segs) segs.innerHTML = typeSegsHtml();
  const sourceSel = state.root.querySelector('#sam-lib-source');
  if (sourceSel) sourceSel.innerHTML = sourceOptionsHtml();
  updateLibraryClearBtn();
  updateStatus();
  setupLibraryObserver();
}

function updateLibraryClearBtn() {
  const btn = state.root && state.root.querySelector('[data-act="clear-lib-search"]');
  if (btn) btn.hidden = !(state.library.query || '');
}

function setupLibraryObserver() {
  if (state.observers.lib) {
    state.observers.lib.disconnect();
    state.observers.lib = null;
  }
  const scroll = state.root && state.root.querySelector('#sam-lib-scroll');
  if (!scroll) return;
  const cards = scroll.querySelectorAll('.sam-card');
  if (!cards.length) return;
  if (typeof IntersectionObserver === 'undefined') {
    cards.forEach((card) => onLibraryCardVisible(card));
    return;
  }
  const io = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      io.unobserve(entry.target);
      onLibraryCardVisible(entry.target);
    }
  }, { root: scroll, rootMargin: '160px 0px' });
  cards.forEach((card) => io.observe(card));
  state.observers.lib = io;
}

function onLibraryCardVisible(card) {
  if (!card || !state.root) return;
  const appid = Number(card.dataset.appid);
  if (!Number.isFinite(appid) || appid <= 0) return;
  const img = card.querySelector('img[data-cover]');
  if (img) requestCover(appid, img);
  if (!state.progressCache[String(appid)]) queueProgressFetch(appid);
}

function updateLibraryCardProgress(appid, prog) {
  if (!state.root) return;
  const nodes = state.root.querySelectorAll(`[data-prog="${appid}"]`);
  nodes.forEach((node) => {
    node.textContent = `${prog.unlocked} / ${prog.total} 成就`;
  });
}

async function loadLibrary(force = false) {
  const lib = state.library;
  if (lib.loading) return;
  lib.loading = true;
  lib.error = null;
  if (!lib.loaded) {
    if (state.view === 'library') {
      renderTitlebar();
      renderLibraryMain();
    }
  }
  updateStatus();

  // 1) SteamUnlock 宿主提供的游戏库
  const hostItems = [];
  let hostError = null;
  try {
    const raw = await callHost('games_list');
    const rawItems = Array.isArray(raw) ? raw : ((raw && (raw.items || raw.list || raw.games)) || []);
    for (const entry of rawItems) {
      const item = normalizeGameItem(entry);
      if (!item) continue;
      item.fromHost = true;
      item.fromSteam = false;
      hostItems.push(item);
    }
  } catch (error) {
    hostError = (error && error.message) || String(error);
  }

  // 2) 本机 Steam 扫描（已安装 + 已拥有），失败不影响宿主结果
  const steamItems = [];
  let steamError = null;
  let steamDir = '';
  let steamWarnings = [];
  if (state.backendReady) {
    try {
      const scan = await callBackend('scan_steam');
      if (scan && scan.ok && Array.isArray(scan.items)) {
        steamDir = scan.steam_dir || '';
        steamWarnings = Array.isArray(scan.warnings) ? scan.warnings : [];
        for (const entry of scan.items) {
          const item = normalizeGameItem(entry);
          if (!item) continue;
          item.fromHost = false;
          item.fromSteam = true;
          item.owned = true;
          steamItems.push(item);
        }
      } else {
        steamError = (scan && (scan.message || scan.error)) || '本机 Steam 扫描失败';
      }
    } catch (error) {
      steamError = (error && error.message) || String(error);
    }
  } else {
    steamError = 'Python 后端未加载';
  }

  // 3) 合并去重：同一 AppID 同时保留两个来源标记
  const byId = new Map();
  for (const item of hostItems) {
    const prev = byId.get(item.appid);
    if (prev) prev.installed = prev.installed || item.installed;
    else byId.set(item.appid, item);
  }
  for (const item of steamItems) {
    const existing = byId.get(item.appid);
    if (existing) {
      existing.fromSteam = true;
      existing.owned = true;
      existing.installed = existing.installed || item.installed;
    } else {
      byId.set(item.appid, item);
    }
  }
  const items = Array.from(byId.values());
  items.sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));

  lib.items = items;
  lib.steamDir = steamDir;
  lib.steamWarnings = steamWarnings;
  lib.steamError = steamError;
  lib.loaded = true;
  lib.loading = false;
  lib.error = (!items.length && hostError) ? hostError : null;
  if (hostError) lib.steamWarnings = steamWarnings.concat(['SteamUnlock 游戏库读取失败：' + hostError]);
  await preloadCoverCaches(items.map((item) => item.appid));
  if (state.view === 'library' && state.root) {
    renderTitlebar();
    renderLibraryMain();
  }
  updateStatus();
  startLibraryProgress(items.map((item) => item.appid));
  const missingIds = items
    .filter((item) => /^AppID \d+$/.test(item.name))
    .map((item) => item.appid);
  if (missingIds.length && state.backendReady) resolveMissingSteamNames(missingIds);
}

let steamNamesPollTimer = null;

async function resolveMissingSteamNames(appids) {
  if (!appids || !appids.length || !state.backendReady || state.library.namesResolving) return;
  state.library.namesResolving = true;
  try {
    const res = await callBackend('resolve_steam_names', appids);
    if (res && res.names) applyResolvedSteamNames(res.names);
    if (res && res.running) scheduleSteamNamesPoll();
    else state.library.namesResolving = false;
  } catch (_) {
    state.library.namesResolving = false;
  }
}

function scheduleSteamNamesPoll() {
  if (steamNamesPollTimer) clearTimeout(steamNamesPollTimer);
  steamNamesPollTimer = setTimeout(async () => {
    steamNamesPollTimer = null;
    if (!state.backendReady) { state.library.namesResolving = false; return; }
    try {
      const res = await callBackend('steam_names_status');
      if (res && res.names) applyResolvedSteamNames(res.names);
      if (res && res.running) { scheduleSteamNamesPoll(); return; }
    } catch (_) { /* 忽略网络波动 */ }
    state.library.namesResolving = false;
  }, 800);
}

function applyResolvedSteamNames(names) {
  if (!names || typeof names !== 'object') return;
  let changed = false;
  for (const item of libraryItems()) {
    if (!/^AppID \d+$/.test(item.name)) continue;
    const name = names[String(item.appid)];
    if (name) { item.name = String(name); changed = true; }
  }
  if (!changed) return;
  state.library.items.sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
  if (state.root && state.view === 'library') {
    renderTitlebar();
    renderLibraryContent({ preserveScroll: true });
  }
  updateStatus();
}

let libraryProgressPollTimer = null;
let libraryProgressIds = [];
let libraryProgressInFlight = false;

/** 启动游戏库进度批量拉取：本地已知的立刻返回，其余由后台解析后按 pending 轮询补齐。 */
async function startLibraryProgress(appids) {
  libraryProgressIds = (appids || [])
    .map((value) => Number(value))
    .filter((value) => Number.isFinite(value) && value > 0);
  if (!state.backendReady || !libraryProgressIds.length) return;
  if (libraryProgressPollTimer) { clearTimeout(libraryProgressPollTimer); libraryProgressPollTimer = null; }
  await pollLibraryProgressOnce();
}

/** 轮询一次后端进度快照；仍有待解析项时 1.2 秒后继续。 */
async function pollLibraryProgressOnce() {
  if (libraryProgressInFlight || !state.backendReady || !libraryProgressIds.length) return;
  libraryProgressInFlight = true;
  let res = null;
  try {
    res = await callBackend('library_progress', libraryProgressIds);
  } catch (_) {
    res = null;
  } finally {
    libraryProgressInFlight = false;
  }
  if (res && res.progress) applyLibraryProgress(res.progress);
  if (res && Number(res.pending) > 0 && state.view === 'library') {
    if (libraryProgressPollTimer) clearTimeout(libraryProgressPollTimer);
    libraryProgressPollTimer = setTimeout(() => {
      libraryProgressPollTimer = null;
      pollLibraryProgressOnce();
    }, 1200);
  }
}

/** 只填补当前缺失的进度，避免轮询结果覆盖刚在游戏页刷新过的进度。 */
function applyLibraryProgress(progressMap) {
  if (!progressMap || typeof progressMap !== 'object') return;
  for (const [key, value] of Object.entries(progressMap)) {
    if (!value || !Number(value.total)) continue;
    if (state.progressCache[key]) continue;
    const prog = {
      unlocked: Math.max(0, Number(value.unlocked) || 0),
      total: Math.max(1, Number(value.total) || 0),
    };
    state.progressCache[key] = prog;
    updateLibraryCardProgress(Number(key), prog);
  }
}

async function loadSavedProgress() {
  if (!state.backendReady) return;
  try {
    const res = await callBackend('get_progress');
    if (res && res.ok && res.progress) {
      for (const [key, value] of Object.entries(res.progress)) {
        if (state.progressCache[key] || !value || !value.total) continue;
        state.progressCache[key] = { unlocked: Number(value.unlocked) || 0, total: Number(value.total) || 0 };
        updateLibraryCardProgress(key, state.progressCache[key]);
      }
    }
  } catch (_) { /* ignore */ }
}

/* ------------------------------------------------------------------- game */

function gameBarHtml() {
  const g = state.game;
  const busy = !g || g.loading || g.error;
  const disabled = busy ? 'disabled' : '';
  const n = state.staged.size;
  const saveDisabled = (busy || state.saving) ? 'disabled' : '';
  return `<button class="sam-btn" type="button" data-act="back-library">${svg('chevLeft', 14)} 游戏库</button>
    <button class="sam-btn sam-btn--accent" type="button" data-act="random-unlock" ${disabled} title="按随机间隔逐个解锁，立即开始">${svg('bolt', 14)} 随机时间解锁</button>
    <button class="sam-btn" type="button" data-act="schedule-unlock" ${disabled} title="指定一个时刻开始解锁">${svg('clock', 14)} 定时解锁</button>
    <div class="sam-gamebar__spacer"></div>
    <button class="sam-save ${n && !state.saving ? 'is-primary' : 'is-idle'}" type="button" data-act="save-changes" ${saveDisabled} title="把暂存的改动写入 Steam">${state.saving ? '保存中…' : '保存改动'}${n ? `<span class="sam-save__badge">${n}</span>` : ''}</button>`;
}

function sideHtml() {
  const g = state.game;
  const name = g ? g.name : '';
  let coverInner = `<span class="sam-side__cover-ph">${svg('trophy', 26)}</span>`;
  if (g && coverCache.has(g.appid)) {
    const url = coverCache.get(g.appid);
    if (url) coverInner = `<img src="${esc(url)}" alt="">`;
  } else if (g) {
    coverInner += `<img data-side-cover="${g.appid}" alt="" hidden>`;
  }
  const appidBtn = g
    ? `<button class="sam-copyable" type="button" data-act="copy-text" data-copy="${esc(String(g.appid))}" data-copy-label="AppID" title="点击复制 AppID">AppID ${esc(String(g.appid))}${svg('copy', 10, 'sam-copyable__icon')}</button>`
    : '';
  const meta = (g && !g.loading && !g.error)
    ? `<div class="sam-side__meta">${appidBtn}<span>${g.total} 个成就</span></div>`
    : `<div class="sam-side__meta">${appidBtn}</div>`;
  const busy = !g || g.loading || !!g.error;
  const hasName = Boolean(name && String(name).trim());
  const nameHtml = hasName
    ? `<button class="sam-side__name sam-copyable" type="button" data-act="copy-text" data-copy="${esc(name)}" data-copy-label="游戏名" title="点击复制游戏名"><span class="sam-copyable__text">${esc(name)}</span>${svg('copy', 12, 'sam-copyable__icon')}</button>`
    : `<div class="sam-side__name">${esc(name || '读取中…')}</div>`;
  return `<div class="sam-side__cover">${coverInner}</div>
    ${nameHtml}
    ${meta}
    <div class="sam-side__dynamic" id="sam-side-dynamic">${sideDynamicHtml()}</div>
    <div class="sam-side__actions">
      <button class="sam-btn" type="button" data-act="refresh-game" ${busy ? 'disabled' : ''}>${svg('refresh', 14)} 刷新数据</button>
      <button class="sam-btn sam-btn--danger" type="button" data-act="reset-game" ${busy ? 'disabled' : ''}>${svg('warning', 14)} 重置成就</button>
    </div>`;
}

function sideDynamicHtml() {
  const g = state.game;
  if (!g) return '';
  if (g.loading) {
    return `<div class="sam-progress-num">— <span>/ —</span></div><div class="sam-bar"><i style="width:0%"></i></div><div class="sam-progress-meta"><span>正在读取成就…</span></div>`;
  }
  if (g.error) {
    return `<div class="sam-modal__note" style="margin-top:4px">读取失败：${esc(g.error)}</div>`;
  }
  const total = g.total || 0;
  const eff = effectiveCount();
  const pct = total ? Math.min(100, (eff / total) * 100) : 0;
  const remain = Math.max(0, total - eff);
  const staged = state.staged.size;
  const rares = g.achievements.filter((a) => a.percent !== null && a.percent < RARE_PERCENT);
  const rareUnlocked = rares.filter((a) => effectiveUnlocked(a)).length;
  let latest = 0;
  for (const a of g.achievements) {
    if (effectiveUnlocked(a) && a.unlockTime) latest = Math.max(latest, a.unlockTime);
  }
  const rows = [];
  rows.push(`<div><dt>成就进度</dt><dd>${g.unlocked} / ${total}</dd></div>`);
  rows.push(`<div><dt>待保存改动</dt><dd>${staged ? `${staged} 处 <button class="sam-link" type="button" data-act="discard-staged">放弃</button>` : '无'}</dd></div>`);
  if (latest) rows.push(`<div><dt>最近解锁</dt><dd>${esc(relativeFromNow(latest))}</dd></div>`);
  if (rares.length) rows.push(`<div><dt>稀有成就</dt><dd>${rareUnlocked} / ${rares.length}</dd></div>`);
  return `<div class="sam-progress-num">${eff} <span>/ ${total}</span></div>
    <div class="sam-bar"><i style="width:${pct.toFixed(1)}%"></i></div>
    <div class="sam-progress-meta"><strong>${total ? pct.toFixed(1) + '%' : '—'}</strong><span>剩余 ${remain} 项</span></div>
    <dl class="sam-facts">${rows.join('')}</dl>`;
}

function sortTitle(sort) {
  if (sort === 'rare') return '稀有 → 常见';
  if (sort === 'common') return '常见 → 稀有';
  return '默认顺序';
}

function nextSort(sort) {
  if (sort === 'default') return 'rare';
  if (sort === 'rare') return 'common';
  return 'default';
}

function panelHeadHtml() {
  const g = state.game;
  const tabs = `<div class="sam-tabs">
      <button class="sam-tab ${state.gameTab === 'achievements' ? 'is-active' : ''}" type="button" data-act="game-tab" data-tab="achievements">成就</button>
      <button class="sam-tab ${state.gameTab === 'stats' ? 'is-active' : ''}" type="button" data-act="game-tab" data-tab="stats">统计</button>
    </div>`;
  if (!g || g.loading || g.error || state.gameTab === 'stats') return tabs;
  const filters = [['all', '全部'], ['unlocked', '已解锁'], ['locked', '未解锁'], ['rare', '稀有']];
  return `${tabs}
    <label class="sam-search sam-search--sm">${svg('search', 13)}<input id="sam-ach-search" type="text" placeholder="搜索成就..." value="${esc(state.achQuery || '')}" autocomplete="off" spellcheck="false"><button class="sam-search__clear" type="button" data-act="clear-ach-search" title="清空搜索" ${state.achQuery ? '' : 'hidden'}>${svg('close', 11)}</button></label>
    <div class="sam-filters" id="sam-ach-filters">${filters.map(([key, label]) => `<button class="sam-pill ${state.achFilter === key ? 'is-active' : ''}" type="button" data-act="ach-filter" data-filter="${key}">${label}</button>`).join('')}</div>
    <div class="sam-icons">
      <button class="sam-iconbtn ${state.achSort !== 'default' ? 'is-on' : ''}" type="button" data-act="cycle-sort" title="排序：${sortTitle(state.achSort)}（点击切换）">${svg('sort', 15)}</button>
      <button class="sam-iconbtn" type="button" data-act="stage-all-unlock" title="全选：把全部可修改成就暂存为解锁">${svg('checkAll', 15)}</button>
      <button class="sam-iconbtn" type="button" data-act="invert-stage" title="反选：切换每个成就的暂存状态">${svg('invert', 15)}</button>
      <button class="sam-iconbtn" type="button" data-act="stage-all-lock" title="锁定全部：把全部可修改成就暂存为锁定">${svg('lock', 15)}</button>
    </div>`;
}

function visibleAchievements() {
  const g = state.game;
  if (!g) return [];
  let list = g.achievements.slice();
  if (state.achFilter === 'unlocked') list = list.filter((a) => effectiveUnlocked(a));
  else if (state.achFilter === 'locked') list = list.filter((a) => !effectiveUnlocked(a));
  else if (state.achFilter === 'rare') list = list.filter((a) => a.percent !== null && a.percent < RARE_PERCENT);
  const q = (state.achQuery || '').trim().toLowerCase();
  if (q) {
    list = list.filter((a) => a.name.toLowerCase().includes(q)
      || a.description.toLowerCase().includes(q)
      || a.key.toLowerCase().includes(q)
      || (a.apiName || '').toLowerCase().includes(q));
  }
  if (state.achSort === 'rare') {
    list.sort((a, b) => (a.percent === null ? 101 : a.percent) - (b.percent === null ? 101 : b.percent));
  } else if (state.achSort === 'common') {
    list.sort((a, b) => (b.percent === null ? -1 : b.percent) - (a.percent === null ? -1 : a.percent));
  }
  return list;
}

function emptyAchDetail() {
  const q = (state.achQuery || '').trim();
  const filterLabel = { all: '全部', unlocked: '已解锁', locked: '未解锁', rare: '稀有' }[state.achFilter] || '全部';
  if (q && state.achFilter === 'all') return `没有名称、描述或 Key 包含「${esc(q)}」的成就。`;
  if (q) return `「${filterLabel}」里没有名称、描述或 Key 包含「${esc(q)}」的成就。`;
  return `当前筛选（${filterLabel}）下没有成就。`;
}

function achRowHtml(a) {
  const eff = effectiveUnlocked(a);
  const staged = state.staged.has(a.key);
  const target = staged ? state.staged.get(a.key) : null;
  const cls = ['sam-ach'];
  cls.push(eff ? 'is-unlocked' : 'is-locked');
  if (staged) cls.push('is-staged');
  if (a.protected) cls.push('is-protected');
  const desc = a.hidden && !eff ? '隐藏成就：解锁前无法查看描述。' : (a.description || '');
  const iconHash = (eff || !a.iconGray) ? a.icon : a.iconGray;
  const cacheKey = state.game.appid + '|' + iconHash;
  let iconInner = `<span class="sam-ach__ph">${svg('trophy', 18)}</span>`;
  if (iconHash) {
    if (iconCache.has(cacheKey)) {
      const url = iconCache.get(cacheKey);
      if (url) iconInner = `<img src="${esc(url)}" alt="">`;
    } else {
      iconInner += `<img data-ach-icon="${esc(iconHash)}" alt="" hidden>`;
    }
  }
  let right = '';
  if (a.percent !== null && a.percent < RARE_PERCENT) {
    right += `<span class="sam-rare">${svg('diamond', 11)} 稀有 ${fmtPct(a.percent)}</span>`;
  } else if (a.percent !== null) {
    right += `<span class="sam-pct">${fmtPct(a.percent)}</span>`;
  }
  if (staged) {
    right += `<span class="sam-stage-tag">待保存 ${target ? svg('check', 11) : svg('lock', 11)}</span>`;
  } else if (a.protected) {
    right += `<span class="sam-protect-tag" title="该成就受 Steam 保护，自动跳过">受保护</span>`;
  } else if (eff) {
    right += `<span class="sam-unlocked-tag" title="已解锁">${svg('check', 13)}</span>`;
  }
  if (a.hidden && !eff) right += `<span class="sam-hidden-tag">隐藏</span>`;
  const tip = (eff && a.unlockTime) ? `解锁时间：${new Date(a.unlockTime * 1000).toLocaleString()}` : '';
  return `<div class="${cls.join(' ')}" role="button" tabindex="0" data-act="ach-toggle" data-key="${esc(a.key)}" title="${esc(tip)}">
    <div class="sam-ach__icon">${iconInner}</div>
    <div class="sam-ach__text"><div class="sam-ach__name">${esc(a.name)}</div><div class="sam-ach__desc">${esc(desc)}</div></div>
    <div class="sam-ach__right">${right}</div>
  </div>`;
}

function statsTabHtml() {
  return `<div class="sam-stats-placeholder"><strong>统计项目暂不可用</strong>
    SteamUnlock 宿主目前没有向插件开放统计项（stats）的读取与写入接口，这个页签暂时无法编辑数值。<br>
    成就的查看、暂存与解锁功能不受影响。</div>`;
}

function achListHtml() {
  const g = state.game;
  if (!g || g.loading) {
    return `<div class="sam-skeleton"><div class="sam-spinner"></div><span>正在读取成就数据…</span></div>`;
  }
  if (g.error) {
    return `<div class="sam-empty"><div class="sam-empty__title">读取成就失败</div><div class="sam-empty__text">${esc(g.error)}</div><button class="sam-link" type="button" data-act="refresh-game">重试</button></div>`;
  }
  if (state.gameTab === 'stats') return statsTabHtml();
  if (!g.achievements.length) {
    return `<div class="sam-empty"><div class="sam-empty__title">没有成就数据</div><div class="sam-empty__text">该游戏没有成就，或 Steam 的成就架构尚未在本机缓存。<br>可以先启动一次游戏，或点左侧「刷新数据」重试。</div></div>`;
  }
  const list = visibleAchievements();
  if (!list.length) {
    return `<div class="sam-empty"><div class="sam-empty__title">没有匹配的成就</div><div class="sam-empty__text">${emptyAchDetail()}</div><button class="sam-link" type="button" data-act="clear-ach-filters">清空筛选</button></div>`;
  }
  return list.map(achRowHtml).join('');
}

function setupAchIconObserver() {
  if (state.observers.ach) {
    state.observers.ach.disconnect();
    state.observers.ach = null;
  }
  const scroll = state.root && state.root.querySelector('#sam-ach-scroll');
  if (!scroll || !state.game) return;
  const imgs = scroll.querySelectorAll('img[data-ach-icon]');
  if (!imgs.length) return;
  if (typeof IntersectionObserver === 'undefined') {
    imgs.forEach((img) => requestAchIcon(state.game.appid, img.dataset.achIcon, img));
    return;
  }
  const io = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const img = entry.target;
      io.unobserve(img);
      if (state.game) requestAchIcon(state.game.appid, img.dataset.achIcon, img);
    }
  }, { root: scroll, rootMargin: '180px 0px' });
  imgs.forEach((img) => io.observe(img));
  state.observers.ach = io;
}

function bannerHtml() {
  const g = state.game;
  if (!g) return '';
  const running = (state.jobs || []).filter((j) => j.app_id === g.appid && j.status === 'running');
  if (!running.length) return '';
  const job = running[0];
  const p = job.progress || {};
  const done = Number(p.done) || 0;
  const total = Number(job.total) || 0;
  const pct = total ? Math.min(100, (done / total) * 100) : 0;
  const stopping = !!job.cancel_requested;
  const kindLabel = job.kind === 'random' ? '随机时间解锁' : '定时解锁';
  const curKey = p.current || '';
  let curName = '';
  if (curKey && state.game) {
    const ach = findAch(curKey);
    if (ach) curName = ach.name;
  }
  let sub;
  if (stopping) sub = '正在停止，已解锁的成就不回退…';
  else if (job.pace === 'interval' && done < total) sub = `已解锁 ${Number(p.ok) || 0} 个 · 下一个约 ${fmtGap(job.gap_min)}–${fmtGap(job.gap_max)} 后${curName ? ' · ' + curName : ''}`;
  else sub = `正在写入${job.game_name ? ' · ' + job.game_name : ''}`;
  return `<div class="sam-progresscard">
    <div class="sam-progresscard__text">${esc(kindLabel)}进行中：<b>${done} / ${total}</b><div class="sam-progresscard__sub">${esc(sub)}</div></div>
    <div class="sam-bar"><i style="width:${pct.toFixed(1)}%"></i></div>
    <button class="sam-btn" type="button" data-act="stop-running-job" data-job="${esc(job.id)}" ${stopping ? 'disabled' : ''}>${svg('stop', 12)} ${stopping ? '停止中…' : '停止'}</button>
  </div>`;
}

function renderGameMain() {
  const main = state.root && state.root.querySelector('#sam-main');
  if (!main) return;
  main.innerHTML = `<div class="sam-gwrap">
      <div class="sam-gamebar" id="sam-gamebar">${gameBarHtml()}</div>
      <div class="sam-banner" id="sam-banner">${bannerHtml()}</div>
      <div class="sam-game-layout">
        <aside class="sam-side" id="sam-side">${sideHtml()}</aside>
        <section class="sam-panel">
          <div class="sam-panel__head" id="sam-panel-head">${panelHeadHtml()}</div>
          <div class="sam-ach-scroll" id="sam-ach-scroll"><div class="sam-ach-list" id="sam-ach-list">${achListHtml()}</div></div>
        </section>
      </div>
    </div>`;
  const sideImg = main.querySelector('img[data-side-cover]');
  if (sideImg && state.game) requestCover(state.game.appid, sideImg);
  setupAchIconObserver();
  updateStatus();
}

function refreshAchList({ preserveScroll = true, resetScroll = false } = {}) {
  const list = state.root && state.root.querySelector('#sam-ach-list');
  const scroll = state.root && state.root.querySelector('#sam-ach-scroll');
  if (!list) return;
  const top = scroll ? scroll.scrollTop : 0;
  list.innerHTML = achListHtml();
  if (scroll) scroll.scrollTop = resetScroll ? 0 : (preserveScroll ? top : 0);
  setupAchIconObserver();
}

function updateSideDynamic() {
  const el = state.root && state.root.querySelector('#sam-side-dynamic');
  if (el) el.innerHTML = sideDynamicHtml();
}

function updateGameBar() {
  const el = state.root && state.root.querySelector('#sam-gamebar');
  if (el) el.innerHTML = gameBarHtml();
}

function updatePanelHead() {
  const el = state.root && state.root.querySelector('#sam-panel-head');
  if (el) el.innerHTML = panelHeadHtml();
}

function updateBanner() {
  const el = state.root && state.root.querySelector('#sam-banner');
  if (el) el.innerHTML = bannerHtml();
}

function updateAchClearBtn() {
  const btn = state.root && state.root.querySelector('[data-act="clear-ach-search"]');
  if (btn) btn.hidden = !(state.achQuery || '');
}

function renderMain() {
  if (!state.root) return;
  if (state.view === 'game') renderGameMain();
  else renderLibraryMain();
}

function pruneStaged() {
  const g = state.game;
  if (!g) { state.staged = new Map(); return; }
  const map = new Map();
  for (const a of g.achievements) {
    if (!state.staged.has(a.key)) continue;
    const target = state.staged.get(a.key);
    if (target !== a.unlocked) map.set(a.key, target);
  }
  state.staged = map;
}

async function openGame(appid, nameHint) {
  appid = Number(appid);
  if (!Number.isFinite(appid) || appid <= 0) return;
  if (state.view === 'library' && state.root) {
    const libScroll = state.root.querySelector('#sam-lib-scroll');
    if (libScroll) state.library.savedScroll = libScroll.scrollTop;
  }
  state.gameSeq += 1;
  const seq = state.gameSeq;
  state.view = 'game';
  state.game = {
    appid,
    name: nameHint || ('AppID ' + appid),
    loading: true,
    error: null,
    achievements: [],
    total: 0,
    unlocked: 0,
  };
  state.staged = new Map();
  state.gameTab = 'achievements';
  state.achFilter = 'all';
  state.achQuery = '';
  state.achSort = 'default';
  state.watchedJobId = null;
  renderTitlebar();
  renderMain();
  updateChipDom();
  updateStatus();
  await loadGameData({ resetStaged: true, seq });
}

async function loadGameData({ resetStaged = false, seq = state.gameSeq } = {}) {
  const game = state.game;
  if (!game) return;
  const appid = game.appid;
  if (!state.game || state.game.appid !== appid) return;
  state.game.loading = true;
  state.game.error = null;
  if (!resetStaged) updateGameBar();
  else {
    // 初次打开已经是 loading 状态，无需重绘
  }
  try {
    const raw = await callBackend('load_achievements', appid);
    if (seq !== state.gameSeq || !state.game || state.game.appid !== appid) return;
    if (raw && raw.ok === false) throw new Error(raw.message || raw.error || '读取成就数据失败');
    const norm = normalizeGameResult(raw, appid, state.game.name);
    state.game = {
      ...state.game,
      name: norm.name || state.game.name,
      loading: false,
      error: null,
      achievements: norm.achievements,
      total: norm.total,
      unlocked: norm.unlocked,
    };
    await preloadAchIcons(appid, state.game.achievements);
    if (seq !== state.gameSeq || !state.game || state.game.appid !== appid) return;
    if (resetStaged) state.staged = new Map();
    else pruneStaged();
    const prog = { unlocked: state.game.unlocked, total: state.game.total };
    if (prog.total) {
      state.progressCache[String(appid)] = prog;
      queueProgressSave(appid, prog.unlocked, prog.total);
    }
  } catch (error) {
    if (seq !== state.gameSeq || !state.game || state.game.appid !== appid) return;
    state.game.loading = false;
    state.game.error = (error && error.message) || String(error);
    state.game.achievements = [];
    state.game.total = 0;
    state.game.unlocked = 0;
    state.staged = new Map();
  }
  if (state.view !== 'game' || !state.game || state.game.appid !== appid || seq !== state.gameSeq) return;
  renderTitlebar();
  renderMain();
  updateChipDom();
  updateStatus();
  pollJobs();
}

function backToLibrary() {
  state.view = 'library';
  state.game = null;
  state.staged = new Map();
  state.watchedJobId = null;
  renderTitlebar();
  renderMain();
  updateChipDom();
  updateStatus();
  updateLibraryClearBtn();
  pollJobs();
}

async function refreshCurrentGame() {
  if (!state.game || state.game.loading) return;
  const seq = ++state.gameSeq;
  state.game.loading = true;
  state.game.error = null;
  renderMain();
  updateStatus();
  await loadGameData({ resetStaged: false, seq });
  if (state.game && !state.game.error) toast('success', '已刷新数据', '成就列表已从 SteamUnlock 重新读取。');
}

/* ----------------------------------------------------------- game actions */

function toggleAchStaged(key) {
  const ach = findAch(key);
  if (!ach || state.saving || !state.game) return;
  if (state.game.loading || state.game.error) return;
  if (ach.protected) {
    toast('info', '受保护的成就', '该成就受 Steam 保护，无法修改，保存时会自动跳过。');
    return;
  }
  const cur = state.staged.has(key) ? state.staged.get(key) : ach.unlocked;
  const next = !cur;
  if (next === ach.unlocked) state.staged.delete(key);
  else state.staged.set(key, next);
  refreshAchList({ preserveScroll: true });
  updateSideDynamic();
  updateGameBar();
  updateStatus();
}

function stageBatch(kind) {
  const g = state.game;
  if (!g || g.loading || g.error || state.saving) return;
  for (const a of g.achievements) {
    if (a.protected) continue;
    let target;
    if (kind === 'unlock') target = true;
    else if (kind === 'lock') target = false;
    else target = !effectiveUnlocked(a);
    if (target === a.unlocked) state.staged.delete(a.key);
    else state.staged.set(a.key, target);
  }
  refreshAchList({ preserveScroll: true });
  updateSideDynamic();
  updateGameBar();
  updateStatus();
  const n = state.staged.size;
  if (n) toast('info', '已暂存改动', `已暂存 ${n} 个成就改动，记得点右上角「保存改动」。`);
  else toast('info', '没有待保存的改动', '当前暂存状态已经和已保存的一致。');
}

function discardStaged() {
  if (!state.staged.size) return;
  state.staged.clear();
  refreshAchList({ preserveScroll: true });
  updateSideDynamic();
  updateGameBar();
  updateStatus();
  toast('info', '已放弃改动', '所有暂存改动已撤销。');
}

async function saveChanges() {
  const g = state.game;
  if (!g || g.loading || g.error || state.saving) return;
  if (!state.staged.size) {
    toast('info', '没有待保存的改动', '先在成就列表里点选要修改的成就，右上角「保存改动」会亮起。');
    return;
  }
  if (!state.backendReady) {
    toast('error', 'Python 后端不可用', '需要启用插件并授权 python 权限后才能写入成就。');
    return;
  }
  const toggles = [];
  for (const [key, unlock] of state.staged.entries()) {
    const ach = findAch(key);
    if (!ach) continue;
    toggles.push({ key: ach.apiName || key, unlock, row_key: key });
  }
  if (!toggles.length) {
    toast('info', '没有待保存的改动', '暂存的成就已经不在当前列表中，请重新选择。');
    return;
  }
  state.saving = true;
  updateGameBar();
  updateStatus();
  try {
    const res = await callBackend('save_changes', g.appid, toggles);
    const results = (res && res.results) || [];
    const failed = results.filter((r) => !r.ok);
    for (const f of failed) {
      if (/protect|保护|family|共享/i.test(f.message || '')) {
        const ach = state.game.achievements.find((a) => a.apiName === f.key || a.key === f.key);
        if (ach) ach.protected = true;
      }
    }
    state.saving = false;
    await loadGameData({ resetStaged: true, seq: ++state.gameSeq });
    if (failed.length) {
      toast('warning', '部分改动未保存', `${failed.length} 项未能写入：${failed[0].message || '未知原因'}`);
    } else {
      toast('success', '已保存改动', `已写入 ${results.length} 项改动。`);
    }
  } catch (error) {
    state.saving = false;
    updateGameBar();
    updateStatus();
    toast('error', '保存失败', (error && error.message) || String(error));
  }
}

/* --------------------------------------------------------- job polling */

async function pollJobs() {
  if (state.polling || !state.root) return;
  state.polling = true;
  try {
    if (!state.backendReady) return;
    const res = await callBackend('jobs_list');
    if (!res || !res.ok) return;
    const jobs = res.jobs || [];
    state.jobs = jobs;
    const nowRunning = new Set(jobs.filter((j) => j.status === 'running').map((j) => j.id));
    const vanished = [];
    for (const id of state.lastRunningIds) {
      if (!nowRunning.has(id)) vanished.push(id);
    }
    if (state.watchedJobId && !jobs.some((j) => j.id === state.watchedJobId) && !state.finalizing.has(state.watchedJobId)) {
      vanished.push(state.watchedJobId);
    }
    state.lastRunningIds = nowRunning;
    updateChipDom();
    updateBanner();
    if (state.modal && typeof state.modal.onJobsUpdate === 'function') state.modal.onJobsUpdate(jobs);
    for (const id of vanished) finalizeJob(id);
  } catch (_) {
    // 静默忽略轮询失败
  } finally {
    state.polling = false;
  }
}

async function finalizeJob(jobId) {
  if (!jobId || state.finalizing.has(jobId)) return;
  state.finalizing.add(jobId);
  try {
    const res = await callBackend('job_get', jobId);
    if (state.watchedJobId === jobId) state.watchedJobId = null;
    const job = res && res.ok ? res.job : null;
    updateBanner();
    if (!job) return;
    const progress = job.progress || {};
    const ok = Number(progress.ok) || 0;
    const failed = Number(progress.failed) || 0;
    const total = Number(job.total) || 0;
    const label = job.kind === 'random' ? '随机时间解锁' : '定时解锁';
    if (job.status === 'cancelled') {
      toast('info', `已停止${label}`, `已解锁 ${ok} 个成就，已解锁的不会回退。`);
    } else if (job.status === 'failed') {
      toast('error', `${label}失败`, job.error || '任务执行失败');
    } else if (failed > 0) {
      const first = (job.failures && job.failures[0] && job.failures[0].message) ? `：${job.failures[0].message}` : '';
      toast('warning', `${label}完成（有 ${failed} 项失败）`, `成功 ${ok} / ${total} 个${first}`);
    } else {
      toast('success', `${label}完成`, `已解锁 ${ok} / ${total} 个成就。`);
    }
    try { await callBackend('remove_job', jobId); } catch (_) { /* ignore */ }
    if (state.view === 'game' && state.game && state.game.appid === job.app_id && !state.game.loading) {
      // 重新读取成就，让页面显示真实结果（保留未保存暂存中仍然有效的部分）
      await loadGameData({ resetStaged: false, seq: state.gameSeq });
    }
    pollJobs();
  } catch (_) {
    // 忽略 finalize 失败
  } finally {
    state.finalizing.delete(jobId);
  }
}

async function stopJob(jobId) {
  if (!jobId) return;
  try {
    const res = await callBackend('cancel_job', jobId);
    if (!res || !res.ok) toast('error', '无法停止任务', (res && res.message) || '任务可能已经结束');
    else toast('info', '正在停止…', '已解锁的成就不会回退。');
    pollJobs();
  } catch (error) {
    toast('error', '停止失败', (error && error.message) || String(error));
  }
}
/* ----------------------------------------------------------- modal base */

function openModal(controller) {
  state.modal = controller;
  renderModalLayer();
}

function closeModal() {
  const ctl = state.modal;
  state.modal = null;
  renderModalLayer();
  if (ctl && typeof ctl.onClose === 'function') {
    try { ctl.onClose(); } catch (_) { /* ignore */ }
  }
}

function rerenderModal() {
  renderModalLayer();
}

function renderModalLayer() {
  if (!state.root) return;
  const layer = state.root.querySelector('#sam-layer');
  if (!layer) return;
  const ctl = state.modal;
  if (!ctl) {
    layer.classList.remove('is-open');
    layer.innerHTML = '';
    return;
  }
  const cls = ctl.size === 'sm' ? 'sam-modal sam-modal--sm' : (ctl.size === 'wide' ? 'sam-modal sam-modal--wide' : 'sam-modal');
  const existingModal = layer.classList.contains('is-open')
    ? layer.querySelector('.sam-overlay .sam-modal')
    : null;
  if (existingModal) {
    // 复用已有浮层和弹窗节点，避免每次切换选项都重播入场动画、重新计算背景模糊而闪屏
    const oldBody = existingModal.querySelector('.sam-modal__body');
    const scrollTop = oldBody ? oldBody.scrollTop : 0;
    existingModal.className = cls;
    existingModal.innerHTML = ctl.render();
    const newBody = existingModal.querySelector('.sam-modal__body');
    if (newBody && scrollTop) newBody.scrollTop = scrollTop;
  } else {
    layer.classList.add('is-open');
    layer.innerHTML = `<div class="sam-overlay" data-backdrop><div class="${cls}" role="dialog" aria-modal="true">${ctl.render()}</div></div>`;
  }
  if (typeof ctl.afterRender === 'function') {
    try { ctl.afterRender(); } catch (_) { /* ignore */ }
  }
}

function modalHead(iconName, title, warn = false) {
  return `<div class="sam-modal__head ${warn ? 'sam-modal__head--warn' : ''}">${svg(iconName, 18)}<h2 class="sam-modal__title">${esc(title)}</h2></div>`;
}

function optGroup(label, inner, hint = '') {
  return `<div class="sam-optgroup"><span class="sam-optlabel">${label}</span>${inner}${hint ? `<div class="sam-opt-hint">${hint}</div>` : ''}</div>`;
}

function pillsHtml(items, activeValue, act, dataKey = 'value') {
  return `<div class="sam-pills">${items.map((item) => {
    const active = String(item.value) === String(activeValue);
    return `<button class="sam-pill ${active ? 'is-active' : ''}" type="button" data-act="${esc(act)}" data-${dataKey}="${esc(item.value)}" ${item.disabled ? 'disabled' : ''} title="${esc(item.title || '')}">${item.label}</button>`;
  }).join('')}</div>`;
}

/* ------------------------------------------------------ picker shared form */

const GAP_PRESETS = [
  { key: 'fast', label: '快速 · 5–15 秒', min: 5, max: 15 },
  { key: 'standard', label: '标准 · 15–45 秒', min: 15, max: 45 },
  { key: 'slow', label: '缓慢 · 60–180 秒', min: 60, max: 180 },
  { key: 'custom', label: '自定义', custom: true },
];
const GAP_MAX = 7 * 86400;

function newPickerForm() {
  return {
    mode: 'count',
    scope: 'all',
    count: 0,
    order: 'random',
    picked: [],
    gapPreset: 'standard',
    customMin: { d: 0, h: 0, m: 0, s: 15 },
    customMax: { d: 0, h: 0, m: 0, s: 45 },
  };
}

function partsToSeconds(parts) {
  const p = parts || {};
  return clampInt(p.d, 0, 7, 0) * 86400 + clampInt(p.h, 0, 23, 0) * 3600
    + clampInt(p.m, 0, 59, 0) * 60 + clampInt(p.s, 0, 59, 0);
}

function computeGaps(form) {
  if (form.gapPreset === 'custom') {
    const min = partsToSeconds(form.customMin);
    const max = partsToSeconds(form.customMax);
    if (min > GAP_MAX) return { min, max, error: '单个间隔上限为 7 天' };
    if (max > GAP_MAX) return { min, max, error: '单个间隔上限为 7 天' };
    if (max < min) return { min, max, error: '最长间隔不能小于最短间隔' };
    return { min, max, error: '' };
  }
  const preset = GAP_PRESETS.find((p) => p.key === form.gapPreset) || GAP_PRESETS[1];
  return { min: preset.min, max: preset.max, error: '' };
}

function gapColHtml(label, field, parts) {
  return `<div><div class="sam-gapcol__label">${label}</div><div class="sam-gapinputs">
    <input type="text" inputmode="numeric" maxlength="1" data-gap="${field}" data-part="d" value="${parts.d}" aria-label="${label} 天"><span>天</span>
    <input type="text" inputmode="numeric" maxlength="2" data-gap="${field}" data-part="h" value="${parts.h}" aria-label="${label} 小时"><span>时</span>
    <input type="text" inputmode="numeric" maxlength="2" data-gap="${field}" data-part="m" value="${parts.m}" aria-label="${label} 分"><span>分</span>
    <input type="text" inputmode="numeric" maxlength="2" data-gap="${field}" data-part="s" value="${parts.s}" aria-label="${label} 秒"><span>秒</span>
  </div></div>`;
}

function gapPillsHtml(form) {
  return pillsHtml(GAP_PRESETS.map((p) => ({ value: p.key, label: p.label })), form.gapPreset, 'gap-preset');
}

function customGapHtml(form) {
  if (form.gapPreset !== 'custom') return '';
  const gaps = computeGaps(form);
  return `<div class="sam-gap-panel">
    <div class="sam-gapgrid">${gapColHtml('最短间隔', 'customMin', form.customMin)}${gapColHtml('最长间隔', 'customMax', form.customMax)}</div>
    <div class="sam-error" id="sam-gap-err" ${gaps.error ? '' : 'hidden'}>${esc(gaps.error)}</div>
  </div>`;
}

function unlockablePool() {
  if (!state.game || !state.game.achievements) return [];
  return state.game.achievements.filter((a) => !a.protected && !effectiveUnlocked(a));
}

function scopePool(scope) {
  const pool = unlockablePool();
  if (scope === 'all') return pool;
  const threshold = scope === 'lt1' ? 1 : (scope === 'lt5' ? 5 : 10);
  return pool.filter((a) => a.percent !== null && a.percent < threshold);
}

function orderPool(list, order) {
  const arr = list.slice();
  if (order === 'common') {
    arr.sort((a, b) => (b.percent === null ? -1 : b.percent) - (a.percent === null ? -1 : a.percent));
  } else if (order === 'rare') {
    arr.sort((a, b) => (a.percent === null ? 101 : a.percent) - (b.percent === null ? 101 : b.percent));
  } else if (order === 'random') {
    return shuffleArray(arr);
  }
  return arr;
}

function countChoices(available) {
  if (available <= 0) return [];
  const out = [{ value: 0, label: '全部剩余' }];
  const seen = new Set([available]);
  for (const frac of [0.25, 0.5, 0.75]) {
    let n = Math.round(available * frac);
    if (n < 1) n = 1;
    if (n >= available || seen.has(n)) continue;
    seen.add(n);
    out.push({ value: n, label: n + ' 个' });
  }
  return out;
}

function resolveSelectedKeys(form) {
  if (!state.game) return [];
  if (form.mode === 'specified') {
    const keys = [];
    for (const key of form.picked) {
      const ach = findAch(key);
      if (ach && !ach.protected && !effectiveUnlocked(ach)) keys.push(key);
    }
    return keys;
  }
  const pool = scopePool(form.scope);
  const ordered = orderPool(pool, form.order);
  const n = form.count > 0 ? Math.min(form.count, ordered.length) : ordered.length;
  return ordered.slice(0, n).map((a) => a.key);
}

function pickRowHtml(a, picked) {
  const idx = picked.indexOf(a.key);
  const checked = idx >= 0;
  let pct = '';
  if (a.percent !== null) pct = (a.percent < RARE_PERCENT ? '稀有 ' : '') + fmtPct(a.percent);
  return `<label class="sam-pickrow ${checked ? 'is-checked' : ''}" data-pick-key="${esc(a.key)}" data-pick-q="${esc((a.name + ' ' + a.description + ' ' + a.key + ' ' + (a.apiName || '')).toLowerCase())}">
    <input type="checkbox" data-act="pick-toggle" data-key="${esc(a.key)}" ${checked ? 'checked' : ''}>
    <span class="sam-pickrow__name">${esc(a.name)}</span>
    ${pct ? `<span class="sam-pickrow__pct">${esc(pct)}</span>` : ''}
    <span class="sam-pickrow__order">${checked ? idx + 1 : ''}</span>
  </label>`;
}

function pickBlockHtml(pool, picked) {
  const rows = pool.length ? pool.map((a) => pickRowHtml(a, picked)).join('') : '<div class="sam-pick-empty">没有可解锁的成就</div>';
  return `<div class="sam-pick">
    <div class="sam-pick__bar"><span>已选 <b data-pick-count>${picked.length}</b> / ${pool.length}</span><span class="sam-pick__acts"><button class="sam-link" type="button" data-act="pick-all">全选</button><button class="sam-link" type="button" data-act="pick-none">清空</button></span></div>
    <label class="sam-search sam-search--sm">${svg('search', 13)}<input type="text" data-pick-search placeholder="搜索成就..." autocomplete="off" spellcheck="false"></label>
    <div class="sam-pick__list" data-pick-list>${rows}</div>
  </div>`;
}

function pickerSectionsHtml(form) {
  let out = optGroup('解锁哪些成就', pillsHtml([
    { value: 'count', label: '按数量随机' },
    { value: 'specified', label: '指定成就' },
  ], form.mode, 'pick-mode'));
  if (form.mode === 'count') {
    const pool = unlockablePool();
    const scopeItems = [
      { value: 'all', label: `全部成就 (${pool.length})`, disabled: pool.length === 0 },
      { value: 'lt1', label: `稀有 &lt; 1% (${scopePool('lt1').length})`, disabled: scopePool('lt1').length === 0 },
      { value: 'lt5', label: `稀有 &lt; 5% (${scopePool('lt5').length})`, disabled: scopePool('lt5').length === 0 },
      { value: 'lt10', label: `稀有 &lt; 10% (${scopePool('lt10').length})`, disabled: scopePool('lt10').length === 0 },
    ];
    out += optGroup('解锁范围', pillsHtml(scopeItems, form.scope, 'pick-scope'));
    const available = scopePool(form.scope).length;
    const choices = countChoices(available);
    out += optGroup('解锁数量', choices.length ? pillsHtml(choices, form.count, 'pick-count') : '<div class="sam-opt-hint">该范围下没有可解锁的成就</div>');
    out += optGroup('解锁顺序', pillsHtml([
      { value: 'random', label: '随机顺序' },
      { value: 'common', label: '常见 → 稀有' },
      { value: 'rare', label: '稀有 → 常见' },
    ], form.order, 'pick-order'));
  } else {
    out += `<div class="sam-optgroup"><span class="sam-optlabel">选择成就（按勾选顺序解锁）</span>${pickBlockHtml(unlockablePool(), form.picked)}</div>`;
  }
  return out;
}

function togglePicked(picked, key) {
  const idx = picked.indexOf(key);
  if (idx >= 0) picked.splice(idx, 1);
  else picked.push(key);
}

function syncPickBlock(block, picked) {
  if (!block) return;
  const countEl = block.querySelector('[data-pick-count]');
  if (countEl) countEl.textContent = String(picked.length);
  block.querySelectorAll('.sam-pickrow').forEach((row) => {
    const key = row.dataset.pickKey;
    const idx = picked.indexOf(key);
    const checked = idx >= 0;
    row.classList.toggle('is-checked', checked);
    const input = row.querySelector('input[type="checkbox"]');
    if (input) input.checked = checked;
    const order = row.querySelector('.sam-pickrow__order');
    if (order) order.textContent = checked ? String(idx + 1) : '';
  });
}

function filterPickRows(block, query) {
  if (!block) return;
  const q = (query || '').trim().toLowerCase();
  let visible = 0;
  block.querySelectorAll('.sam-pickrow').forEach((row) => {
    const show = !q || (row.dataset.pickQ || '').includes(q);
    row.style.display = show ? '' : 'none';
    if (show) visible += 1;
  });
  let empty = block.querySelector('.sam-pick-empty[data-filter-empty]');
  if (!visible) {
    if (!empty) {
      empty = document.createElement('div');
      empty.className = 'sam-pick-empty';
      empty.dataset.filterEmpty = '1';
      empty.textContent = '没有匹配的成就';
      const list = block.querySelector('[data-pick-list]');
      if (list) list.appendChild(empty);
    }
  } else if (empty) {
    empty.remove();
  }
}

function pickerAction(form, act, el) {
  if (act === 'pick-mode') { form.mode = el.dataset.value; rerenderModal(); return true; }
  if (act === 'pick-scope') { form.scope = el.dataset.value; form.count = 0; rerenderModal(); return true; }
  if (act === 'pick-count') { form.count = parseInt(el.dataset.value, 10) || 0; rerenderModal(); return true; }
  if (act === 'pick-order') { form.order = el.dataset.value; rerenderModal(); return true; }
  if (act === 'gap-preset') { form.gapPreset = el.dataset.value; rerenderModal(); return true; }
  if (act === 'pick-toggle') {
    togglePicked(form.picked, el.dataset.key);
    syncPickBlock(el.closest('.sam-pick'), form.picked);
    if (state.modal && typeof state.modal.updateDerived === 'function') state.modal.updateDerived();
    return true;
  }
  if (act === 'pick-all') {
    for (const a of unlockablePool()) {
      if (!form.picked.includes(a.key)) form.picked.push(a.key);
    }
    rerenderModal();
    return true;
  }
  if (act === 'pick-none') { form.picked = []; rerenderModal(); return true; }
  return false;
}

function pickerInput(e, form) {
  const t = e.target;
  if (!t || !t.matches) return false;
  if (t.matches('[data-gap]')) {
    const field = t.dataset.gap;
    const part = t.dataset.part;
    const limits = { d: 7, h: 23, m: 59, s: 59 };
    let raw = String(t.value || '').replace(/\D/g, '');
    if (raw.length > 2) raw = raw.slice(0, 2);
    const max = limits[part] === undefined ? 59 : limits[part];
    const value = raw === '' ? 0 : Math.min(parseInt(raw, 10), max);
    t.value = raw === '' ? '' : String(value);
    const store = field === 'customMin' ? form.customMin : form.customMax;
    store[part] = value;
    if (state.modal && typeof state.modal.updateDerived === 'function') state.modal.updateDerived();
    return true;
  }
  if (t.matches('[data-pick-search]')) {
    filterPickRows(t.closest('.sam-pick'), t.value);
    return true;
  }
  return false;
}

/* ---------------------------------------------------------- time helpers */

function initScheduleTime(offsetSec = 300) {
  const d = new Date(Date.now() + offsetSec * 1000);
  d.setSeconds(0, 0);
  return { h: d.getHours(), m: d.getMinutes(), s: 0 };
}

function timeFieldsHtml(t) {
  return `<div class="sam-timegrid">
    <div class="sam-timebox"><input class="sam-timeinput" type="text" inputmode="numeric" maxlength="2" data-time="h" value="${pad2(t.h)}" aria-label="时"><span class="sam-timeunit">时</span></div>
    <div class="sam-timebox"><input class="sam-timeinput" type="text" inputmode="numeric" maxlength="2" data-time="m" value="${pad2(t.m)}" aria-label="分"><span class="sam-timeunit">分</span></div>
    <div class="sam-timebox"><input class="sam-timeinput" type="text" inputmode="numeric" maxlength="2" data-time="s" value="${pad2(t.s)}" aria-label="秒"><span class="sam-timeunit">秒</span></div>
  </div>
  <div class="sam-quickrow">
    <button class="sam-quick" type="button" data-act="time-quick" data-offset="60">1 分钟后</button>
    <button class="sam-quick" type="button" data-act="time-quick" data-offset="300">5 分钟后</button>
    <button class="sam-quick" type="button" data-act="time-quick" data-offset="1800">30 分钟后</button>
    <button class="sam-quick" type="button" data-act="time-quick" data-offset="3600">1 小时后</button>
  </div>`;
}

function timeTargetFromForm(t) {
  const now = new Date();
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate(),
    clampInt(t.h, 0, 23, 0), clampInt(t.m, 0, 59, 0), clampInt(t.s, 0, 59, 0), 0);
  if (d.getTime() <= Date.now() + 500) d.setDate(d.getDate() + 1);
  return d.getTime();
}

function timeWhenLine(t) {
  const target = timeTargetFromForm(t) / 1000;
  const remain = Math.max(0, target - Date.now() / 1000);
  return `${dayLabel(target)} <b>${fmtClockAuto(target)}</b> 开始（还有 ${countdownText(remain)}）`;
}

function handleTimeInput(e, holder) {
  const t = e.target;
  if (!t || !t.matches || !t.matches('[data-time]')) return false;
  const field = t.dataset.time;
  const limits = { h: 23, m: 59, s: 59 };
  let raw = String(t.value || '').replace(/\D/g, '');
  if (raw.length > 2) raw = raw.slice(0, 2);
  const max = limits[field] === undefined ? 59 : limits[field];
  const value = raw === '' ? 0 : Math.min(parseInt(raw, 10), max);
  t.value = raw === '' ? '' : String(value);
  holder.time[field] = value;
  if (state.modal && typeof state.modal.updateDerived === 'function') state.modal.updateDerived();
  return true;
}

function applyQuickTime(holder, offset) {
  const d = new Date(Date.now() + offset * 1000);
  holder.time = { h: d.getHours(), m: d.getMinutes(), s: d.getSeconds() };
  if (state.root) {
    state.root.querySelectorAll('.sam-timeinput[data-time]').forEach((input) => {
      input.value = pad2(holder.time[input.dataset.time] || 0);
    });
  }
  if (state.modal && typeof state.modal.updateDerived === 'function') state.modal.updateDerived();
}

function handleTimeQuick(el, holder) {
  if (!el || el.dataset.act !== 'time-quick') return false;
  const offset = parseInt(el.dataset.offset, 10) || 60;
  applyQuickTime(holder, offset);
  return true;
}

/* ------------------------------------------------------ random unlock modal */

function randomSummaryHtml(form) {
  const gaps = computeGaps(form);
  const keys = resolveSelectedKeys(form);
  const n = keys.length;
  const protectedCount = state.game.achievements.filter((a) => a.protected).length;
  const rarePool = unlockablePool().filter((a) => a.percent !== null && a.percent < RARE_PERCENT).length;
  let main;
  if (!n) {
    main = form.mode === 'specified' ? '请先勾选要解锁的成就。' : '当前范围内没有可解锁的成就。';
  } else {
    let orderText;
    if (form.mode === 'specified') orderText = '按你勾选的顺序';
    else if (form.order === 'common') orderText = '按稀有度从常见到稀有排序';
    else if (form.order === 'rare') orderText = '按稀有度从稀有到常见排序';
    else orderText = '随机顺序';
    main = `将解锁 <b>${n}</b> 个成就（${orderText}）`;
    if (n > 1) {
      main += gaps.min === gaps.max
        ? `，每两个之间等待 ${fmtGap(gaps.min)}`
        : `，每两个之间随机等 ${fmtGap(gaps.min)} 到 ${fmtGap(gaps.max)}`;
      main += `，预计耗时 ${fmtGap((n - 1) * gaps.min)} – ${fmtGap((n - 1) * gaps.max)}。`;
    } else {
      main += '。';
    }
  }
  const lines = [`<div id="sam-random-main">${main}</div>`];
  if (rarePool > 0 && form.mode === 'count' && form.scope === 'all') {
    lines.push(`<div>候选项里有 ${rarePool} 个是全服解锁率低于 5% 的稀有成就。</div>`);
  }
  if (protectedCount > 0) lines.push(`<div>受保护的成就已自动跳过（${protectedCount} 个）。</div>`);
  if (gaps.error) lines.push(`<div class="sam-error">${esc(gaps.error)}</div>`);
  return lines.join('');
}

function updateRandomDerived(form) {
  if (!state.root) return;
  const lead = state.root.querySelector('#sam-random-lead');
  if (lead) lead.innerHTML = randomSummaryHtml(form);
  const okBtn = state.root.querySelector('#sam-random-ok');
  const n = resolveSelectedKeys(form).length;
  const gaps = computeGaps(form);
  if (okBtn) {
    okBtn.textContent = n ? `开始解锁 ${n} 个` : '开始解锁';
    okBtn.disabled = n === 0 || !!gaps.error;
  }
}

function openRandomUnlockModal() {
  if (!state.game || state.game.loading || state.game.error) return;
  if (!unlockablePool().length) {
    toast('info', '没有可解锁的成就', '该游戏所有可修改的成就都已经解锁了。');
    return;
  }
  const form = newPickerForm();
  const ctl = {
    submitting: false,
    render() {
      const n = resolveSelectedKeys(form).length;
      return modalHead('bolt', '随机时间解锁') + `<div class="sam-modal__body">
          <div class="sam-modal__lead" id="sam-random-lead">${randomSummaryHtml(form)}</div>
          <p class="sam-modal__note">过程中可以随时点进度条上的「停止」，已经解锁的成就不回退。</p>
          ${pickerSectionsHtml(form)}
          ${optGroup('解锁间隔', gapPillsHtml(form) + customGapHtml(form))}
        </div>
        <div class="sam-modal__foot">
          <button class="sam-btn sam-btn--ghost" type="button" data-act="m-close">取消</button>
          <button class="sam-btn sam-btn--primary" type="button" data-act="m-start-random" id="sam-random-ok">${n ? `开始解锁 ${n} 个` : '开始解锁'}</button>
        </div>`;
    },
    afterRender() { updateRandomDerived(form); },
    updateDerived() { updateRandomDerived(form); },
    onClick(act, el) {
      if (act === 'm-close') { closeModal(); return true; }
      if (pickerAction(form, act, el)) return true;
      if (act === 'm-start-random') { startRandomUnlock(form, ctl); return true; }
      return false;
    },
    onInput(e) {
      if (pickerInput(e, form)) return;
      handleTimeInput(e, form);
    },
  };
  openModal(ctl);
}

async function startRandomUnlock(form, ctl) {
  if (ctl.submitting) return;
  const g = state.game;
  if (!g) return;
  const keys = resolveSelectedKeys(form);
  const gaps = computeGaps(form);
  if (!keys.length) { toast('error', '没有可解锁的成就', '请调整范围或勾选成就。'); return; }
  if (gaps.error) { toast('error', '解锁间隔无效', gaps.error); return; }
  if (!state.backendReady) { toast('error', 'Python 后端不可用', '请先启用插件并授权 python 权限。'); return; }
  ctl.submitting = true;
  const okBtn = state.root && state.root.querySelector('#sam-random-ok');
  if (okBtn) okBtn.disabled = true;
  const payload = {
    app_id: g.appid,
    game_name: g.name,
    mode: form.mode,
    scope: form.scope,
    count: form.mode === 'count' ? keys.length : 0,
    order: form.order,
    keys: form.mode === 'specified' ? keys : null,
    gap_min: gaps.min,
    gap_max: gaps.max,
  };
  try {
    const res = await callBackend('start_random', payload);
    if (!res || !res.ok) {
      toast('error', '无法开始随机解锁', (res && res.message) || '未知错误');
      return;
    }
    state.watchedJobId = res.job_id;
    if (res.job) {
      state.jobs = [res.job, ...state.jobs.filter((j) => j.id !== res.job.id)];
    }
    closeModal();
    updateChipDom();
    updateBanner();
    toast('info', '已开始随机解锁', `将解锁 ${res.total} 个成就，可随时在进度条上停止。`);
    pollJobs();
  } catch (error) {
    toast('error', '开始失败', (error && error.message) || String(error));
  } finally {
    ctl.submitting = false;
    const btn = state.root && state.root.querySelector('#sam-random-ok');
    if (btn) updateRandomDerived(form);
  }
}

/* ------------------------------------------------------ schedule single modal */

function scheduleLeadHtml(form, targetTs) {
  const keys = resolveSelectedKeys(form);
  const n = keys.length;
  const gaps = computeGaps(form);
  if (!n) return '请先选择要解锁的成就。';
  const target = targetTs / 1000;
  let text = `将在 <b>${dayLabel(target)} ${fmtClockAuto(target)}</b> 开始解锁 <b>${n}</b> 个成就`;
  if (form.pace === 'interval') {
    text += gaps.min === gaps.max
      ? `，每两个之间等待 ${fmtGap(gaps.min)}（按间隔逐个解锁）。`
      : `，每两个之间随机等 ${fmtGap(gaps.min)} 到 ${fmtGap(gaps.max)}（按间隔逐个解锁）。`;
  } else {
    text += '，全部在同一秒立刻连续解锁。';
  }
  if (gaps.error) text += `<div class="sam-error">${esc(gaps.error)}</div>`;
  return text;
}

function updateScheduleDerived(form) {
  if (!state.root) return;
  const targetTs = timeTargetFromForm(form.time);
  const lead = state.root.querySelector('#sam-sched-lead');
  if (lead) lead.innerHTML = scheduleLeadHtml(form, targetTs);
  const when = state.root.querySelector('#sam-sched-when');
  if (when) when.innerHTML = timeWhenLine(form.time);
  const okBtn = state.root.querySelector('#sam-sched-ok');
  const n = resolveSelectedKeys(form).length;
  const gaps = computeGaps(form);
  if (okBtn) {
    okBtn.textContent = n ? `排入定时（${n} 个）` : '排入定时';
    okBtn.disabled = n === 0 || !!gaps.error;
  }
}

function openScheduleModal() {
  if (!state.game || state.game.loading || state.game.error) return;
  if (!unlockablePool().length) {
    toast('info', '没有可解锁的成就', '该游戏所有可修改的成就都已经解锁了。');
    return;
  }
  const form = { ...newPickerForm(), pace: 'instant', time: initScheduleTime(300) };
  const ctl = {
    submitting: false,
    render() {
      const n = resolveSelectedKeys(form).length;
      return modalHead('clock', '定时解锁') + `<div class="sam-modal__body">
          <div class="sam-modal__lead" id="sam-sched-lead">${scheduleLeadHtml(form, timeTargetFromForm(form.time))}</div>
          <p class="sam-modal__note">到点前请保持本工具和 Steam 都开着；中途可以在标题栏的定时任务里取消，已经解锁的不会回退。</p>
          ${optGroup('解锁时刻', timeFieldsHtml(form.time) + `<div class="sam-whenline" id="sam-sched-when">${timeWhenLine(form.time)}</div>`)}
          ${optGroup('解锁节奏', `<div class="sam-pills">${pillsHtml([
            { value: 'instant', label: '立刻全部解锁' },
            { value: 'interval', label: '按间隔逐个解锁' },
          ], form.pace, 'sched-pace')}</div>${form.pace === 'interval' ? `<div class="sam-gap-panel"><div style="margin-bottom:8px">${gapPillsHtml(form)}</div>${form.gapPreset === 'custom' ? customGapHtml(form) : ''}</div>` : ''}`)}
          ${pickerSectionsHtml(form)}
        </div>
        <div class="sam-modal__foot">
          <button class="sam-btn sam-btn--ghost" type="button" data-act="m-close">取消</button>
          <button class="sam-btn sam-btn--primary" type="button" data-act="m-sched-ok" id="sam-sched-ok">${n ? `排入定时（${n} 个）` : '排入定时'}</button>
        </div>`;
    },
    afterRender() { updateScheduleDerived(form); },
    updateDerived() { updateScheduleDerived(form); },
    onClick(act, el) {
      if (act === 'm-close') { closeModal(); return true; }
      if (handleTimeQuick(el, form)) return true;
      if (act === 'sched-pace') { form.pace = el.dataset.value; rerenderModal(); return true; }
      if (pickerAction(form, act, el)) return true;
      if (act === 'm-sched-ok') { submitSchedule(form, ctl); return true; }
      return false;
    },
    onInput(e) {
      if (handleTimeInput(e, form)) return;
      if (pickerInput(e, form)) return;
    },
  };
  openModal(ctl);
}

async function submitSchedule(form, ctl) {
  if (ctl.submitting) return;
  const g = state.game;
  if (!g) return;
  const keys = resolveSelectedKeys(form);
  const gaps = computeGaps(form);
  if (!keys.length) { toast('error', '没有可解锁的成就', '请调整范围或勾选成就。'); return; }
  if (form.pace === 'interval' && gaps.error) { toast('error', '解锁间隔无效', gaps.error); return; }
  if (!state.backendReady) { toast('error', 'Python 后端不可用', '请先启用插件并授权 python 权限。'); return; }
  const at = timeTargetFromForm(form.time) / 1000;
  ctl.submitting = true;
  const okBtn = state.root && state.root.querySelector('#sam-sched-ok');
  if (okBtn) okBtn.disabled = true;
  const payload = {
    app_id: g.appid,
    game_name: g.name,
    at,
    pace: form.pace,
    gap_min: form.pace === 'interval' ? gaps.min : 0,
    gap_max: form.pace === 'interval' ? gaps.max : 0,
    mode: form.mode,
    scope: form.scope,
    count: form.mode === 'count' ? keys.length : 0,
    order: form.order,
    keys: form.mode === 'specified' ? keys : null,
  };
  try {
    const res = await callBackend('create_scheduled', payload);
    if (!res || !res.ok) {
      toast('error', '无法排入定时', (res && res.message) || '未知错误');
      return;
    }
    const job = res.job || {};
    closeModal();
    toast('success', '已排入定时解锁', `《${g.name}》将在 ${dayLabel(at)} ${fmtClockAuto(at)} 开始解锁。`);
    pollJobs();
  } catch (error) {
    toast('error', '排入定时失败', (error && error.message) || String(error));
  } finally {
    ctl.submitting = false;
    if (state.root && state.modal === ctl) updateScheduleDerived(form);
  }
}
/* ---------------------------------------------------- batch schedule modal */

/** 按批量解锁弹窗的搜索词过滤游戏（名称 / AppID / "appid 数字" 均可匹配）。 */
function batchFilteredGames(b, games) {
  const q = String((b && b.search) || '').trim().toLowerCase();
  if (!q) return games;
  return games.filter((g) => g.name.toLowerCase().includes(q)
    || String(g.appid).includes(q)
    || ('appid ' + g.appid).includes(q));
}

/** 生成弹窗里的游戏勾选列表 HTML；无匹配时给出对应提示。 */
function batchGameRowsHtml(b, games) {
  const list = batchFilteredGames(b, games);
  if (!list.length) {
    return `<div class="sam-pick-empty">${(b && b.search) ? '没有匹配的游戏' : '没有游戏'}</div>`;
  }
  const selectedSet = new Set(b.selected);
  return list.map((g) => {
    const checked = selectedSet.has(g.appid);
    return `<label class="sam-sch-game ${checked ? 'is-checked' : ''}"><input type="checkbox" data-act="batch-toggle-game" data-appid="${g.appid}" ${checked ? 'checked' : ''}><span class="sam-sch-game__name">${esc(g.name)}</span><span class="sam-sch-game__type">${TYPE_LABELS[g.type] || '其他'}</span></label>`;
  }).join('');
}

/** 搜索输入时只更新游戏列表 DOM，保持输入框焦点与弹窗滚动位置。 */
function refreshBatchGameList(b) {
  if (!state.root) return;
  const list = state.root.querySelector('[data-batch-games]');
  if (!list) return;
  list.innerHTML = batchGameRowsHtml(b, libraryItems());
  list.scrollTop = 0;
}

function batchSelectedGames(b) {
  const ids = new Set(b.selected);
  return libraryItems().filter((g) => ids.has(g.appid));
}

function ensureBatchAch(b, appid) {
  if (!appid) return;
  if (b.achCache[appid] || b.achLoading[appid]) return;
  b.achLoading[appid] = true;
  delete b.achError[appid];
  callBackend('load_achievements', appid).then((raw) => {
    if (raw && raw.ok === false) throw new Error(raw.message || raw.error || '读取成就失败');
    const norm = normalizeGameResult(raw, appid, '');
    b.achCache[appid] = norm.achievements.filter((a) => !a.unlocked && !a.protected);
  }).catch((error) => {
    b.achError[appid] = (error && error.message) || String(error);
  }).finally(() => {
    b.achLoading[appid] = false;
    if (state.modal && state.modal.batch === b) {
      refreshBatchPickDom(b);
      if (typeof state.modal.updateDerived === 'function') state.modal.updateDerived();
    }
  });
}

function batchPickAreaHtml(b) {
  if (b.mode !== 'specified') return '';
  const games = batchSelectedGames(b);
  if (!games.length) return `<div class="sam-opt-hint">先在上面的游戏列表里勾选游戏。</div>`;
  if (!b.activeApp || !games.some((g) => g.appid === b.activeApp)) b.activeApp = games[0].appid;
  const appid = b.activeApp;
  const tabs = `<div class="sam-batch-tabs">${games.map((g) => `<button class="sam-pill ${g.appid === appid ? 'is-active' : ''}" type="button" data-act="batch-pick-game" data-appid="${g.appid}">${esc(g.name)} <span class="sam-pill__count">${(b.picked[g.appid] || []).length}</span></button>`).join('')}</div>`;
  if (b.achError[appid]) {
    return tabs + `<div class="sam-empty__text" style="padding:12px 4px">读取成就失败：${esc(b.achError[appid])} <button class="sam-link" type="button" data-act="batch-retry-ach">重试</button></div>`;
  }
  if (b.achLoading[appid] || !b.achCache[appid]) {
    ensureBatchAch(b, appid);
    return tabs + `<div class="sam-skeleton" style="padding:18px;height:auto"><div class="sam-spinner"></div><span>正在读取成就…</span></div>`;
  }
  const pool = b.achCache[appid];
  const picked = b.picked[appid] || [];
  return tabs + pickBlockHtml(pool, picked);
}

function refreshBatchPickDom(b) {
  if (!state.root) return;
  const el = state.root.querySelector('[data-batch-pick]');
  if (el) el.innerHTML = batchPickAreaHtml(b);
}

function batchLeadHtml(b) {
  const games = batchSelectedGames(b);
  const gaps = computeGaps(b);
  const target = timeTargetFromForm(b.time) / 1000;
  if (!games.length) return '请先在上面的游戏列表里选择至少一个游戏。';
  let text = `将在 <b>${dayLabel(target)} ${fmtClockAuto(target)}</b> 为 <b>${games.length}</b> 个游戏开始解锁：`;
  if (b.mode === 'count') {
    text += b.count > 0 ? `每个游戏解锁 <b>${b.count}</b> 个成就` : '每个游戏解锁全部剩余成就';
    text += b.order === 'common' ? '（常见 → 稀有）' : (b.order === 'rare' ? '（稀有 → 常见）' : '（随机顺序）');
    if (b.pace === 'interval') {
      text += gaps.min === gaps.max
        ? `，按间隔逐个解锁，每两个之间等待 ${fmtGap(gaps.min)}。`
        : `，按间隔逐个解锁，每两个之间随机等 ${fmtGap(gaps.min)} 到 ${fmtGap(gaps.max)}。`;
    } else {
      text += '，全部在同一秒立刻连续解锁。';
    }
  } else {
    const totalPicked = games.reduce((sum, g) => sum + ((b.picked[g.appid] || []).length), 0);
    text += `按每个游戏指定的成就解锁（已指定 <b>${totalPicked}</b> 个）`;
    if (b.pace === 'interval') {
      text += gaps.min === gaps.max
        ? `，按间隔逐个解锁，每两个之间等待 ${fmtGap(gaps.min)}。`
        : `，按间隔逐个解锁，每两个之间随机等 ${fmtGap(gaps.min)} 到 ${fmtGap(gaps.max)}。`;
    } else {
      text += '，全部在同一秒立刻连续解锁。';
    }
  }
  if (gaps.error && b.pace === 'interval') text += `<div class="sam-error">${esc(gaps.error)}</div>`;
  return text;
}

function updateBatchDerived(b) {
  if (!state.root) return;
  const lead = state.root.querySelector('#sam-batch-lead');
  if (lead) lead.innerHTML = batchLeadHtml(b);
  const when = state.root.querySelector('#sam-batch-when');
  if (when) when.innerHTML = timeWhenLine(b.time);
  const okBtn = state.root.querySelector('#sam-batch-ok');
  const count = b.selected.length;
  if (okBtn) {
    okBtn.textContent = count ? `排入定时（${count} 个游戏）` : '排入定时';
    okBtn.disabled = count === 0 || (b.pace === 'interval' && !!computeGaps(b).error);
  }
}

function openBatchScheduleModal() {
  if (!state.library.loaded) {
    toast('info', '游戏库还没加载完', '请稍等游戏库扫描完成后再试。');
    return;
  }
  const items = libraryItems();
  if (!items.length) {
    toast('info', '游戏库是空的', '先在 SteamUnlock 里添加游戏后再来定时批量解锁。');
    return;
  }
  const b = {
    time: initScheduleTime(300),
    search: '',
    pace: 'instant',
    gapPreset: 'standard',
    customMin: { d: 0, h: 0, m: 0, s: 15 },
    customMax: { d: 0, h: 0, m: 0, s: 45 },
    selected: [],
    mode: 'count',
    count: 5,
    order: 'random',
    activeApp: null,
    picked: {},
    achCache: {},
    achLoading: {},
    achError: {},
  };
  const presetCounts = [0, 3, 5, 10, 20];
  const ctl = {
    batch: b,
    submitting: false,
    render() {
      const games = libraryItems();
      const selCount = b.selected.length;
      const customVal = b.count > 0 && !presetCounts.includes(b.count) ? String(b.count) : '';
      const countPills = [
        { value: 0, label: '全部剩余' },
        { value: 3, label: '3 个' },
        { value: 5, label: '5 个' },
        { value: 10, label: '10 个' },
        { value: 20, label: '20 个' },
      ];
      const gameRows = batchGameRowsHtml(b, games);
      const countBlock = `<div class="sam-optlabel" style="margin-top:10px">每个游戏解锁数量</div>
          <div class="sam-pills" style="align-items:center">${pillsHtml(countPills, b.count, 'batch-count')}
            <input class="sam-input" style="width:88px;height:28px;font-size:12px;padding:0 8px" type="text" inputmode="numeric" maxlength="3" data-mfield="batch-count" placeholder="自定义" value="${esc(customVal)}" aria-label="每个游戏自定义解锁数量">
          </div>
          <div class="sam-optlabel" style="margin-top:10px">解锁顺序</div>
          ${pillsHtml([
            { value: 'random', label: '随机顺序' },
            { value: 'common', label: '常见 → 稀有' },
            { value: 'rare', label: '稀有 → 常见' },
          ], b.order, 'batch-order')}`;
      const specifiedBlock = `<div data-batch-pick>${batchPickAreaHtml(b)}</div>`;
      return modalHead('clock', '定时批量解锁') + `<div class="sam-modal__body">
          <div class="sam-modal__lead" id="sam-batch-lead">${batchLeadHtml(b)}</div>
          <p class="sam-modal__note">到点前请保持本工具和 Steam 都开着；中途可以在标题栏的定时任务里逐个取消，已经解锁的不会回退。</p>
          ${optGroup('解锁时刻', timeFieldsHtml(b.time) + `<div class="sam-whenline" id="sam-batch-when">${timeWhenLine(b.time)}</div>`)}
          ${optGroup('解锁节奏', `<div class="sam-pills">${pillsHtml([
            { value: 'instant', label: '立刻全部解锁' },
            { value: 'interval', label: '按间隔逐个解锁' },
          ], b.pace, 'batch-pace')}</div>${b.pace === 'interval' ? `<div class="sam-gap-panel"><div>${gapPillsHtml(b)}</div>${b.gapPreset === 'custom' ? customGapHtml(b) : ''}</div>` : ''}`)}
          <div class="sam-optgroup">
            <span class="sam-optlabel">选择游戏（${selCount} / ${games.length}）</span>
            <label class="sam-search sam-search--sm sam-batch-search">${svg('search', 13)}<input id="sam-batch-search" type="text" placeholder="搜索筛选游戏名称或 AppID..." value="${esc(b.search || '')}" autocomplete="off" spellcheck="false"><button class="sam-search__clear" type="button" data-act="batch-clear-search" title="清空搜索" ${b.search ? '' : 'hidden'}>${svg('close', 11)}</button></label>
            <div class="sam-pick__bar" style="margin-bottom:6px"><span>已选 <b>${selCount}</b> 个游戏</span><span class="sam-pick__acts"><button class="sam-link" type="button" data-act="batch-games-all">全选</button><button class="sam-link" type="button" data-act="batch-games-none">清空</button></span></div>
            <div class="sam-sch-game-list" data-batch-games>${gameRows}</div>
          </div>
          ${optGroup('解锁内容', `<div class="sam-pills">${pillsHtml([
            { value: 'count', label: '按数量随机' },
            { value: 'specified', label: '指定成就' },
          ], b.mode, 'batch-mode')}</div>${b.mode === 'count' ? countBlock : `<div style="margin-top:10px">${specifiedBlock}</div>`}`)}
        </div>
        <div class="sam-modal__foot">
          <button class="sam-btn sam-btn--ghost" type="button" data-act="m-close">取消</button>
          <button class="sam-btn sam-btn--primary" type="button" data-act="batch-ok" id="sam-batch-ok">${selCount ? `排入定时（${selCount} 个游戏）` : '排入定时'}</button>
        </div>`;
    },
    afterRender() { updateBatchDerived(b); },
    updateDerived() { updateBatchDerived(b); },
    onClick(act, el) {
      if (act === 'm-close') { closeModal(); return true; }
      if (handleTimeQuick(el, b)) return true;
      if (act === 'batch-pace') { b.pace = el.dataset.value; rerenderModal(); return true; }
      if (act === 'gap-preset') { b.gapPreset = el.dataset.value; rerenderModal(); return true; }
      if (act === 'batch-games-all') {
        b.selected = libraryItems().map((g) => g.appid);
        if (b.mode === 'specified') {
          const games = batchSelectedGames(b);
          if (games.length) { b.activeApp = games[0].appid; ensureBatchAch(b, b.activeApp); }
        }
        rerenderModal();
        return true;
      }
      if (act === 'batch-games-none') { b.selected = []; b.activeApp = null; rerenderModal(); return true; }
      if (act === 'batch-clear-search') {
        b.search = '';
        const input = state.root && state.root.querySelector('#sam-batch-search');
        if (input) { input.value = ''; input.focus(); }
        if (el && el.hidden !== undefined) el.hidden = true;
        refreshBatchGameList(b);
        return true;
      }
      if (act === 'batch-toggle-game') {
        const appid = Number(el.dataset.appid);
        if (!Number.isFinite(appid)) return true;
        const idx = b.selected.indexOf(appid);
        if (el.checked || idx < 0) {
          if (idx < 0) b.selected.push(appid);
          if (b.mode === 'specified' && (b.activeApp === null || !batchSelectedGames(b).some((g) => g.appid === b.activeApp))) {
            b.activeApp = appid;
            ensureBatchAch(b, appid);
          }
        } else {
          b.selected = b.selected.filter((id) => id !== appid);
          if (b.activeApp === appid) {
            const rest = batchSelectedGames(b);
            b.activeApp = rest.length ? rest[0].appid : null;
            if (b.activeApp) ensureBatchAch(b, b.activeApp);
          }
        }
        rerenderModal();
        return true;
      }
      if (act === 'batch-mode') {
        b.mode = el.dataset.value;
        if (b.mode === 'specified') {
          const games = batchSelectedGames(b);
          if (games.length) {
            if (!b.activeApp || !games.some((g) => g.appid === b.activeApp)) b.activeApp = games[0].appid;
            ensureBatchAch(b, b.activeApp);
          }
        }
        rerenderModal();
        return true;
      }
      if (act === 'batch-count') { b.count = parseInt(el.dataset.value, 10) || 0; rerenderModal(); return true; }
      if (act === 'batch-order') { b.order = el.dataset.value; rerenderModal(); return true; }
      if (act === 'batch-pick-game') {
        const appid = Number(el.dataset.appid);
        if (Number.isFinite(appid)) { b.activeApp = appid; ensureBatchAch(b, appid); rerenderModal(); }
        return true;
      }
      if (act === 'batch-retry-ach') {
        if (b.activeApp) { delete b.achError[b.activeApp]; delete b.achCache[b.activeApp]; ensureBatchAch(b, b.activeApp); rerenderModal(); }
        return true;
      }
      if (act === 'pick-toggle' || act === 'pick-all' || act === 'pick-none') {
        const appid = b.activeApp;
        if (!appid) return true;
        const pool = b.achCache[appid] || [];
        const picked = b.picked[appid] || (b.picked[appid] = []);
        if (act === 'pick-toggle') {
          togglePicked(picked, el.dataset.key);
          syncPickBlock(el.closest('.sam-pick'), picked);
        } else if (act === 'pick-all') {
          b.picked[appid] = pool.map((a) => a.key);
          refreshBatchPickDom(b);
        } else {
          b.picked[appid] = [];
          refreshBatchPickDom(b);
        }
        const tabCount = state.root && state.root.querySelector(`[data-act="batch-pick-game"][data-appid="${appid}"] .sam-pill__count`);
        if (tabCount) tabCount.textContent = String((b.picked[appid] || []).length);
        updateBatchDerived(b);
        return true;
      }
      if (act === 'batch-ok') { submitBatch(b, ctl); return true; }
      return false;
    },
    onInput(e) {
      const t = e.target;
      if (t && t.id === 'sam-batch-search') {
        b.search = t.value || '';
        const clearBtn = t.parentNode && t.parentNode.querySelector('.sam-search__clear');
        if (clearBtn) clearBtn.hidden = !b.search;
        refreshBatchGameList(b);
        return;
      }
      if (t && t.matches && t.matches('[data-mfield="batch-count"]')) {
        let raw = String(t.value || '').replace(/\D/g, '').slice(0, 3);
        t.value = raw;
        b.count = raw === '' ? 0 : parseInt(raw, 10);
        updateBatchDerived(b);
        return;
      }
      if (handleTimeInput(e, b)) return;
      if (pickerInput(e, b)) return;
    },
  };
  openModal(ctl);
}

async function submitBatch(b, ctl) {
  if (ctl.submitting) return;
  const selected = batchSelectedGames(b);
  if (!selected.length) { toast('error', '还没有选择游戏', '请先在「选择游戏」里勾选至少一个游戏。'); return; }
  const gaps = computeGaps(b);
  if (b.pace === 'interval' && gaps.error) { toast('error', '解锁间隔无效', gaps.error); return; }
  const targetMs = timeTargetFromForm(b.time);
  if (targetMs / 1000 <= Date.now() / 1000 + 0.5) { toast('error', '定时时刻已经过去', '请重新选择时刻。'); return; }
  const games = [];
  if (b.mode === 'specified') {
    for (const g of selected) {
      const keys = (b.picked[g.appid] || []).slice();
      if (!keys.length) continue;
      games.push({ app_id: g.appid, game_name: g.name, mode: 'specified', keys });
    }
    if (!games.length) {
      toast('error', '还没有指定成就', '在「指定成就」模式下，请至少为一个游戏勾选要解锁的成就。');
      return;
    }
  } else {
    for (const g of selected) games.push({ app_id: g.appid, game_name: g.name, mode: 'count', scope: 'all', order: b.order, count: b.count, keys: [] });
  }
  ctl.submitting = true;
  const okBtn = state.root && state.root.querySelector('#sam-batch-ok');
  if (okBtn) okBtn.disabled = true;
  try {
    const res = await callBackend('create_scheduled_batch', {
      at: targetMs / 1000,
      pace: b.pace,
      gap_min: b.pace === 'interval' ? gaps.min : 0,
      gap_max: b.pace === 'interval' ? gaps.max : 0,
      games,
    });
    if (!res || !res.ok) {
      toast('error', '无法排入定时', (res && res.message) || '未知错误');
      return;
    }
    const created = res.created || [];
    const skipped = res.skipped || [];
    closeModal();
    toast('success', '已排入定时解锁', `${created.length} 个游戏将在 ${dayLabel(targetMs / 1000)} ${fmtClockAuto(targetMs / 1000)} 开始解锁。`);
    if (skipped.length) {
      const names = skipped.slice(0, 2).map((s) => s.name).join('、');
      toast('warning', '部分游戏已跳过', `${skipped.length} 个游戏没有可解锁的成就：${names}${skipped.length > 2 ? ' 等' : ''}。`);
    }
    pollJobs();
  } catch (error) {
    toast('error', '排入定时失败', (error && error.message) || String(error));
  } finally {
    ctl.submitting = false;
    if (state.root && state.modal === ctl) updateBatchDerived(b);
  }
}

/* ------------------------------------------------------------ jobs modal */

function jobSummary(job) {
  const parts = [];
  if (job.mode === 'specified') {
    parts.push(`指定 ${job.total} 个`);
  } else {
    parts.push(job.total ? `${job.total} 个` : '全部剩余');
    parts.push(job.order === 'common' ? '常见先' : (job.order === 'rare' ? '稀有先' : '随机顺序'));
    if (job.scope && job.scope !== 'all') parts.push({ lt1: '稀有<1%', lt5: '稀有<5%', lt10: '稀有<10%' }[job.scope] || '');
  }
  if (job.pace === 'instant') parts.push('立刻解锁');
  else parts.push(job.gap_min === job.gap_max ? `间隔 ${fmtGap(job.gap_min)}` : `间隔 ${fmtGap(job.gap_min)}–${fmtGap(job.gap_max)}`);
  return parts.filter(Boolean).join(' · ');
}

function jobRowHtml(job) {
  const now = Date.now() / 1000;
  const name = job.game_name || ('AppID ' + job.app_id);
  const progress = job.progress || {};
  const done = Number(progress.done) || 0;
  const total = Number(job.total) || 0;
  if (job.status === 'running') {
    const stopping = !!job.cancel_requested;
    const sub = `${stopping ? '正在停止…' : `解锁中 ${done} / ${total}`} · ${jobSummary(job)}`;
    const when = job.at ? `${fmtClockAuto(job.at)} 开始` : '';
    return `<div class="sam-job">
      <div class="sam-job__main"><div class="sam-job__name">${esc(name)}</div><div class="sam-job__sub">${esc(sub)}</div></div>
      <div class="sam-job__side"><span>${esc(when)}</span><span>${stopping ? '停止中' : '进行中'}</span></div>
      <div class="sam-job__acts"><button class="sam-btn" type="button" data-act="job-cancel" data-job="${esc(job.id)}" ${stopping ? 'disabled' : ''}>取消</button></div>
    </div>`;
  }
  const target = Number(job.at) || 0;
  const remain = Math.max(0, target - now);
  const sub = `${dayLabel(target)} ${fmtClockAuto(target)} · ${jobSummary(job)}`;
  return `<div class="sam-job">
    <div class="sam-job__main"><div class="sam-job__name">${esc(name)}</div><div class="sam-job__sub">${esc(sub)}</div></div>
    <div class="sam-job__side"><span>${remain <= 1 ? '即将开始' : '还有 ' + countdownText(remain)}</span><span>${fmtClockAuto(target)}</span></div>
    <div class="sam-job__acts">
      <button class="sam-btn" type="button" data-act="job-start-now" data-job="${esc(job.id)}">立刻开始</button>
      <button class="sam-btn" type="button" data-act="job-cancel" data-job="${esc(job.id)}">取消</button>
    </div>
  </div>`;
}

function jobsModalListHtml() {
  const jobs = state.jobs || [];
  if (!jobs.length) return `<p class="sam-modal__text" style="margin:8px 0">还没有定时任务。在游戏页点「定时解锁」，或在游戏库点「定时批量解锁」。</p>`;
  return `<div class="sam-joblist">${jobs.map(jobRowHtml).join('')}</div>`;
}

function jobsNowLine() {
  return `当前时间 <b>${fmtClock(Date.now() / 1000, true)}</b>`;
}

function updateJobsModalDom() {
  if (!state.root || !state.modal || !state.modal.isJobs) return;
  const list = state.root.querySelector('#sam-jobs-list');
  if (list) {
    const html = jobsModalListHtml();
    if (list.dataset.sig !== html) {
      list.innerHTML = html;
      list.dataset.sig = html;
    }
  }
  const nowEl = state.root.querySelector('#sam-jobs-now');
  if (nowEl) nowEl.innerHTML = jobsNowLine();
}

function openJobsModal() {
  const ctl = {
    size: 'wide',
    isJobs: true,
    render() {
      return modalHead('clock', '定时解锁任务') + `<div class="sam-modal__body">
          <p class="sam-modal__note" style="margin-top:2px">到点前请保持本工具和 Steam 都开着。到点时会在后台逐个写入成就；中途可以取消，已经解锁的不会回退。</p>
          <div id="sam-jobs-list">${jobsModalListHtml()}</div>
          <div class="sam-whenline" id="sam-jobs-now">${jobsNowLine()}</div>
        </div>
        <div class="sam-modal__foot"><button class="sam-btn sam-btn--primary" type="button" data-act="m-close">关闭</button></div>`;
    },
    onClick(act, el) {
      if (act === 'm-close') { closeModal(); return true; }
      if (act === 'job-cancel') { cancelJobFromModal(el.dataset.job); return true; }
      if (act === 'job-start-now') { startJobNow(el.dataset.job); return true; }
      return false;
    },
    onJobsUpdate() { updateJobsModalDom(); },
  };
  openModal(ctl);
  updateJobsModalDom();
}

async function cancelJobFromModal(jobId) {
  if (!jobId) return;
  try {
    const res = await callBackend('cancel_job', jobId);
    if (!res || !res.ok) {
      toast('error', '无法取消任务', (res && res.message) || '任务可能已经结束');
    } else if (res.status === 'cancelled') {
      toast('info', '已取消定时任务', '该任务不会再执行。');
    } else {
      toast('info', '正在停止…', '已经解锁的成就不会回退。');
    }
    await pollJobs();
    updateJobsModalDom();
  } catch (error) {
    toast('error', '取消失败', (error && error.message) || String(error));
  }
}

async function startJobNow(jobId) {
  if (!jobId) return;
  try {
    const res = await callBackend('start_job_now', jobId);
    if (!res || !res.ok) {
      toast('error', '无法立刻开始', (res && res.message) || '任务可能已经结束');
    } else {
      toast('info', '已开始执行', '任务正在后台按设定解锁。');
    }
    await pollJobs();
    updateJobsModalDom();
  } catch (error) {
    toast('error', '启动失败', (error && error.message) || String(error));
  }
}

/* ----------------------------------------------------------- reset / appid */

let resetting = false;

function openResetModal() {
  const g = state.game;
  if (!g || g.loading || g.error) return;
  const unlocked = g.achievements.filter((a) => a.unlocked).length;
  const ctl = {
    size: 'sm',
    render() {
      return modalHead('warning', '重置全部成就？', true) + `<div class="sam-modal__body">
          <p class="sam-modal__text">该操作会把《${esc(g.name)}》的全部成就锁定为未解锁状态（当前已解锁 ${unlocked} 个），且无法撤销。请确认你了解风险后再继续。</p>
          <p class="sam-modal__note">当前 SteamUnlock 宿主没有开放统计项接口，因此这里只会重置成就，不会清零统计数值。</p>
        </div>
        <div class="sam-modal__foot">
          <button class="sam-btn sam-btn--ghost" type="button" data-act="m-close">取消</button>
          <button class="sam-btn sam-btn--danger" type="button" data-act="m-reset-confirm">确认重置</button>
        </div>`;
    },
    onClick(act) {
      if (act === 'm-close') { closeModal(); return true; }
      if (act === 'm-reset-confirm') { confirmReset(); return true; }
      return false;
    },
  };
  openModal(ctl);
}

async function confirmReset() {
  if (resetting || !state.game) return;
  const g = state.game;
  if (!state.backendReady) { toast('error', 'Python 后端不可用', '需要启用插件并授权 python 权限。'); return; }
  resetting = true;
  try {
    const res = await callBackend('reset_achievements', g.appid);
    if (!res || !res.ok) {
      toast('error', '重置失败', (res && res.message) || '未知错误');
      return;
    }
    closeModal();
    if (state.game && state.game.appid === g.appid) {
      await loadGameData({ resetStaged: true, seq: ++state.gameSeq });
    }
    toast('success', '已重置成就', '已将全部成就锁定为未解锁状态。');
  } catch (error) {
    toast('error', '重置失败', (error && error.message) || String(error));
  } finally {
    resetting = false;
  }
}

function openAppIdModal() {
  let value = '';
  const ctl = {
    size: 'sm',
    render() {
      return modalHead('search', '按 AppID 打开') + `<div class="sam-modal__body">
          <p class="sam-modal__text">游戏没出现在列表里时，可以直接填它的 AppID。在 Steam 库页面右键游戏 →「属性」→「常规」里能看到 AppID。</p>
          <label class="sam-optlabel" for="sam-appid-input">AppID</label>
          <input class="sam-input" id="sam-appid-input" type="text" inputmode="numeric" autocomplete="off" spellcheck="false" placeholder="例如 730" value="${esc(value)}">
          <p class="sam-field__hint" id="sam-appid-hint">${value ? `将打开 AppID ${esc(value)}。` : '只填数字，例如 730。'}</p>
        </div>
        <div class="sam-modal__foot">
          <button class="sam-btn sam-btn--ghost" type="button" data-act="m-close">取消</button>
          <button class="sam-btn sam-btn--primary" type="button" data-act="m-open-appid">打开</button>
        </div>`;
    },
    afterRender() {
      const input = state.root && state.root.querySelector('#sam-appid-input');
      if (input) { input.focus(); input.select(); }
    },
    onClick(act) {
      if (act === 'm-close') { closeModal(); return true; }
      if (act === 'm-open-appid') { submitAppId(); return true; }
      return false;
    },
    onInput(e) {
      if (e.target && e.target.id === 'sam-appid-input') {
        value = String(e.target.value || '').replace(/\D/g, '').slice(0, 10);
        if (e.target.value !== value) e.target.value = value;
        const hint = state.root && state.root.querySelector('#sam-appid-hint');
        if (hint) hint.textContent = value ? `将打开 AppID ${value}。` : '只填数字，例如 730。';
      }
    },
    onKey(e) {
      if (e.key === 'Enter') { submitAppId(); return true; }
      return false;
    },
  };
  function submitAppId() {
    const id = parseInt(value, 10);
    if (!Number.isFinite(id) || id <= 0) {
      toast('error', 'AppID 无效', '请输入纯数字的 AppID，例如 730。');
      return;
    }
    const item = libraryItems().find((g) => g.appid === id);
    closeModal();
    openGame(id, item ? item.name : ('AppID ' + id));
  }
  openModal(ctl);
}

/* ----------------------------------------------------------------- settings */

function openSettingsModal() {
  state.settings.sub = 'main';
  const ctl = {
    size: 'sm',
    render() {
      if (state.settings.sub === 'about') {
        return modalHead('info', '关于') + `<div class="sam-modal__body">
            <div class="sam-about">
              <p><b>SAM 成就管理器（SteamUnlock 插件版）</b> · v${esc(PLUGIN_VERSION)}</p>
              <p>本插件使用 SteamUnlock 插件 API 实现，提供 Steam 成就的浏览、稀有筛选、暂存与解锁管理功能。</p>
            </div>
          </div>
          <div class="sam-modal__foot"><button class="sam-btn sam-btn--ghost" type="button" data-act="m-close">关闭</button></div>`;
      }
      return modalHead('gear', '设置') + `<div class="sam-modal__body">
          <div class="sam-settings-list">
            <button class="sam-setting" type="button" data-act="settings-about">
              <div class="sam-setting__main"><span class="sam-setting__title">关于</span><span class="sam-setting__sub">版本 ${esc(PLUGIN_VERSION)}</span></div>
              <span class="sam-setting__arrow">${svg('chevRight', 14)}</span>
            </button>
          </div>
        </div>
        <div class="sam-modal__foot"><button class="sam-btn sam-btn--ghost" type="button" data-act="m-close">关闭</button></div>`;
    },
    onClick(act) {
      if (act === 'm-close') { closeModal(); return true; }
      if (act === 'settings-about') { state.settings.sub = 'about'; rerenderModal(); return true; }
      return false;
    },
  };
  openModal(ctl);
}

/* ----------------------------------------------------------- page actions */

function fallbackCopyText(text) {
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.cssText = 'position:fixed;top:-1000px;left:-1000px;width:1px;height:1px;opacity:0;';
  const host = state.root || document.body;
  const prev = document.activeElement;
  host.appendChild(area);
  try {
    area.focus({ preventScroll: true });
    area.select();
    area.setSelectionRange(0, text.length);
    return document.execCommand('copy');
  } catch (error) {
    return false;
  } finally {
    area.remove();
    if (prev && typeof prev.focus === 'function') {
      try { prev.focus({ preventScroll: true }); } catch (error) { /* ignore */ }
    }
  }
}

async function copyToClipboard(text) {
  const value = String(text == null ? '' : text);
  if (!value) return false;
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch (error) {
      /* 权限或非安全上下文时退回 execCommand */
    }
  }
  return fallbackCopyText(value);
}

async function handlePageAction(act, el) {
  switch (act) {
    case 'lib-type': {
      state.library.type = el.dataset.type || 'all';
      renderLibraryContent({ preserveScroll: false });
      break;
    }
    case 'clear-filters': {
      state.library.query = '';
      state.library.type = 'all';
      state.library.source = 'all';
      const input = state.root && state.root.querySelector('#sam-lib-search');
      if (input) input.value = '';
      updateLibraryClearBtn();
      renderLibraryContent({ preserveScroll: false });
      break;
    }
    case 'clear-lib-search': {
      state.library.query = '';
      const input = state.root && state.root.querySelector('#sam-lib-search');
      if (input) { input.value = ''; input.focus(); }
      updateLibraryClearBtn();
      renderLibraryContent({ preserveScroll: false });
      break;
    }
    case 'rescan':
    case 'retry-library': {
      await loadLibrary(true);
      break;
    }
    case 'copy-text': {
      const text = String(el.dataset.copy || '');
      const label = String(el.dataset.copyLabel || '');
      if (!text) break;
      const ok = await copyToClipboard(text);
      if (ok) toast('success', '已复制到剪贴板', label ? `${label}：${text}` : text);
      else toast('warning', '复制失败', '当前环境不允许写入剪贴板，请手动选中文字复制。');
      break;
    }
    case 'open-game': {
      const appid = Number(el.dataset.appid);
      const item = libraryItems().find((g) => g.appid === appid);
      await openGame(appid, item ? item.name : undefined);
      break;
    }
    case 'open-appid': openAppIdModal(); break;
    case 'batch-schedule': openBatchScheduleModal(); break;
    case 'back-library': backToLibrary(); break;
    case 'random-unlock': openRandomUnlockModal(); break;
    case 'schedule-unlock': openScheduleModal(); break;
    case 'save-changes': await saveChanges(); break;
    case 'refresh-game': await refreshCurrentGame(); break;
    case 'reset-game': openResetModal(); break;
    case 'game-tab': {
      state.gameTab = el.dataset.tab || 'achievements';
      updatePanelHead();
      refreshAchList({ resetScroll: true });
      updateStatus();
      break;
    }
    case 'ach-filter': {
      state.achFilter = el.dataset.filter || 'all';
      updatePanelHead();
      refreshAchList({ resetScroll: true });
      updateStatus();
      break;
    }
    case 'clear-ach-filters': {
      state.achFilter = 'all';
      state.achQuery = '';
      updatePanelHead();
      refreshAchList({ resetScroll: true });
      updateStatus();
      break;
    }
    case 'clear-ach-search': {
      state.achQuery = '';
      updatePanelHead();
      updateAchClearBtn();
      refreshAchList({ resetScroll: true });
      const input = state.root && state.root.querySelector('#sam-ach-search');
      if (input) input.focus();
      break;
    }
    case 'cycle-sort': {
      state.achSort = nextSort(state.achSort);
      updatePanelHead();
      refreshAchList({ resetScroll: true });
      break;
    }
    case 'stage-all-unlock': stageBatch('unlock'); break;
    case 'stage-all-lock': stageBatch('lock'); break;
    case 'invert-stage': stageBatch('invert'); break;
    case 'discard-staged': discardStaged(); break;
    case 'ach-toggle': toggleAchStaged(el.dataset.key); break;
    case 'open-jobs': openJobsModal(); break;
    case 'open-settings': openSettingsModal(); break;
    case 'stop-running-job': await stopJob(el.dataset.job); break;
    default: break;
  }
}

function onRootClick(e) {
  const target = e.target;
  if (!target || !target.closest) return;
  const backdrop = target.closest('[data-backdrop]');
  if (backdrop && target === backdrop) {
    if (state.modal && state.modal.closable !== false) closeModal();
    return;
  }
  const actEl = target.closest('[data-act]');
  if (!actEl) return;
  const act = actEl.dataset.act;
  if (act === 'toast-close') {
    removeToast(actEl.closest('.sam-toast'));
    return;
  }
  if (actEl.closest('.sam-modal')) {
    if (state.modal && typeof state.modal.onClick === 'function') {
      let handled = false;
      try { handled = state.modal.onClick(act, actEl, e); } catch (error) {
        toast('error', '操作失败', (error && error.message) || String(error));
        handled = true;
      }
      if (handled) return;
    }
    return;
  }
  Promise.resolve(handlePageAction(act, actEl, e)).catch((error) => {
    toast('error', '操作失败', (error && error.message) || String(error));
  });
}

function onRootInput(e) {
  const t = e.target;
  if (!t || !t.matches) return;
  if (t.closest('.sam-modal')) {
    if (state.modal && typeof state.modal.onInput === 'function') state.modal.onInput(e);
    return;
  }
  if (t.id === 'sam-lib-search') {
    state.library.query = t.value;
    updateLibraryClearBtn();
    renderLibraryContent({ preserveScroll: false });
    return;
  }
  if (t.id === 'sam-ach-search') {
    state.achQuery = t.value;
    updateAchClearBtn();
    refreshAchList({ resetScroll: true });
  }
}

function onRootChange(e) {
  const t = e.target;
  if (!t || t.id !== 'sam-lib-source') return;
  state.library.source = t.value || 'all';
  renderLibraryContent({ preserveScroll: false });
}

function onDocumentKeydown(e) {
  const tag = (e.target && e.target.tagName) || '';
  const isTyping = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
  if (state.modal) {
    if (e.key === 'Escape') {
      if (typeof state.modal.onKey === 'function' && state.modal.onKey(e)) return;
      if (state.modal.closable !== false) { e.preventDefault(); closeModal(); }
      return;
    }
    if (e.key === 'Enter' && !e.isComposing) {
      if (typeof state.modal.onKey === 'function' && state.modal.onKey(e)) { e.preventDefault(); }
    }
    return;
  }
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.key.toLowerCase() === 's') {
    if (state.view === 'game' && state.game && !state.game.loading && !state.game.error) {
      e.preventDefault();
      saveChanges();
    }
    return;
  }
  if (mod && e.key.toLowerCase() === 'f') {
    e.preventDefault();
    if (state.view === 'game' && state.game && !state.game.loading && !state.game.error) {
      if (state.gameTab !== 'achievements') {
        state.gameTab = 'achievements';
        updatePanelHead();
        refreshAchList({ resetScroll: true });
      }
      const input = state.root && state.root.querySelector('#sam-ach-search');
      if (input) { input.focus(); input.select(); }
    } else if (state.root) {
      const input = state.root.querySelector('#sam-lib-search');
      if (input) { input.focus(); input.select(); }
    }
    return;
  }
  if (e.key === 'Escape') {
    if (state.view === 'game' && state.game) {
      const g = state.game;
      const running = (state.jobs || []).find((j) => j.app_id === g.appid && j.status === 'running');
      if (running) { e.preventDefault(); stopJob(running.id); return; }
      if (state.achQuery) {
        state.achQuery = '';
        updatePanelHead();
        refreshAchList({ resetScroll: true });
        return;
      }
      e.preventDefault();
      backToLibrary();
    } else if (state.view === 'library' && state.library.query) {
      state.library.query = '';
      const input = state.root && state.root.querySelector('#sam-lib-search');
      if (input) input.value = '';
      updateLibraryClearBtn();
      renderLibraryContent({ preserveScroll: false });
    }
    return;
  }
  if (!isTyping && (e.key === 'Enter' || e.key === ' ')) {
    const row = e.target && e.target.closest && e.target.closest('.sam-ach[data-act="ach-toggle"]');
    if (row) { e.preventDefault(); toggleAchStaged(row.dataset.key); }
  }
}

/* ---------------------------------------------------------- page lifecycle */

function fitApp() {
  if (!state.root) return;
  const avail = window.innerHeight - (state.baseTop || 0) - 16;
  const height = Math.max(480, Math.min(avail, window.innerHeight - 12));
  state.root.style.height = Math.max(480, Math.floor(height)) + 'px';
}

function cleanupPage() {
  for (const fn of state.cleanupFns.splice(0)) {
    try { fn(); } catch (_) { /* ignore */ }
  }
  for (const timer of state.timers) clearInterval(timer);
  state.timers.clear();
  if (steamNamesPollTimer) { clearTimeout(steamNamesPollTimer); steamNamesPollTimer = null; }
  if (libraryProgressPollTimer) { clearTimeout(libraryProgressPollTimer); libraryProgressPollTimer = null; }
  flushIconCacheSave();
  flushCoverCacheSave();
  libraryProgressIds = [];
  state.library.namesResolving = false;
  if (progressSaveTimer) { clearTimeout(progressSaveTimer); progressSaveTimer = null; }
  if (state.observers.lib) { state.observers.lib.disconnect(); state.observers.lib = null; }
  if (state.observers.ach) { state.observers.ach.disconnect(); state.observers.ach = null; }
  state.modal = null;
  state.polling = false;
  state.root = null;
  state.container = null;
}

function showPageError(root, err) {
  const main = root && root.querySelector('#sam-main');
  const msg = (err && (err.stack || err.message)) || String(err);
  if (main) {
    main.innerHTML = `<div class="sam-empty"><div class="sam-empty__title">界面渲染出错</div><div class="sam-empty__text">${esc(msg)}</div><button class="sam-link" type="button" data-act="rescan">重新加载</button></div>`;
  }
}

function renderPage(container) {
  cleanupPage();
  state.container = container;
  container.innerHTML = `<div class="sam-app" id="sam-app">
      <div class="sam-titlebar" id="sam-titlebar"></div>
      <div class="sam-main" id="sam-main"></div>
      <div class="sam-status" id="sam-status">
        <span class="sam-status__left" id="sam-status-left"></span>
        <span class="sam-status__right" id="sam-status-right"></span>
      </div>
      <div class="sam-layer" id="sam-layer"></div>
      <div class="sam-toasts" id="sam-toasts"></div>
    </div>`;
  const root = container.querySelector('.sam-app');
  state.root = root;
  state.baseTop = Math.max(0, root.getBoundingClientRect().top);
  fitApp();
  root.addEventListener('click', onRootClick);
  root.addEventListener('input', onRootInput);
  root.addEventListener('change', onRootChange);
  if (state.view === 'game' && !state.game) state.view = 'library';
  try {
    renderTitlebar();
    renderMain();
    updateChipDom();
    updateStatus();
    updateLibraryClearBtn();
  } catch (err) {
    showPageError(root, err);
  }
  const onResize = () => fitApp();
  window.addEventListener('resize', onResize);
  state.cleanupFns.push(() => window.removeEventListener('resize', onResize));
  document.addEventListener('keydown', onDocumentKeydown);
  state.cleanupFns.push(() => document.removeEventListener('keydown', onDocumentKeydown));
  const timer = setInterval(() => {
    if (state.root !== root) return;
    pollJobs();
    if (state.modal && state.modal.isJobs) updateJobsModalDom();
  }, 500);
  state.timers.add(timer);
  state.cleanupFns.push(() => clearInterval(timer));
  if (!state.library.loaded && !state.library.loading) loadLibrary(false);
  else loadSavedProgress();
  pollJobs();
  if (state.view === 'game' && state.game && !state.game.loading) pollJobs();
  return () => cleanupPage();
}

/* ---------------------------------------------------------------- activate */

export default function activate(ctx) {
  state.ctx = ctx;
  state.backendReady = !!(ctx && ctx.backend);
  hostCallRunner = (method, ...args) => ctx.call(method, ...args);
  ctx.ui.injectStyle(CSS, 'sam-achievement-manager');
  ctx.registerPage({
    path: '/plugins/steamunlock-sam-main/home',
    title: 'SAM 成就管理器',
    icon: 'i-trophy',
    render(container) {
      return renderPage(container);
    },
  });
}
