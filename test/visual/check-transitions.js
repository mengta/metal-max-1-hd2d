/* check-transitions.js — 验证所有地图 transition 可通过移动到出口瓦片自动触发（零依赖 CDP） */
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
  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm1-trans-'));
  const debugPort = 9700 + Math.floor(Math.random() * 120);
  const url = 'http://127.0.0.1:' + httpPort + '/index.html';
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
    async function evaluate(expr) {
      const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true });
      if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails));
      return r.result && r.result.result ? r.result.result.value : undefined;
    }
    for (let i = 0; i < 80; i++) {
      const ready = await evaluate('!!(window.World && window.MAPS && window.SAVE)');
      if (ready) break;
      await sleep(100);
    }
    const out = await evaluate(`(function(){
      var results = [];
      var dirs = [[0,-1,'ArrowUp'],[0,1,'ArrowDown'],[-1,0,'ArrowLeft'],[1,0,'ArrowRight']];
      Object.keys(MAPS).forEach(function(mapId){
        if (mapId === 'get' || mapId === 'tileAt') return;
        var map = MAPS[mapId];
        (map.transitions || []).forEach(function(tr){
          // 找一个可通行邻格作为起点，按键朝 transition 推进
          var start = null;
          for (var i = 0; i < dirs.length; i++) {
            var d = dirs[i];
            var nx = tr.x - d[0], ny = tr.y - d[1];
            var ch = MAPS.tileAt(map, nx, ny);
            if (ch !== '#' && ch !== 'R' && ch !== 'T' && ch !== 'W') { start = { x: nx, y: ny, key: d[2] }; break; }
          }
          if (!start) { results.push({ ok: false, name: mapId + ' -> ' + tr.to + ' @' + tr.x + ',' + tr.y, detail: 'no walkable neighbor' }); return; }
          var s = SAVE.freshState();
          World.enter(s);
          Main.scene = 'world';
          Battle.active = false;
          World.gotoMap(mapId, start.x, start.y);
          World._pending = null;
          World.handleKey(start.key);
          for (var f = 0; f < 40 && World.moveLock; f++) World.update(0.02);
          var ok = World.state.map === tr.to && World.x === tr.tx && World.y === tr.ty;
          results.push({
            ok: ok,
            name: mapId + ' -> ' + tr.to + ' @' + tr.x + ',' + tr.y,
            detail: ok ? '' : ('got ' + World.state.map + ' @' + World.x + ',' + World.y + ' expected ' + tr.to + ' @' + tr.tx + ',' + tr.ty)
          });
        });
      });
      return JSON.stringify(results);
    })()`);
    const results = JSON.parse(out);
    const fails = results.filter(function (r) { return !r.ok; });
    console.log('TRANSITIONS: ' + (fails.length ? 'FAIL' : 'PASS') + ' (' + (results.length - fails.length) + '/' + results.length + ' passed)');
    fails.forEach(function (f) { console.log('[FAIL] ' + f.name + ' — ' + f.detail); });
    ws.close();
    process.exitCode = fails.length ? 1 : 0;
  } finally {
    try { chrome.kill(); } catch (e) {}
    server.close();
    await sleep(200);
    try { fs.rmSync(userDir, { recursive: true, force: true }); } catch (e) {}
  }
})().catch(function (e) { console.error(e && e.stack || e); process.exit(1); });
