// 重新生成分享图：node tools/render-share.js（需要 playwright）
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const root = path.resolve(__dirname, '..');
  const b = await chromium.launch();
  for (const [w, h, name] of [[600, 600, 'share.png'], [1200, 630, 'og.png']]) {
    const p = await b.newPage({ viewport: { width: w, height: h } });
    await p.goto('file://' + path.join(__dirname, 'share-card.html') + `?w=${w}&h=${h}`);
    await p.waitForTimeout(300);
    await p.screenshot({ path: path.join(root, name) });
    console.log('wrote', name);
  }
  await b.close();
})();
