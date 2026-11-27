/**
 * LandscapeGuard —— 横屏守卫
 *
 * mode = 'css'  方案A：只用 CSS 媒体查询显示提示层（游戏逻辑不知道方向，不会暂停）
 * mode = 'js'   方案B：JS 监听 resize / orientationchange / matchMedia，
 *                     竖屏时加 .is-portrait 显示提示层，并通知游戏暂停、取消拖拽
 * mode = 'lock' 方案C：在 B 的基础上，用 Fullscreen API + screen.orientation.lock('landscape')
 *                     主动把屏幕锁成横屏（Android Chrome / Edge / 三星浏览器支持；iOS Safari 不支持，自动退回 B）
 */
(function () {
  const MODES = ['css', 'js', 'lock'];
  const listeners = [];
  let mode = 'lock';
  let blocked = false;

  const mq = window.matchMedia('(orientation: portrait)');

  function detectPortrait() {
    // 用宽高比判断比 orientation 更稳：桌面窄窗口也会被视为"竖屏"
    const w = window.innerWidth, h = window.innerHeight;
    return h > w;
  }

  function canLock() {
    const el = document.documentElement;
    return !!(screen.orientation && screen.orientation.lock &&
      (el.requestFullscreen || el.webkitRequestFullscreen));
  }

  function update() {
    if (mode === 'css') { blocked = false; return; }
    const p = detectPortrait();
    document.documentElement.classList.toggle('is-portrait', p);
    if (p !== blocked) {
      blocked = p;
      listeners.forEach(fn => fn(blocked));
    }
  }

  async function requestLandscape() {
    const el = document.documentElement;
    try {
      if (!document.fullscreenElement && !document.webkitFullscreenElement) {
        const rf = el.requestFullscreen || el.webkitRequestFullscreen;
        if (rf) await rf.call(el, { navigationUI: 'hide' });
      }
    } catch (e) { /* 用户拒绝或不支持 */ }
    try {
      await screen.orientation.lock('landscape');
      return true;
    } catch (e) {
      return false;
    }
  }

  function init() {
    const q = new URLSearchParams(location.search).get('mode');
    mode = MODES.includes(q) ? q : 'lock';
    document.documentElement.dataset.mode = mode;

    const tipMode = document.getElementById('tip-mode');
    tipMode.textContent = { css: '方案A：纯 CSS 媒体查询', js: '方案B：JS 检测 + 暂停', lock: '方案C：全屏 + 方向锁定' }[mode];

    const lockBtn = document.getElementById('btn-lock');
    if (mode === 'lock' && canLock()) {
      lockBtn.hidden = false;
      lockBtn.addEventListener('click', async () => {
        const ok = await requestLandscape();
        if (!ok) lockBtn.textContent = '当前浏览器不支持，请手动旋转';
      });
    }

    if (mode !== 'css') {
      window.addEventListener('resize', update);
      window.addEventListener('orientationchange', () => { update(); setTimeout(update, 300); });
      if (mq.addEventListener) mq.addEventListener('change', update); else mq.addListener(update);
      if (screen.orientation) screen.orientation.addEventListener('change', update);
    }
    update();
  }

  window.LandscapeGuard = {
    init,
    get mode() { return mode; },
    isBlocked: () => blocked,
    onChange: fn => listeners.push(fn),
    canLock,
    requestLandscape,
  };
})();
