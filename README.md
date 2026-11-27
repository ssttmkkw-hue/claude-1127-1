# 弹弓大作战（横屏网页游戏）

一个原创的弹弓物理小游戏：拖动弹弓上的小鸟，松手发射，打倒所有绿泡泡怪。
**只能横屏玩，竖屏时显示"请横屏游玩"提示，游戏暂停、无法操作。**

- 纯静态页面，无构建步骤；物理引擎 Matter.js 已放在 `vendor/`，离线可用
- 3 个关卡，3 种鸟：红鸟（普通）、黄鸟（飞行中点屏幕加速冲刺）、黑鸟（点屏幕爆炸，或撞击 1.5 秒后自爆）
- 木头 / 石头 / 玻璃三种材质，带受损裂纹和得分

## 运行

```bash
python3 -m http.server 8080
```

手机和电脑连同一个 Wi-Fi，用手机打开 `http://电脑IP:8080`。
（方案 C 的全屏/方向锁定在部分浏览器上要求 HTTPS；部署到 GitHub Pages / Vercel 等即可。）

## 横屏方案对比

在首页底部可切换，或直接用 URL 参数 `?mode=css|js|lock`（默认 `lock`）。

| 方案 | 原理 | 优点 | 缺点 |
|---|---|---|---|
| **A 纯CSS** `?mode=css` | `@media (orientation: portrait)` 显示提示层、隐藏游戏 | 零 JS，JS 未加载时也生效（本项目把它当兜底） | 游戏逻辑不知道方向，竖屏时物理仍在后台跑；拖拽中转屏不会取消 |
| **B JS检测+暂停** `?mode=js` | 监听 `resize` / `orientationchange` / `matchMedia`，按宽高比判断，竖屏时加 `.is-portrait` 并暂停物理、取消瞄准 | 所有浏览器都能用（含 iOS、微信），游戏状态可控 | 只能"提示"，不能替用户转屏 |
| **C 全屏+方向锁定** `?mode=lock` | 在B基础上，点"开始游戏"或竖屏提示里的"一键全屏横屏"时调用 `requestFullscreen()` + `screen.orientation.lock('landscape')` | Android Chrome / Edge / 三星浏览器上能直接把屏幕转成横屏并锁住 | **iOS Safari 不支持**，微信内置浏览器基本不支持，会自动退回到B |
| **G 重力感应+CSS旋转**（B/C 模式自动启用） | 监听 `devicemotion` 判断手机是否横着拿；若手机已横过来但窗口 0.8 秒后仍是竖的（被 App/系统锁住），就把 `#app` 用 CSS 旋转 ±90°，触摸坐标同步换算 | **微信内置浏览器可用**；系统开了"竖排方向锁定"的手机也能玩；竖着拿依旧被拦截 | 地址栏/状态栏不会跟着转；iOS 13+ 需点"开启重力感应"授权，无传感器时提供"手动横屏玩"按钮 |
| D PWA 清单 | `manifest.webmanifest` 中 `"orientation": "landscape"` | "添加到主屏幕"后打开即为横屏 | 只对安装后的 PWA 生效；iOS 忽略该字段 |
| E 国产浏览器 meta | `<meta name="screen-orientation">` (UC) / `x5-orientation` (QQ/旧X5) | 一行代码 | 多数新版本已不再支持 |
| F 强制旋转（未采用） | 竖屏时把整个游戏 `transform: rotate(90deg)`，让用户横着拿 | 竖屏也能玩 | 不符合"竖屏不能玩"的需求；触摸坐标要手动换算 |

D、E 已一并写入 `index.html` / `manifest.webmanifest`，与 A/B/C 叠加使用，没有副作用。

**推荐组合：A（兜底）+ B（暂停逻辑）+ C（能锁就锁）+ G（锁不了就转画面）+ D/E（顺手加）** —— 也就是默认的 `?mode=lock`。

### 微信里为什么横不过来？

微信 App 默认锁定竖屏（除非用户在"我 → 设置 → 通用"里开了横屏模式），内置浏览器的窗口永远是竖的，
`screen.orientation.lock` 会失败，手动转手机网页也收不到任何变化——这是 App 层面的限制，网页 API 无法突破。
因此在微信里走方案 G：靠重力感应判断手机姿态，用 CSS 旋转画面"伪横屏"。

顶部标题栏：网页无法直接隐藏，但微信安卓版（XWeb 内核）支持 `requestFullscreen()`，
所以点"开始游戏"时会请求全屏盖住标题栏；退出全屏后右上角会出现全屏按钮，可一键恢复。
全屏必须由用户点击触发，无法在页面打开时自动进入。iPhone 不支持元素全屏，标题栏会保留。
其他办法：引导用户点右上角「···」→「在浏览器打开」，或开启微信横屏模式。

## 目录

```
index.html            页面 + 竖屏提示层 + 国产浏览器 meta
css/style.css         样式，含方案 A 的媒体查询
js/orientation.js     LandscapeGuard：方案 B/C/G 的检测、暂停回调、全屏锁定、重力感应旋转
js/game.js            游戏逻辑（关卡、碰撞伤害、技能、渲染）
manifest.webmanifest  方案 D
vendor/matter.min.js  Matter.js 0.19.0（MIT）
```
