/**
 * LandscapeGuard —— 横屏守卫
 *
 * mode = 'css'  方案A：只用 CSS 媒体查询显示提示层（游戏逻辑不知道方向，不会暂停）
 * mode = 'js'   方案B：JS 监听 resize / orientationchange / matchMedia，
 *                     竖屏时加 .is-portrait 显示提示层，并通知游戏暂停、取消拖拽
 * mode = 'lock' 方案C：在 B 的基础上，用 Fullscreen API + screen.orientation.lock('landscape')
 *                     主动把屏幕锁成横屏（Android Chrome / Edge / 三星浏览器支持；iOS Safari、微信不支持）
 *
 * 方案G（js / lock 模式都启用）：重力感应 + CSS 旋转
 *   微信等 App 内置浏览器本身锁死竖屏，手机横过来窗口也不会变。此时用 devicemotion
 *   判断"手机实际是横着拿的"，若窗口仍是竖的超过 0.8 秒，就把 #app 旋转 90°，伪装成横屏。
 *   手机竖着拿时仍显示"请横屏"，不能玩。
 */
(function () {
  const MODES = ['css', 'js', 'lock'];
  const listeners = [];
  const UA = navigator.userAgent;
  const IS_WECHAT = /MicroMessenger/i.test(UA);
  const IS_IOS = /iPhone|iPad|iPod/i.test(UA) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const LOCK_DELAY = 800;   // 窗口未跟随转动多久后启用 CSS 旋转

  let mode = 'lock';
  let blocked = false;
  let forced = 0;           // 0 = 不旋转；90 / -90 = CSS 旋转角度
  let tilt = 0;             // 重力感应判断的手机姿态：0 竖拿/平放，90 右边朝上，-90 左边朝上
  let tiltSince = 0;
  let sensorOK = false;
  let manual = false;       // 无传感器时用户手动开启的旋转
  let appEl;

  function realPortrait() { return window.innerHeight > window.innerWidth; }

  function canLock() {
    const el = document.documentElement;
    return !IS_WECHAT && !!(screen.orientation && screen.orientation.lock &&
      (el.requestFullscreen || el.webkitRequestFullscreen));
  }

  // ---------- 重力感应 ----------
  function onMotion(e) {
    const a = e.accelerationIncludingGravity;
    if (!a || a.x == null) return;
    sensorOK = true;
    // 统一成"哪个轴朝上哪个轴为正"（Android 惯例；iOS 符号相反）
    const s = IS_IOS ? -1 : 1;
    const x = a.x * s, y = a.y * s;
    let t = tilt;
    if (Math.abs(x) > 6 && Math.abs(x) > Math.abs(y) + 2) t = x > 0 ? 90 : -90;
    else if (Math.abs(y) > 6 && Math.abs(y) > Math.abs(x) + 2) t = 0;
    // 平放（z 轴主导）时保持上一次状态
    if (t !== tilt) {
      tilt = t;
      tiltSince = performance.now();
      update();
      setTimeout(update, LOCK_DELAY + 50);
    }
  }

  function startSensor() {
    window.addEventListener('devicemotion', onMotion);
  }

  // iOS 13+ 需要用户手势里申请权限
  function needMotionPermission() {
    return typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function';
  }
  async function requestMotion() {
    if (!needMotionPermission()) return true;
    try { return (await DeviceMotionEvent.requestPermission()) === 'granted'; } catch (e) { return false; }
  }

  // ---------- 状态计算 ----------
  function update() {
    if (mode === 'css') { blocked = false; return; }
    let f = 0, b = false;
    if (realPortrait()) {
      const stuck = tilt !== 0 && performance.now() - tiltSince >= LOCK_DELAY;
      if (stuck) f = tilt;              // 手机横着但窗口没转 → CSS 旋转
      else if (manual) f = 90;
      else b = true;                    // 竖着拿 → 拦截
    }
    if (f !== forced) { forced = f; applyRotation(); }
    document.documentElement.classList.toggle('is-portrait', b);
    document.documentElement.classList.toggle('is-forced', !!f);
    if (b !== blocked || f !== update._lastF) {
      blocked = b;
      update._lastF = f;
      listeners.forEach(fn => fn(blocked, forced));
    }
  }

  function applyRotation() {
    const s = appEl.style;
    if (!forced) {
      s.cssText = '';
      return;
    }
    const iw = window.innerWidth, ih = window.innerHeight;
    s.right = 'auto'; s.bottom = 'auto';
    s.width = ih + 'px';
    s.height = iw + 'px';
    s.transformOrigin = '0 0';
    s.transform = forced === 90
      ? `translateX(${iw}px) rotate(90deg)`
      : `translateY(${ih}px) rotate(-90deg)`;
  }

  /** 游戏使用的"横屏视口"尺寸 */
  function viewport() {
    return forced ? { w: window.innerHeight, h: window.innerWidth } : { w: window.innerWidth, h: window.innerHeight };
  }
  /** 屏幕坐标 → #app 内坐标（考虑 CSS 旋转） */
  function toLocal(cx, cy) {
    if (forced === 90) return { x: cy, y: window.innerWidth - cx };
    if (forced === -90) return { x: window.innerHeight - cy, y: cx };
    return { x: cx, y: cy };
  }

  // ---------- 全屏（微信安卓 XWeb 支持，可盖住顶部标题栏；iPhone 不支持元素全屏） ----------
  function canFullscreen() {
    const el = document.documentElement;
    return !!(el.requestFullscreen || el.webkitRequestFullscreen) &&
      document.fullscreenEnabled !== false && document.webkitFullscreenEnabled !== false;
  }
  function isFullscreen() {
    return !!(document.fullscreenElement || document.webkitFullscreenElement);
  }
  /** 必须在用户点击等手势回调里调用 */
  async function enterFullscreen() {
    if (isFullscreen()) return true;
    const el = document.documentElement;
    try {
      const rf = el.requestFullscreen || el.webkitRequestFullscreen;
      if (rf) await rf.call(el, { navigationUI: 'hide' });
    } catch (e) { /* 用户拒绝或不支持 */ }
    return isFullscreen();
  }

  async function requestLandscape() {
    await enterFullscreen();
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
    appEl = document.getElementById('app');

    const tipMode = document.getElementById('tip-mode');
    tipMode.textContent = { css: '方案A：纯 CSS 媒体查询', js: '方案B+G：JS 检测 + 重力感应旋转', lock: '方案C+G：全屏锁定 + 重力感应旋转' }[mode];

    const tipText = document.getElementById('tip-text');
    if (IS_WECHAT && mode !== 'css') {
      tipText.innerHTML = '微信默认不支持横屏，直接把手机<b>横过来拿</b>即可开始<br>（或点右上角「···」→ 在浏览器打开）';
    }

    const lockBtn = document.getElementById('btn-lock');
    if (mode === 'lock' && canLock()) {
      lockBtn.hidden = false;
      lockBtn.addEventListener('click', async () => {
        const ok = await requestLandscape();
        if (!ok) lockBtn.textContent = '不支持锁定，请把手机横过来';
      });
    }

    if (mode !== 'css') {
      window.addEventListener('resize', () => { update(); if (forced) applyRotation(); });
      window.addEventListener('orientationchange', () => { update(); setTimeout(update, 300); });
      const mq = window.matchMedia('(orientation: portrait)');
      if (mq.addEventListener) mq.addEventListener('change', update); else mq.addListener(update);
      if (screen.orientation) screen.orientation.addEventListener('change', update);

      // 方案G：重力感应
      const motionBtn = document.getElementById('btn-motion');
      const manualBtn = document.getElementById('btn-manual');
      // 先直接监听（Android / 微信 XWeb 无需授权）；1.5 秒内没数据再给出授权或手动按钮
      startSensor();
      setTimeout(() => {
        if (sensorOK) return;
        if (needMotionPermission()) motionBtn.hidden = false;   // iOS 13+：需用户手势授权
        else manualBtn.hidden = false;
      }, 1500);
      motionBtn.addEventListener('click', async () => {
        const ok = await requestMotion();
        motionBtn.hidden = true;
        setTimeout(() => { if (!ok || !sensorOK) manualBtn.hidden = false; }, 1000);
      });
      manualBtn.addEventListener('click', () => { manual = true; update(); });
    }
    update();
  }

  window.LandscapeGuard = {
    init,
    get mode() { return mode; },
    get forced() { return forced; },
    isWeChat: IS_WECHAT,
    isBlocked: () => blocked,
    onChange: fn => listeners.push(fn),
    canLock,
    requestLandscape,
    canFullscreen,
    isFullscreen,
    enterFullscreen,
    viewport,
    toLocal,
  };
})();
