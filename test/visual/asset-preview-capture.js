/* asset-preview-capture.js — 素材接入前后对比截图（零依赖 CDP）
 *
 * 用法：node test/visual/asset-preview-capture.js [输出目录]
 * 输出：
 *   <输出目录>/before_programmatic_overworld.png
 *   <输出目录>/before_programmatic_town.png
 *   <输出目录>/before_programmatic_bunker.png
 *   <输出目录>/after_imported_wild_tank.png
 *   <输出目录>/after_imported_town_tilemap.png
 *   <输出目录>/after_imported_cave_tilemap.png
 *   <输出目录>/after_imported_factory_tilemap.png
 *   <输出目录>/comparison_full.png          （整页对比，含说明与许可标注）
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const OUT = path.resolve(process.argv[2] || path.join(__dirname, 'screens', 'asset-integration'));
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png' };

function startServer() {
  return new Promise(function (resolve) {
    const server = http.createServer(function (req, res) {
      let p = decodeURIComponent(req.url.split('?')[0]);
      if (p === '/') p = '/test/asset-preview.html';
      const file = path.join(ROOT, p);
      if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
    });
    server.listen(0, '127.0.0.1', function () { resolve(server); });
  });
}
function findChrome() {
  const c = [process.env.CHROME_PATH, 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'].filter(Boolean);
  for (const p of c) if (fs.existsSync(p)) return p;
  throw new Error('未找到 Chrome / Edge');
}
const sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };

(async function () {
  const server = await startServer();
  const httpPort = server.address().port;
  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm1-assets-'));
  const debugPort = 9400 + Math.floor(Math.random() * 90);
  const url = 'http://127.0.0.1:' + httpPort + '/test/asset-preview.html';
  const chrome = spawn(findChrome(), ['--headless=new', '--disable-gpu', '--no-first-run', '--hide-scrollbars',
    '--window-size=1660,1600', '--force-device-scale-factor=1', '--remote-debugging-port=' + debugPort,
    '--user-data-dir=' + userDir, url], { stdio: 'ignore' });
  try {
    let targets = [];
    for (let i = 0; i < 80; i++) {
      try {
        const r = await fetch('http://127.0.0.1:' + debugPort + '/json/list');
        targets = await r.json();
        if (targets.some(function (t) { return t.type === 'page' && t.webSocketDebuggerUrl; })) break;
      } catch (e) {}
      await sleep(150);
    }
    const page = targets.find(function (t) { return t.type === 'page' && t.webSocketDebuggerUrl; });
    if (!page) throw new Error('未找到页面 target');
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise(function (res, rej) { ws.addEventListener('open', res); ws.addEventListener('error', rej); });
    let id = 0; const pending = new Map();
    ws.addEventListener('message', function (ev) {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    });
    function send(method, params) {
      const my = ++id;
      return new Promise(function (res) { pending.set(my, res); ws.send(JSON.stringify({ id: my, method: method, params: params || {} })); });
    }
    async function evaluate(expr) {
      const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails));
      return r.result && r.result.result ? r.result.result.value : undefined;
    }
    for (let i = 0; i < 80; i++) {
      const ready = await evaluate('!!window.__MOCK_READY__');
      if (ready) break;
      await sleep(150);
    }
    await sleep(300);

    fs.mkdirSync(OUT, { recursive: true });
    async function shotElement(selector, file) {
      const rect = await evaluate(`(function(){ var e = document.querySelector('${selector}'); var r = e.getBoundingClientRect(); return JSON.stringify({x:r.x, y:r.y, w:r.width, h:r.height}); })()`);
      const box = JSON.parse(rect);
      const shot = await send('Page.captureScreenshot', {
        format: 'png',
        clip: { x: box.x, y: box.y, width: Math.ceil(box.w), height: Math.ceil(box.h), scale: 1 },
        captureBeyondViewport: true
      });
      fs.writeFileSync(path.join(OUT, file), Buffer.from(shot.result.data, 'base64'));
      console.log('saved:', file);
    }

    await shotElement('img[src*="overworld.png"]', 'before_programmatic_overworld.png');
    await shotElement('img[src*="/town.png"]', 'before_programmatic_town.png');
    await shotElement('img[src*="bunker.png"]', 'before_programmatic_bunker.png');
    await shotElement('#mock-wild', 'after_imported_wild_tank.png');
    await shotElement('#mock-town', 'after_imported_town_tilemap.png');
    await shotElement('#mock-cave', 'after_imported_cave_tilemap.png');
    await shotElement('#mock-factory', 'after_imported_factory_tilemap.png');

    const full = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
    fs.writeFileSync(path.join(OUT, 'comparison_full.png'), Buffer.from(full.result.data, 'base64'));
    console.log('saved: comparison_full.png');
    ws.close();
  } finally {
    try { chrome.kill(); } catch (e) {}
    server.close();
    await sleep(200);
    try { fs.rmSync(userDir, { recursive: true, force: true }); } catch (e) {}
  }
})().catch(function (e) { console.error(e && e.stack || e); process.exit(1); });
