/* run-smoke.js — 用本机 Chrome/Edge 无头运行 test/smoke.html 并输出结果（零依赖） */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };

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
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'].filter(Boolean);
  for (const p of c) if (fs.existsSync(p)) return p;
  throw new Error('未找到 Chrome / Edge');
}
const sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };

(async function () {
  const server = await startServer();
  const httpPort = server.address().port;
  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm1-smoke-'));
  const debugPort = 9800 + Math.floor(Math.random() * 150);
  const url = 'http://127.0.0.1:' + httpPort + '/test/smoke.html';
  const chrome = spawn(findChrome(), ['--headless=new', '--disable-gpu', '--no-first-run', '--mute-audio',
    '--remote-debugging-port=' + debugPort, '--user-data-dir=' + userDir, url], { stdio: 'ignore' });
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
    let smoke = null;
    for (let i = 0; i < 100; i++) {
      const r = await send('Runtime.evaluate', { expression: 'window.__SMOKE__ ? JSON.stringify({pass:__SMOKE__.pass, fail:__SMOKE__.fail, fails:__SMOKE__.results.filter(function(r){return !r.ok;})}) : ""', returnByValue: true });
      const v = r.result && r.result.result && r.result.result.value;
      if (v) { smoke = JSON.parse(v); break; }
      await sleep(150);
    }
    if (!smoke) throw new Error('冒烟测试未产出结果');
    console.log('RESULT: ' + (smoke.fail === 0 ? 'PASS' : 'FAIL') + ' (' + smoke.pass + '/' + (smoke.pass + smoke.fail) + ' passed)');
    (smoke.fails || []).forEach(function (f) { console.log('[FAIL] ' + f.name + ' — ' + f.detail); });
    ws.close();
    process.exitCode = smoke.fail === 0 ? 0 : 1;
  } finally {
    try { chrome.kill(); } catch (e) {}
    server.close();
    await sleep(200);
    try { fs.rmSync(userDir, { recursive: true, force: true }); } catch (e) {}
  }
})().catch(function (e) { console.error(e && e.stack || e); process.exit(1); });
