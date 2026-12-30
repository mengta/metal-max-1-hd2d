/* check-fullscreen.js — 验证画布自适应缩放与全屏 UI 切换（零依赖 CDP） */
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
  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm1-fs-'));
  const debugPort = 9600 + Math.floor(Math.random() * 90);
  const url = 'http://127.0.0.1:' + httpPort + '/index.html';
  const chrome = spawn(findChrome(), ['--headless=new', '--disable-gpu', '--no-first-run', '--mute-audio',
    '--window-size=1600,900', '--remote-debugging-port=' + debugPort, '--user-data-dir=' + userDir, url], { stdio: 'ignore' });
  const results = [];
  function assert(ok, name, detail) { results.push({ ok: !!ok, name: name, detail: detail || '' }); }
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
      const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true });
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails));
      return r.result && r.result.result ? r.result.result.value : undefined;
    }
    for (let i = 0; i < 80; i++) {
      const ready = await evaluate('!!(window.Main && document.getElementById("game"))');
      if (ready) break;
      await sleep(100);
    }

    // 1) 大窗口下画布自适应放大（旧上限 768px 应被突破）
    const w1 = await evaluate('parseInt(getComputedStyle(document.getElementById("game")).width, 10)');
    assert(w1 > 1000, '1a 大窗口画布自适应放大（>1000px）', 'width=' + w1 + 'px inner=' + await evaluate('window.innerWidth'));

    // 2) 全屏 UI 类切换后画布吃满视口宽（模拟 body.fs 布局）
    await evaluate('Main.applyFullscreenUi(true)');
    const w2 = await evaluate('parseInt(getComputedStyle(document.getElementById("game")).width, 10)');
    assert(w2 > w1, '1b 全屏布局画布更宽', 'fs=' + w2 + 'px normal=' + w1 + 'px');
    const hintHidden = await evaluate('getComputedStyle(document.getElementById("bottom-bar")).display === "none"');
    assert(hintHidden, '1c 全屏时隐藏底部提示条', '');
    await evaluate('Main.applyFullscreenUi(false)');
    const w3 = await evaluate('parseInt(getComputedStyle(document.getElementById("game")).width, 10)');
    assert(Math.abs(w3 - w1) < 2, '1d 退出全屏恢复原尺寸', 'restored=' + w3 + 'px');

    // 3) 全屏按钮存在，脚本触发不崩溃（无头环境无用户手势时静默失败）
    assert(await evaluate('!!document.getElementById("fs-btn")'), '2a 全屏按钮存在', '');
    await evaluate('document.getElementById("fs-btn").click()');
    await sleep(300);
    assert(await evaluate('1+1') === 2, '2b 点击全屏按钮后页面正常响应', '');
    await evaluate('document.dispatchEvent(new KeyboardEvent("keydown", {code:"KeyG"}))');
    await sleep(200);
    assert(await evaluate('1+1') === 2, '2c G 键切换全屏不崩溃（无手势时静默拒绝）', '');

    const pass = results.filter(function (r) { return r.ok; }).length;
    const fail = results.length - pass;
    console.log('FULLSCREEN: ' + (fail === 0 ? 'PASS' : 'FAIL') + ' (' + pass + '/' + results.length + ' passed)');
    results.forEach(function (r) { if (!r.ok) console.log('[FAIL] ' + r.name + (r.detail ? ' — ' + r.detail : '')); });
    ws.close();
    process.exitCode = fail === 0 ? 0 : 1;
  } finally {
    try { chrome.kill(); } catch (e) {}
    server.close();
    await sleep(200);
    try { fs.rmSync(userDir, { recursive: true, force: true }); } catch (e) {}
  }
})().catch(function (e) { console.error(e && e.stack || e); process.exit(1); });
