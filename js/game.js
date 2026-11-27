/* 弹弓大作战 —— 基于 Matter.js 的物理弹射小游戏 */
(function () {
  const { Engine, Composite, Bodies, Body, Events, Vector } = Matter;

  // ---------- 常量 ----------
  const W = 1280, H = 720;          // 逻辑分辨率（横屏 16:9）
  const GROUND_Y = 640;              // 地面顶部
  const SLING = { x: 230, y: 500 };  // 弹弓发射点
  const MAX_DRAG = 120;
  const LAUNCH_K = 0.16;
  const STEP = 1000 / 60;
  const GRAVITY_STEP = 0.001 * STEP * STEP; // Matter 每步重力加速度
  const BIRD_AIR = 0.002;

  const MAT = {
    wood:  { density: 0.0012, hp: 70,  fill: '#c8873e', line: '#7a4a1c', friction: 0.7, score: 300 },
    stone: { density: 0.004,  hp: 180, fill: '#a3abb5', line: '#5a626b', friction: 0.9, score: 500 },
    glass: { density: 0.0008, hp: 25,  fill: 'rgba(175,228,255,0.8)', line: '#4a9bd0', friction: 0.3, score: 200 },
  };
  const BIRDS = {
    red:    { r: 22, fill: '#e53935', density: 0.004 },
    yellow: { r: 20, fill: '#fdd835', density: 0.004, ability: 'dash' },
    black:  { r: 24, fill: '#37474f', density: 0.005, ability: 'bomb' },
  };

  // ---------- 关卡 ----------
  // block(材质, 中心x, 底部y, 宽, 高)   mon(中心x, 底部y, 半径)
  const G = GROUND_Y;
  const LEVELS = [
    {
      birds: ['red', 'red', 'red'],
      build({ block, mon }) {
        block('wood', 900, G, 20, 110); block('wood', 1020, G, 20, 110);
        block('wood', 960, G - 110, 160, 20);
        mon(960, G, 22);
        mon(960, G - 130, 22);
        block('glass', 1130, G, 22, 70); block('glass', 1190, G, 22, 70);
        block('glass', 1160, G - 70, 90, 16);
        mon(1160, G, 18);
      },
    },
    {
      birds: ['red', 'yellow', 'red', 'black'],
      build({ block, mon }) {
        block('stone', 850, G, 24, 90); block('stone', 970, G, 24, 90);
        block('stone', 910, G - 90, 160, 20);
        mon(910, G, 22);
        block('wood', 865, G - 110, 20, 90); block('wood', 955, G - 110, 20, 90);
        block('wood', 910, G - 200, 130, 20);
        mon(910, G - 110, 20);
        mon(910, G - 220, 20);
        block('wood', 1080, G, 20, 140); block('wood', 1180, G, 20, 140);
        block('glass', 1130, G - 140, 140, 20);
        mon(1130, G, 24);
        mon(1130, G - 160, 22);
      },
    },
    {
      birds: ['yellow', 'red', 'black', 'yellow', 'black'],
      build({ block, mon }) {
        block('glass', 820, G, 24, 120);
        block('stone', 900, G, 24, 120); block('stone', 1060, G, 24, 120);
        block('stone', 980, G - 120, 200, 22);
        mon(940, G, 22); mon(1020, G, 22);
        block('wood', 920, G - 142, 20, 100); block('wood', 1040, G - 142, 20, 100);
        block('wood', 980, G - 242, 150, 20);
        mon(980, G - 142, 24);
        block('glass', 945, G - 262, 18, 60); block('glass', 1015, G - 262, 18, 60);
        block('glass', 980, G - 322, 100, 16);
        mon(980, G - 262, 18);
        block('wood', 1160, G, 20, 80); block('wood', 1220, G, 20, 80);
        block('wood', 1190, G - 80, 90, 18);
        mon(1190, G - 98, 18);
      },
    },
  ];

  // ---------- DOM ----------
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const $ = id => document.getElementById(id);
  const hudLevel = $('hud-level'), hudScore = $('hud-score');
  const panel = $('panel'), panelTitle = $('panel-title'), panelSub = $('panel-sub');
  const panelStars = $('panel-stars'), panelBtns = $('panel-btns');
  const toastEl = $('toast');

  // ---------- 状态 ----------
  let engine, world;
  let levelIndex = 0;
  let score = 0;
  let queue = [];          // 剩余鸟
  let bird = null;         // 当前鸟 { body, type, state, ... }
  let gameTime = 0;
  let settleUntil = 0;
  let timers = [];
  let particles = [], popups = [];
  let state = 'menu';      // menu | play | over
  let pendingRemove = new Set();
  let view = { scale: 1, offX: 0, offY: 0, dpr: 1, cw: 0, ch: 0 };
  let pointerAim = null;

  function after(ms, fn) { timers.push({ at: gameTime + ms, fn }); }

  function toast(msg, ms = 1800) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => toastEl.classList.remove('show'), ms);
  }

  // ---------- 关卡构建 ----------
  function loadLevel(i) {
    levelIndex = i;
    score = 0;
    timers = []; particles = []; popups = [];
    pendingRemove.clear();
    bird = null; pointerAim = null; endScheduled = false;

    engine = Engine.create({ enableSleeping: true, positionIterations: 10, velocityIterations: 8 });
    world = engine.world;
    Events.on(engine, 'collisionStart', onCollision);

    const ground = Bodies.rectangle(W / 2, GROUND_Y + 200, W * 4, 400, {
      isStatic: true, friction: 1, label: 'ground',
    });
    Composite.add(world, ground);

    const def = LEVELS[i];
    def.build({
      block(mat, x, bottom, w, h) {
        const m = MAT[mat];
        const b = Bodies.rectangle(x, bottom - h / 2, w, h, {
          density: m.density, friction: m.friction, frictionStatic: 1, restitution: 0.05, label: 'block',
        });
        b.game = { kind: 'block', mat, hp: m.hp, maxHp: m.hp, w, h };
        Composite.add(world, b);
      },
      mon(x, bottom, r) {
        const b = Bodies.circle(x, bottom - r, r, {
          density: 0.0015, friction: 0.6, restitution: 0.15, label: 'mon',
        });
        b.game = { kind: 'mon', hp: 25, maxHp: 25, r, blink: Math.random() * 3000 };
        Composite.add(world, b);
      },
    });

    queue = def.birds.slice();
    gameTime = 0;
    settleUntil = 1200;
    state = 'play';
    hidePanel();
    updateHud();
    after(500, loadNextBird);
  }

  function loadNextBird() {
    if (state !== 'play' || !queue.length) return;
    const type = queue.shift();
    const cfg = BIRDS[type];
    const body = Bodies.circle(SLING.x, SLING.y, cfg.r, {
      density: cfg.density, friction: 0.5, restitution: 0.35, frictionAir: BIRD_AIR, label: 'bird',
    });
    Body.setStatic(body, true);
    body.game = { kind: 'bird', type };
    Composite.add(world, body);
    bird = { body, type, cfg, state: 'ready', launchedAt: 0, slowFor: 0, used: false, hitAt: 0 };
  }

  function monsters() {
    return Composite.allBodies(world).filter(b => b.game && b.game.kind === 'mon' && !pendingRemove.has(b));
  }

  // ---------- 碰撞伤害 ----------
  function onCollision(e) {
    if (gameTime < settleUntil) return;
    for (const pair of e.pairs) {
      const a = pair.bodyA, b = pair.bodyB;
      const rel = Vector.magnitude(Vector.sub(a.velocity, b.velocity));
      if (bird && (a === bird.body || b === bird.body) && !bird.hitAt) bird.hitAt = gameTime;
      if (rel < 1.8) continue;
      const base = rel - 1.8;
      damage(a, base * 9 * massFactor(b, a));
      damage(b, base * 9 * massFactor(a, b));
    }
  }
  function massFactor(other, self) {
    if (other.isStatic) return 1;
    return Math.max(0.4, Math.min(2.5, other.mass / self.mass));
  }

  function damage(body, amount) {
    const g = body.game;
    if (!g || (g.kind !== 'block' && g.kind !== 'mon') || pendingRemove.has(body)) return;
    g.hp -= amount;
    if (g.hp <= 0) destroy(body);
  }

  function destroy(body) {
    if (pendingRemove.has(body)) return;
    pendingRemove.add(body);
    const g = body.game;
    const p = body.position;
    if (g.kind === 'mon') {
      addScore(5000, p.x, p.y);
      burst(p.x, p.y, '#7cc242', 22, 5);
    } else {
      addScore(MAT[g.mat].score, p.x, p.y);
      burst(p.x, p.y, MAT[g.mat].fill, 14, 4);
    }
  }

  function addScore(v, x, y) {
    score += v;
    popups.push({ x, y, text: String(v), life: 1000 });
    updateHud();
  }

  function burst(x, y, color, n, speed) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = Math.random() * speed + 1;
      particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 2, life: 600 + Math.random() * 500, color, size: 3 + Math.random() * 5 });
    }
  }

  // ---------- 技能 ----------
  function useAbility() {
    if (!bird || bird.state !== 'flying' || bird.used || !bird.cfg.ability) return;
    bird.used = true;
    const b = bird.body;
    if (bird.cfg.ability === 'dash') {
      const v = b.velocity, s = Math.max(Vector.magnitude(v), 1);
      Body.setVelocity(b, Vector.mult(Vector.normalise(v), Math.max(s * 2, 24)));
      burst(b.position.x, b.position.y, '#fff59d', 10, 3);
    } else if (bird.cfg.ability === 'bomb') {
      explode(b.position.x, b.position.y, 190);
      Composite.remove(world, b);
      finishBird(true);
    }
  }

  function explode(x, y, R) {
    burst(x, y, '#ff7043', 30, 9);
    burst(x, y, '#ffd54f', 20, 6);
    for (const body of Composite.allBodies(world)) {
      if (body.isStatic || !body.game || body.game.kind === 'bird') continue;
      const d = Vector.sub(body.position, { x, y });
      const dist = Vector.magnitude(d);
      if (dist > R) continue;
      const k = 1 - dist / R;
      Matter.Sleeping.set(body, false);
      const push = Vector.mult(Vector.normalise(dist ? d : { x: 0, y: -1 }), k * 16 * Math.min(1.5, Math.max(0.3, 3 / body.mass)));
      Body.setVelocity(body, Vector.add(body.velocity, push));
      damage(body, k * 160);
    }
  }

  // ---------- 鸟飞行管理 ----------
  function launch(d) {
    const b = bird.body;
    Body.setStatic(b, false);
    Matter.Sleeping.set(b, false);
    Body.setVelocity(b, Vector.mult(d, -LAUNCH_K));
    bird.state = 'flying';
    bird.launchedAt = gameTime;
  }

  function finishBird(removed) {
    if (!bird || bird.state === 'done') return;
    const body = bird.body;
    bird.state = 'done';
    if (!removed) {
      burst(body.position.x, body.position.y, '#ffffff', 10, 3);
      Composite.remove(world, body);
    }
    bird = null;
    after(700, () => {
      if (state !== 'play') return;
      if (monsters().length === 0) return; // 胜利由 checkEnd 处理
      if (queue.length) loadNextBird();
      else after(1800, checkEnd);
    });
  }

  function updateBird() {
    if (!bird || bird.state !== 'flying') return;
    const b = bird.body, p = b.position;
    const out = p.x > W + 150 || p.x < -150 || p.y > H + 150;
    if (Vector.magnitude(b.velocity) < 0.25) bird.slowFor += STEP; else bird.slowFor = 0;
    if (bird.cfg.ability === 'bomb' && !bird.used && bird.hitAt && gameTime - bird.hitAt > 1500) {
      useAbility();
      return;
    }
    if (out || bird.slowFor > 800 || gameTime - bird.launchedAt > 8000) finishBird(false);
  }

  // ---------- 胜负判定 ----------
  let endScheduled = false;
  function checkEnd() {
    if (state !== 'play') return;
    if (monsters().length === 0) return win();
    if (!queue.length && !bird) lose();
  }
  function win() {
    state = 'over';
    const left = queue.length + (bird && bird.state === 'ready' ? 1 : 0);
    score += left * 10000;
    updateHud();
    const stars = left >= 2 ? 3 : left === 1 ? 2 : 1;
    const last = levelIndex === LEVELS.length - 1;
    showPanel(last ? '全部通关！' : '过关！', `得分 ${score}` + (left ? `（剩余小鸟奖励 ${left * 10000}）` : ''), stars, [
      { text: '重玩', cls: 'gray', fn: () => loadLevel(levelIndex) },
      last ? { text: '从头再来', cls: 'primary', fn: () => loadLevel(0) }
           : { text: '下一关', cls: 'primary', fn: () => loadLevel(levelIndex + 1) },
    ]);
  }
  function lose() {
    state = 'over';
    showPanel('失败了…', `还剩 ${monsters().length} 只绿泡泡怪`, 0, [
      { text: '再试一次', cls: 'primary', fn: () => loadLevel(levelIndex) },
    ]);
  }

  // ---------- 面板 ----------
  function showPanel(title, sub, stars, buttons) {
    panelTitle.textContent = title;
    panelSub.textContent = sub;
    panelStars.innerHTML = stars ? [1, 2, 3].map(i => `<span class="${i <= stars ? 'on' : 'off'}">★</span>`).join('') : '';
    panelBtns.innerHTML = '';
    for (const b of buttons) {
      const el = document.createElement('button');
      el.className = 'btn ' + (b.cls || '');
      el.textContent = b.text;
      el.addEventListener('click', b.fn);
      panelBtns.appendChild(el);
    }
    $('mode-switch').style.display = state === 'menu' ? '' : 'none';
    panel.classList.add('show');
  }
  function hidePanel() { panel.classList.remove('show'); }

  function updateHud() {
    hudLevel.textContent = `第 ${levelIndex + 1} 关`;
    hudScore.textContent = score;
  }

  // ---------- 输入 ----------
  function toWorld(e) {
    // #app 铺满视口；被 CSS 旋转时需把屏幕坐标换算回 #app 内坐标
    const l = LandscapeGuard.toLocal(e.clientX, e.clientY);
    return { x: (l.x - view.offX) / view.scale, y: (l.y - view.offY) / view.scale };
  }
  function inputAllowed() {
    return state === 'play' && !LandscapeGuard.isBlocked();
  }

  canvas.addEventListener('pointerdown', e => {
    if (!inputAllowed()) return;
    const p = toWorld(e);
    if (bird && bird.state === 'ready' && Vector.magnitude(Vector.sub(p, SLING)) < 80) {
      bird.state = 'aim';
      pointerAim = e.pointerId;
      canvas.setPointerCapture(e.pointerId);
      moveAim(p);
    } else if (bird && bird.state === 'flying') {
      useAbility();
    }
  });
  canvas.addEventListener('pointermove', e => {
    if (pointerAim !== e.pointerId || !bird || bird.state !== 'aim') return;
    moveAim(toWorld(e));
  });
  const endAim = e => {
    if (pointerAim !== e.pointerId) return;
    pointerAim = null;
    if (!bird || bird.state !== 'aim') return;
    const d = Vector.sub(bird.body.position, SLING);
    if (Vector.magnitude(d) < 20) cancelAim();
    else launch(d);
  };
  canvas.addEventListener('pointerup', endAim);
  canvas.addEventListener('pointercancel', e => { if (pointerAim === e.pointerId) { pointerAim = null; cancelAim(); } });

  function moveAim(p) {
    let d = Vector.sub(p, SLING);
    const len = Vector.magnitude(d);
    if (len > MAX_DRAG) d = Vector.mult(d, MAX_DRAG / len);
    Body.setPosition(bird.body, Vector.add(SLING, d));
  }
  function cancelAim() {
    if (bird && bird.state === 'aim') {
      bird.state = 'ready';
      Body.setPosition(bird.body, SLING);
    }
  }

  $('btn-restart').addEventListener('click', () => { if (state !== 'menu') loadLevel(levelIndex); });
  $('btn-menu').addEventListener('click', () => {
    if (state === 'menu') return;
    const prev = state;
    state = 'paused';
    showPanel('暂停', `第 ${levelIndex + 1} 关`, 0, [
      { text: '重玩', cls: 'gray', fn: () => loadLevel(levelIndex) },
      { text: '继续', cls: 'primary', fn: () => { state = prev; hidePanel(); } },
      ...LEVELS.map((_, i) => ({ text: `第${i + 1}关`, cls: '', fn: () => loadLevel(i) })),
    ]);
  });

  $('btn-start').addEventListener('click', async () => {
    // 方案C：点击"开始"这一用户手势里请求全屏 + 锁定横屏
    if (LandscapeGuard.mode === 'lock' && LandscapeGuard.canLock()) {
      const ok = await LandscapeGuard.requestLandscape();
      toast(ok ? '已全屏并锁定横屏' : '浏览器不支持方向锁定，请手动横屏');
    } else if (LandscapeGuard.mode !== 'css' && LandscapeGuard.canFullscreen()) {
      // 微信等无法锁方向的环境：只进全屏（盖住标题栏），方向交给重力感应 + CSS 旋转
      await LandscapeGuard.enterFullscreen();
    }
    loadLevel(0);
  });

  // 全屏按钮：退出全屏（如安卓返回手势）后可一键回到全屏
  const fsBtn = $('btn-fs');
  function syncFsBtn() {
    fsBtn.hidden = LandscapeGuard.mode === 'css' || !LandscapeGuard.canFullscreen() || LandscapeGuard.isFullscreen();
  }
  fsBtn.addEventListener('click', async () => {
    if (LandscapeGuard.mode === 'lock' && LandscapeGuard.canLock()) await LandscapeGuard.requestLandscape();
    else await LandscapeGuard.enterFullscreen();
    syncFsBtn();
  });
  document.addEventListener('fullscreenchange', () => { syncFsBtn(); requestAnimationFrame(resize); });
  document.addEventListener('webkitfullscreenchange', () => { syncFsBtn(); requestAnimationFrame(resize); });

  // 竖屏：取消瞄准（游戏循环里也会暂停）
  LandscapeGuard.onChange(blocked => {
    if (blocked) cancelAim();
    resize();
  });

  // ---------- 渲染 ----------
  function resize() {
    const { w: cw, h: ch } = LandscapeGuard.viewport();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(cw * dpr);
    canvas.height = Math.round(ch * dpr);
    const scale = Math.min(cw / W, ch / H);
    view = { scale, dpr, cw, ch, offX: (cw - W * scale) / 2, offY: (ch - H * scale) / 2 };
  }
  window.addEventListener('resize', () => requestAnimationFrame(resize));
  resize();

  function render() {
    const { dpr, scale, offX, offY, cw, ch } = view;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // 天空（铺满整个屏幕，避免黑边）
    const sky = ctx.createLinearGradient(0, 0, 0, ch);
    sky.addColorStop(0, '#5fb6ec');
    sky.addColorStop(1, '#cdeefe');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, cw, ch);

    ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * offX, dpr * offY);
    const left = -offX / scale, right = (cw - offX) / scale, bottom = (ch - offY) / scale;

    drawScenery(left, right, bottom);
    if (!world) return;

    drawSlingBack();
    for (const b of Composite.allBodies(world)) {
      if (!b.game) continue;
      if (b.game.kind === 'block') drawBlock(b);
      else if (b.game.kind === 'mon') drawMonster(b);
      else if (b.game.kind === 'bird') drawBird(b.position.x, b.position.y, b.game.type, b.angle);
    }
    drawSlingFront();
    drawQueue();
    drawTrajectory();
    drawParticles();
  }

  function drawScenery(left, right, bottom) {
    // 远山
    ctx.fillStyle = '#9fd8b0';
    for (let x = Math.floor(left / 260) * 260; x < right + 260; x += 260) {
      ctx.beginPath();
      ctx.ellipse(x, GROUND_Y + 20, 200, 130 + ((x / 260) % 2 ? 30 : 0), 0, Math.PI, 0);
      ctx.fill();
    }
    // 云
    ctx.fillStyle = 'rgba(255,255,255,.9)';
    const t = performance.now() / 1000;
    [[200, 120, 1], [620, 80, 1.3], [1050, 150, 0.9]].forEach(([x, y, s]) => {
      const cx = ((x + t * 8 * s) % (W + 300)) - 150;
      ctx.beginPath();
      ctx.arc(cx, y, 28 * s, 0, 7); ctx.arc(cx + 30 * s, y - 12 * s, 34 * s, 0, 7); ctx.arc(cx + 65 * s, y, 26 * s, 0, 7);
      ctx.fill();
    });
    // 地面
    ctx.fillStyle = '#6bbf59';
    ctx.fillRect(left, GROUND_Y, right - left, 18);
    ctx.fillStyle = '#8b5e34';
    ctx.fillRect(left, GROUND_Y + 18, right - left, bottom - GROUND_Y);
    ctx.fillStyle = '#7a5029';
    for (let x = Math.floor(left / 60) * 60; x < right; x += 60) {
      ctx.fillRect(x, GROUND_Y + 40 + (x / 60 % 3) * 14, 22, 6);
    }
  }

  const FORK_L = { x: SLING.x - 16, y: SLING.y - 6 }, FORK_R = { x: SLING.x + 18, y: SLING.y - 8 };
  function drawSlingBack() {
    ctx.strokeStyle = '#6d3f15';
    ctx.lineCap = 'round';
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.moveTo(SLING.x, GROUND_Y + 4);
    ctx.lineTo(SLING.x, SLING.y + 50);
    ctx.lineTo(FORK_R.x, FORK_R.y);
    ctx.stroke();
    if (bird && (bird.state === 'ready' || bird.state === 'aim')) band(FORK_R, bird.body.position);
  }
  function drawSlingFront() {
    ctx.strokeStyle = '#7d4a1c';
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.moveTo(SLING.x, SLING.y + 50);
    ctx.lineTo(FORK_L.x, FORK_L.y);
    ctx.stroke();
    if (bird && (bird.state === 'ready' || bird.state === 'aim')) band(FORK_L, bird.body.position);
  }
  function band(from, to) {
    ctx.strokeStyle = '#3b1f0a';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
  }

  function drawQueue() {
    queue.forEach((type, i) => drawBird(SLING.x - 50 - i * 46, GROUND_Y - BIRDS[type].r * 0.8, type, 0, 0.8));
  }

  function drawTrajectory() {
    if (!bird || bird.state !== 'aim') return;
    const d = Vector.sub(bird.body.position, SLING);
    if (Vector.magnitude(d) < 20) return;
    let { x, y } = bird.body.position;
    let vx = -d.x * LAUNCH_K, vy = -d.y * LAUNCH_K;
    ctx.fillStyle = 'rgba(255,255,255,.85)';
    for (let i = 1; i <= 90; i++) {
      vx *= 1 - BIRD_AIR;
      vy = vy * (1 - BIRD_AIR) + GRAVITY_STEP;
      x += vx; y += vy;
      if (y > GROUND_Y || x > W + 50) break;
      if (i % 4 === 0) {
        ctx.beginPath();
        ctx.arc(x, y, Math.max(1.5, 5 - i / 25), 0, 7);
        ctx.fill();
      }
    }
  }

  function drawBlock(b) {
    const g = b.game, m = MAT[g.mat];
    ctx.save();
    ctx.translate(b.position.x, b.position.y);
    ctx.rotate(b.angle);
    ctx.fillStyle = m.fill;
    ctx.fillRect(-g.w / 2, -g.h / 2, g.w, g.h);
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = m.line;
    ctx.strokeRect(-g.w / 2, -g.h / 2, g.w, g.h);
    ctx.lineWidth = 1.5;
    if (g.mat === 'wood') {
      ctx.globalAlpha = 0.35;
      const vertical = g.h > g.w;
      for (let i = 1; i < 3; i++) {
        ctx.beginPath();
        if (vertical) { const x = -g.w / 2 + (g.w * i) / 3; ctx.moveTo(x, -g.h / 2 + 4); ctx.lineTo(x, g.h / 2 - 4); }
        else { const y = -g.h / 2 + (g.h * i) / 3; ctx.moveTo(-g.w / 2 + 4, y); ctx.lineTo(g.w / 2 - 4, y); }
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    } else if (g.mat === 'glass') {
      ctx.strokeStyle = 'rgba(255,255,255,.9)';
      ctx.beginPath();
      ctx.moveTo(-g.w / 2 + 4, g.h / 2 - 4); ctx.lineTo(Math.min(g.w, g.h) / 2 - g.w / 2, -g.h / 2 + 4);
      ctx.stroke();
    } else {
      ctx.fillStyle = 'rgba(0,0,0,.12)';
      ctx.fillRect(-g.w / 2 + 3, g.h / 2 - 6, g.w - 6, 3);
    }
    // 裂纹
    const ratio = g.hp / g.maxHp;
    if (ratio < 0.7) {
      ctx.strokeStyle = 'rgba(0,0,0,.55)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(-g.w / 4, -g.h / 2); ctx.lineTo(0, -g.h / 6); ctx.lineTo(-g.w / 6, g.h / 6);
      if (ratio < 0.4) { ctx.moveTo(g.w / 3, g.h / 2); ctx.lineTo(g.w / 10, g.h / 8); ctx.lineTo(g.w / 4, -g.h / 4); }
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawMonster(b) {
    const g = b.game, r = g.r;
    ctx.save();
    ctx.translate(b.position.x, b.position.y);
    ctx.rotate(b.angle);
    // 触角
    ctx.strokeStyle = '#4e8f2a'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(-r * 0.3, -r * 0.8); ctx.lineTo(-r * 0.5, -r * 1.35); ctx.moveTo(r * 0.3, -r * 0.8); ctx.lineTo(r * 0.5, -r * 1.35); ctx.stroke();
    ctx.fillStyle = '#c6f36a';
    ctx.beginPath(); ctx.arc(-r * 0.5, -r * 1.35, r * 0.15, 0, 7); ctx.arc(r * 0.5, -r * 1.35, r * 0.15, 0, 7); ctx.fill();
    // 身体
    ctx.fillStyle = '#7cc242';
    ctx.strokeStyle = '#3f7a1e'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(0, 0, r, 0, 7); ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.25)';
    ctx.beginPath(); ctx.ellipse(-r * 0.35, -r * 0.45, r * 0.3, r * 0.18, -0.5, 0, 7); ctx.fill();
    // 单只大眼睛
    const blink = ((performance.now() + g.blink) % 3200) < 140;
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.ellipse(0, -r * 0.1, r * 0.42, blink ? r * 0.05 : r * 0.38, 0, 0, 7); ctx.fill();
    if (!blink) {
      ctx.fillStyle = '#222';
      ctx.beginPath(); ctx.arc(-r * 0.08, -r * 0.08, r * 0.17, 0, 7); ctx.fill();
    }
    // 嘴
    ctx.strokeStyle = '#2f5e14'; ctx.lineWidth = 2;
    ctx.beginPath();
    if (g.hp < g.maxHp) ctx.arc(0, r * 0.65, r * 0.25, Math.PI * 1.15, Math.PI * 1.85);
    else ctx.arc(0, r * 0.4, r * 0.25, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();
    ctx.restore();
  }

  function drawBird(x, y, type, angle, s = 1) {
    const c = BIRDS[type], r = c.r * s;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    if (type === 'black') {
      ctx.strokeStyle = '#555'; ctx.lineWidth = 3 * s;
      ctx.beginPath(); ctx.moveTo(0, -r); ctx.quadraticCurveTo(r * 0.3, -r * 1.4, r * 0.1, -r * 1.55); ctx.stroke();
      ctx.fillStyle = '#ffb300'; ctx.beginPath(); ctx.arc(r * 0.1, -r * 1.55, 3.5 * s, 0, 7); ctx.fill();
    }
    ctx.fillStyle = c.fill;
    ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 0, r, 0, 7); ctx.fill(); ctx.stroke();
    // 肚皮
    ctx.fillStyle = type === 'black' ? '#78909c' : '#fff3e0';
    ctx.beginPath(); ctx.ellipse(-r * 0.05, r * 0.45, r * 0.55, r * 0.38, 0, 0, 7); ctx.fill();
    // 眼睛
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(r * 0.1, -r * 0.2, r * 0.27, 0, 7); ctx.arc(r * 0.55, -r * 0.18, r * 0.24, 0, 7); ctx.fill();
    ctx.fillStyle = '#222';
    ctx.beginPath(); ctx.arc(r * 0.2, -r * 0.18, r * 0.11, 0, 7); ctx.arc(r * 0.62, -r * 0.16, r * 0.1, 0, 7); ctx.fill();
    // 喙
    ctx.fillStyle = '#ff9800';
    ctx.beginPath(); ctx.moveTo(r * 0.6, r * 0.05); ctx.lineTo(r * 1.2, r * 0.18); ctx.lineTo(r * 0.6, r * 0.35); ctx.closePath(); ctx.fill();
    // 头顶的毛
    if (type !== 'black') {
      ctx.fillStyle = c.fill;
      ctx.beginPath(); ctx.ellipse(-r * 0.2, -r * 1.0, r * 0.12, r * 0.3, -0.4, 0, 7); ctx.ellipse(r * 0.05, -r * 1.05, r * 0.1, r * 0.26, 0.2, 0, 7); ctx.fill();
    }
    ctx.restore();
  }

  function drawParticles() {
    for (const p of particles) {
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life / 400));
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    ctx.globalAlpha = 1;
    ctx.textAlign = 'center';
    ctx.font = 'bold 26px sans-serif';
    for (const p of popups) {
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life / 400));
      ctx.fillStyle = '#fff';
      ctx.strokeStyle = 'rgba(0,0,0,.5)'; ctx.lineWidth = 4;
      ctx.strokeText(p.text, p.x, p.y);
      ctx.fillText(p.text, p.x, p.y);
    }
    ctx.globalAlpha = 1;
  }

  // ---------- 主循环 ----------
  function step() {
    gameTime += STEP;
    Engine.update(engine, STEP);

    for (const b of pendingRemove) Composite.remove(world, b);
    pendingRemove.clear();

    // 掉出世界的物体
    for (const b of Composite.allBodies(world)) {
      if (!b.game || b.game.kind === 'bird') continue;
      if (b.position.y > H + 200 || b.position.x < -300 || b.position.x > W + 300) {
        if (b.game.kind === 'mon') destroy(b); else Composite.remove(world, b);
      }
    }

    updateBird();

    if (state === 'play' && !endScheduled && monsters().length === 0) {
      endScheduled = true;
      after(1200, () => { endScheduled = false; checkEnd(); });
    }

    const due = timers.filter(t => t.at <= gameTime);
    timers = timers.filter(t => t.at > gameTime);
    due.forEach(t => t.fn());

    for (const p of particles) { p.x += p.vx; p.y += p.vy; p.vy += 0.25; p.life -= STEP; }
    particles = particles.filter(p => p.life > 0);
    for (const p of popups) { p.y -= 0.8; p.life -= STEP; }
    popups = popups.filter(p => p.life > 0);
  }

  let last = performance.now(), acc = 0;
  function frame(now) {
    const dt = Math.min(now - last, 100);
    last = now;
    // 竖屏 / 菜单 / 暂停 / 页面隐藏时不推进物理
    const running = world && (state === 'play' || state === 'over') && !LandscapeGuard.isBlocked() && !document.hidden;
    if (running) {
      acc += dt;
      let n = 0;
      while (acc >= STEP && n < 5) { step(); acc -= STEP; n++; }
      if (n === 5) acc = 0;
    } else {
      acc = 0;
    }
    render();
    requestAnimationFrame(frame);
  }

  // ---------- 启动 ----------
  LandscapeGuard.init();
  syncFsBtn();
  document.querySelectorAll('#mode-switch a').forEach(a => a.classList.toggle('active', a.dataset.mode === LandscapeGuard.mode));
  requestAnimationFrame(frame);

  // 调试用
  window.__game = { loadLevel, get state() { return state; }, get score() { return score; }, monsters: () => monsters().length };
})();
