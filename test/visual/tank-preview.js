/* _tank_preview.js — 三种底盘战车精灵 6× 并排预览（零依赖 CDP，用于美术走查） */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
const OUT = process.argv[2] || path.join(__dirname, '_tank_preview.png');

function startServer() {
  return new Promise(function (resolve) {
    const server = http.createServer(function (req, res) {
      let p = decodeURIComponent(req.url.split('?')[0]);
      if (p === '/') p = '/index.html';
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
  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm1-prev-'));
  const debugPort = 9500 + Math.floor(Math.random() * 90);
  const url = 'http://127.0.0.1:' + httpPort + '/index.html';
  const chrome = spawn(findChrome(), ['--headless=new', '--disable-gpu', '--no-first-run', '--mute-audio',
    '--window-size=900,600', '--remote-debugging-port=' + debugPort, '--user-data-dir=' + userDir, url], { stdio: 'ignore' });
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
      const ready = await evaluate('!!(window.SPRITES && SPRITES.get("tank"))');
      if (ready) break;
      await sleep(100);
    }
    const dataUrl = await evaluate(`(function(){
      var c = document.createElement('canvas');
      c.width = 3 * 26 * 8 + 80; c.height = 18 * 8 + 40;
      var g = c.getContext('2d');
      g.imageSmoothingEnabled = false;
      g.fillStyle = '#5a4a38'; g.fillRect(0, 0, c.width, c.height);
      var names = ['tank_scout', 'tank_guard', 'tank_scrapper'];
      for (var i = 0; i < 3; i++) {
        var sp = SPRITES.get(names[i]);
        var x = 40 + i * (26 * 8 + 30), y = 20;
        var sh = document.createElement('canvas'); sh.width = sp.width; sh.height = sp.height;
        var sg = sh.getContext('2d');
        sg.drawImage(sp, 0, 0);
        g.fillStyle = 'rgba(12,9,5,.35)';
        g.beginPath(); g.ellipse(x + sp.width * 4, y + 18 * 8 - 6, sp.width * 4 - 6, 12, 0, 0, Math.PI * 2); g.fill();
        g.drawImage(sh, x, y, sp.width * 8, sp.height * 8);
      }
      return c.toDataURL('image/png');
    })()`);
    fs.writeFileSync(OUT, Buffer.from(dataUrl.split(',')[1], 'base64'));
    console.log('saved ->', OUT);
    ws.close();
  } finally {
    try { chrome.kill(); } catch (e) {}
    server.close();
    await sleep(200);
    try { fs.rmSync(userDir, { recursive: true, force: true }); } catch (e) {}
  }
})().catch(function (e) { console.error(e && e.stack || e); process.exit(1); });
