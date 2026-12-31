/* perf-check.js — 渲染性能与粒子上限检查（零依赖，用本机 Chrome/Edge 无头）
 * 输出：地面缓存构建耗时、城镇/荒野单帧渲染耗时、粒子数量上限验证
 */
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
  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm1-perf-'));
  const debugPort = 9950 + Math.floor(Math.random() * 40);
  const url = 'http://127.0.0.1:' + httpPort + '/index.html';
  const chrome = spawn(findChrome(), ['--headless=new', '--disable-gpu', '--no-first-run', '--mute-audio',
    '--window-size=1280,900', '--remote-debugging-port=' + debugPort, '--user-data-dir=' + userDir, url], { stdio: 'ignore' });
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
      const ready = await evaluate('!!(window.Main && window.World && window.ENV && window.Particles && window.Battle)');
      if (ready) break;
      await sleep(100);
    }
    for (let i = 0; i < 60; i++) {
      const assetsReady = await evaluate('!!(window.IMPORTED_ASSETS && window.IMPORTED_ASSETS.isReady && window.IMPORTED_ASSETS.isReady())');
      if (assetsReady) break;
      await sleep(100);
    }
    const out = await evaluate(`(function(){
      var ctx = document.getElementById('game').getContext('2d');
      var res = {};
      // 1) 地面缓存首次构建耗时
      var t0 = performance.now();
      ENV.getGround('town', MAPS.get('town'), 'town');
      var t1 = performance.now();
      ENV.getGround('overworld', MAPS.get('overworld'), 'wild');
      var t2 = performance.now();
      ENV.getGround('factory', MAPS.get('factory'), 'dungeon');
      var t2b = performance.now();
      ENV.getGround('bunker', MAPS.get('bunker'), 'dungeon');
      var t2c = performance.now();
      res.groundCacheTownMs = +(t1 - t0).toFixed(2);
      res.groundCacheWildMs = +(t2 - t1).toFixed(2);
      res.groundCacheFactoryMs = +(t2b - t2).toFixed(2);
      res.groundCacheBunkerMs = +(t2c - t2b).toFixed(2);

      // 2) 单帧渲染耗时（300 次平均）
      function bench(mapId, x, y, frames) {
        var s = SAVE.freshState();
        World.enter(s); World.gotoMap(mapId, x, y);
        Main.scene = 'world'; Battle.active = false;
        for (var i = 0; i < 20; i++) World.render(ctx); // 预热
        var a = performance.now();
        for (var k = 0; k < frames; k++) { World._time += 1 / 60; World.render(ctx); }
        return +((performance.now() - a) / frames).toFixed(3);
      }
      res.townFrameMsMedium = bench('town', 10, 8, 300);
      res.wildFrameMsMedium = bench('overworld', 13, 11, 300);
      res.factoryFrameMsMedium = bench('factory', 9, 8, 300);
      res.bunkerFrameMsMedium = bench('bunker', 8, 8, 300);
      SAVE.saveSettings({ quality: 'low' });
      res.townFrameMsLow = bench('town', 10, 8, 300);
      res.wildFrameMsLow = bench('overworld', 13, 11, 300);
      SAVE.saveSettings({ quality: 'high' });
      res.wildFrameMsHigh = bench('overworld', 13, 11, 300);
      SAVE.saveSettings({ quality: 'medium' });

      // 3) 粒子上限：模拟 20 秒 + 连续爆发，确认不无限增长
      var s2 = SAVE.freshState();
      World.enter(s2); World.gotoMap('overworld', 13, 11);
      Particles.configure('wild', 'overworld', MAPS.get('overworld'));
      for (var f = 0; f < 1200; f++) { World._time += 1 / 60; Particles.update(1 / 60); }
      var before = Particles.count();
      for (var b = 0; b < 200; b++) Particles.burst(100, 100, 20, {});
      var after = Particles.count();
      for (var u = 0; u < 120; u++) Particles.update(1 / 60);
      res.particlesAmbientAfter20s = before;
      res.particlesAfterBurstSpam = after;
      res.particlesAfterSettle = Particles.count();

      // 4) 战斗特效上限：跑一场 Boss 战 180 帧，记录同时存在的特效 / 飘字 / 粒子峰值
      SAVE.saveSettings({ quality: 'medium' });
      var s3 = SAVE.freshState(); s3.tank.aboard = true;
      World.enter(s3); World.gotoMap('factory', 9, 8);
      Particles.clearBurst();
      Battle.start(s3, ['boss'], function () {});
      Battle.commandAttack();
      var maxFx = 0, maxNum = 0, maxBurst = 0;
      for (var bf = 0; bf < 180; bf++) {
        Battle.update(1 / 60);
        if (Battle.effects.length > maxFx) maxFx = Battle.effects.length;
        if (Battle.numbers.length > maxNum) maxNum = Battle.numbers.length;
        var bc = Particles.count() - 28; if (bc < 0) bc = 0;
        if (bc > maxBurst) maxBurst = bc;
        if (!Battle.active) break;
      }
      res.battleMaxEffects = maxFx;
      res.battleMaxNumbers = maxNum;
      res.battleMaxBurstParticles = maxBurst;
      return JSON.stringify(res);
    })()`);
    console.log('PERF: ' + out);
    ws.close();
  } finally {
    try { chrome.kill(); } catch (e) {}
    server.close();
    await sleep(200);
    try { fs.rmSync(userDir, { recursive: true, force: true }); } catch (e) {}
  }
})().catch(function (e) { console.error(e && e.stack || e); process.exit(1); });
