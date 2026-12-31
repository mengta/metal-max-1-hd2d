/* capture.js — 视觉回归截图工具（零依赖：Node 内置 http + Chrome DevTools Protocol）
 *
 * 用法：node test/visual/capture.js [输出目录]
 * 默认输出到 test/visual/screens/
 *
 * 固定场景清单（顺序固定）：
 *   title, town, overworld, factory, outpost, ruins, bunker,
 *   tank, battle_normal, battle_boss, menu, shop, garage
 *
 * 每个场景输出 <name>.png（384×216 逻辑分辨率原始像素，用于像素级回归对比）
 * 与 <name>_3x.png（最近邻 3× 放大 1152×648，用于人工审阅）。
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const OUT_DIR = path.resolve(process.argv[2] || path.join(__dirname, 'screens'));
const RAW_DIR = path.join(OUT_DIR, 'raw');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.json': 'application/json'
};

function startServer() {
  return new Promise(function (resolve) {
    const server = http.createServer(function (req, res) {
      let p = decodeURIComponent(req.url.split('?')[0]);
      if (p === '/') p = '/index.html';
      const file = path.join(ROOT, p);
      if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        res.writeHead(404); res.end('not found'); return;
      }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
    });
    server.listen(0, '127.0.0.1', function () { resolve(server); });
  });
}

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
  ].filter(Boolean);
  for (const c of candidates) if (fs.existsSync(c)) return c;
  throw new Error('未找到 Chrome / Edge，可设置 CHROME_PATH');
}

function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

async function waitForDevtools(port, timeoutMs) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try {
      const r = await fetch('http://127.0.0.1:' + port + '/json/version');
      if (r.ok) return await r.json();
    } catch (e) { /* retry */ }
    await sleep(150);
  }
  throw new Error('Chrome DevTools 启动超时');
}

class CDP {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.events = new Map();
    const self = this;
    this.ws.addEventListener('message', function (ev) {
      const msg = JSON.parse(ev.data);
      if (msg.id && self.pending.has(msg.id)) {
        const p = self.pending.get(msg.id);
        self.pending.delete(msg.id);
        if (msg.error) p.reject(new Error(msg.error.message));
        else p.resolve(msg.result);
      } else if (msg.method) {
        const arr = self.events.get(msg.method) || [];
        arr.forEach(function (fn) { fn(msg.params); });
      }
    });
  }
  open() {
    const self = this;
    return new Promise(function (resolve, reject) {
      self.ws.addEventListener('open', function () { resolve(); });
      self.ws.addEventListener('error', function (e) { reject(new Error('WebSocket 连接失败')); });
    });
  }
  send(method, params) {
    const id = ++this.id;
    const self = this;
    return new Promise(function (resolve, reject) {
      self.pending.set(id, { resolve: resolve, reject: reject });
      self.ws.send(JSON.stringify({ id: id, method: method, params: params || {} }));
    });
  }
  once(method) {
    const self = this;
    return new Promise(function (resolve) {
      const arr = self.events.get(method) || [];
      arr.push(function (params) { resolve(params); });
      self.events.set(method, arr);
    });
  }
  async evaluate(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression: expression,
      awaitPromise: true,
      returnByValue: true
    });
    if (res.exceptionDetails) {
      throw new Error('页面脚本异常: ' + JSON.stringify(res.exceptionDetails.exception || res.exceptionDetails));
    }
    return res.result ? res.result.value : undefined;
  }
  close() { try { this.ws.close(); } catch (e) {} }
}

/* 场景脚本：全部以固定状态进入，不依赖任何随机数或存档 */
const SCENES = [
  { name: 'title', script: `
      Main.scene = 'title'; Main.titleIndex = 0; Battle.active = false;
  ` },
  { name: 'town', script: `
      Main.scene = 'world'; Battle.active = false;
      var s = SAVE.freshState(); s.hunter.money = 120;
      World.enter(s); World.gotoMap('town', 10, 8);
      World.state.tank.aboard = false;
  ` },
  { name: 'overworld', script: `
      Main.scene = 'world'; Battle.active = false;
      var s = SAVE.freshState(); s.hunter.money = 120;
      World.enter(s); World.gotoMap('overworld', 13, 11);
      World.state.tank.aboard = false;
  ` },
  { name: 'factory', script: `
      Main.scene = 'world'; Battle.active = false;
      var s = SAVE.freshState(); s.hunter.money = 120;
      World.enter(s); World.gotoMap('factory', 9, 8);
  ` },
  { name: 'outpost', script: `
      Main.scene = 'world'; Battle.active = false;
      var s = SAVE.freshState(); s.hunter.money = 120;
      World.enter(s); World.gotoMap('outpost', 10, 7);
  ` },
  { name: 'ruins', script: `
      Main.scene = 'world'; Battle.active = false;
      var s = SAVE.freshState(); s.hunter.money = 120;
      World.enter(s); World.gotoMap('ruins', 11, 10);
  ` },
  { name: 'bunker', script: `
      Main.scene = 'world'; Battle.active = false;
      var s = SAVE.freshState(); s.hunter.money = 120;
      World.enter(s); World.gotoMap('bunker', 8, 8);
  ` },
  { name: 'gate', script: `
      Main.scene = 'world'; Battle.active = false;
      var s = SAVE.freshState(); s.hunter.money = 120;
      World.enter(s); World.gotoMap('gate', 11, 7);
  ` },
  { name: 'watch', script: `
      Main.scene = 'world'; Battle.active = false;
      var s = SAVE.freshState(); s.hunter.money = 120;
      World.enter(s); World.gotoMap('watch', 10, 8);
  ` },
  { name: 'camp', script: `
      Main.scene = 'world'; Battle.active = false;
      var s = SAVE.freshState(); s.hunter.money = 120;
      World.enter(s); World.gotoMap('camp', 10, 6);
  ` },
  { name: 'fort', script: `
      Main.scene = 'world'; Battle.active = false;
      var s = SAVE.freshState(); s.hunter.money = 120;
      World.enter(s); World.gotoMap('fort', 10, 6);
  ` },
  { name: 'mine', script: `
      Main.scene = 'world'; Battle.active = false;
      var s = SAVE.freshState(); s.hunter.money = 120;
      World.enter(s); World.gotoMap('mine', 10, 8);
  ` },
  { name: 'tank', script: `
      Main.scene = 'world'; Battle.active = false;
      var s = SAVE.freshState(); s.hunter.money = 120; s.tank.aboard = true;
      World.enter(s); World.gotoMap('town', 10, 8);
  ` },
  { name: 'walk_frame', script: `
      Main.scene = 'world'; Battle.active = false;
      var s = SAVE.freshState(); s.hunter.money = 120;
      World.enter(s); World.gotoMap('town', 10, 8);
      World.handleKey('ArrowDown'); World._time = 0.2;
  ` },
  { name: 'mount_fx', script: `
      Main.scene = 'world'; Battle.active = false;
      var s = SAVE.freshState(); s.hunter.money = 120;
      World.enter(s); World.gotoMap('town', 10, 8);
      World.handleKey('KeyE');
  ` },
  { name: 'battle_normal', script: `
      Main.scene = 'world'; Battle.active = false;
      var s = SAVE.freshState(); s.hunter.money = 120; s.tank.aboard = true;
      World.enter(s); World.gotoMap('overworld', 13, 11);
      Battle.start(s, ['rat', 'drone'], function () {});
  ` },
  { name: 'battle_boss', script: `
      Main.scene = 'world'; Battle.active = false;
      var s = SAVE.freshState(); s.hunter.money = 120; s.tank.aboard = true;
      World.enter(s); World.gotoMap('factory', 9, 8);
      Battle.start(s, ['boss'], function () {});
  ` },
  { name: 'battle_muzzle', frames: 36, script: `
      Main.scene = 'world'; Battle.active = false;
      var s = SAVE.freshState(); s.hunter.money = 120; s.tank.aboard = true;
      World.enter(s); World.gotoMap('overworld', 13, 11);
      Battle.start(s, ['rat', 'drone'], function () {});
      Battle.commandAttack();
  ` },
  { name: 'battle_cannon', frames: 54, script: `
      Main.scene = 'world'; Battle.active = false;
      var s = SAVE.freshState(); s.hunter.money = 120; s.tank.aboard = true;
      World.enter(s); World.gotoMap('overworld', 13, 11);
      Battle.start(s, ['rat', 'drone'], function () {});
      Battle.commandAttack();
  ` },
  { name: 'battle_items', script: `
      Main.scene = 'world'; Battle.active = false;
      var s = SAVE.freshState(); s.hunter.money = 120; s.tank.aboard = true;
      World.enter(s); World.gotoMap('overworld', 13, 11);
      Battle.start(s, ['rat', 'drone'], function () {});
      Battle.itemOpen = true;
  ` },
  { name: 'battle_skill', script: `
      Main.scene = 'world'; Battle.active = false;
      var s = SAVE.freshState(); s.hunter.level = 4; s.hunter.maxHp = 60; s.hunter.hp = 60; s.tank.aboard = true;
      World.enter(s); World.gotoMap('overworld', 13, 11);
      Battle.start(s, ['rat', 'drone'], function () {});
      Battle.openSkillMenu();
  ` },
  { name: 'menu', script: `
      Main.scene = 'world'; Battle.active = false;
      var s = SAVE.freshState(); s.hunter.money = 120;
      World.enter(s); World.gotoMap('town', 10, 8);
      World.menuOpen = true; World.menuPage = 'main'; World.menuIndex = 0;
  ` },
  { name: 'menu_status', script: `
      Main.scene = 'world'; Battle.active = false;
      var s = SAVE.freshState(); s.hunter.money = 120;
      World.enter(s); World.gotoMap('town', 10, 8);
      World.menuOpen = true; World.menuPage = 'status';
  ` },
  { name: 'menu_quest', script: `
      Main.scene = 'world'; Battle.active = false;
      var s = SAVE.freshState(); s.hunter.money = 120;
      World.enter(s); World.gotoMap('town', 10, 8);
      World.menuOpen = true; World.menuPage = 'quest';
  ` },
  { name: 'shop', script: `
      Main.scene = 'world'; Battle.active = false;
      var s = SAVE.freshState(); s.hunter.money = 120;
      World.enter(s); World.gotoMap('town', 10, 8);
      World.shop.open = true; World.shop.mode = 'buy'; World.shop.page = 0; World.shop.index = 0;
  ` },
  { name: 'garage', script: `
      Main.scene = 'world'; Battle.active = false;
      var s = SAVE.freshState(); s.hunter.money = 120;
      s.tank.hp = 26; s.tank.armor = 9;
      World.enter(s); World.gotoMap('town', 10, 8);
      World.garage.open = true; World.garage.page = 'main'; World.garage.index = 0;
  ` }
];

async function main() {
  fs.mkdirSync(RAW_DIR, { recursive: true });
  const server = await startServer();
  const httpPort = server.address().port;
  const chromePath = findChrome();
  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm1-visual-'));
  const debugPort = 9300 + Math.floor(Math.random() * 400);
  const url = 'http://127.0.0.1:' + httpPort + '/index.html';

  const chrome = spawn(chromePath, [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--mute-audio',
    '--window-size=1280,900',
    '--remote-debugging-port=' + debugPort,
    '--user-data-dir=' + userDir,
    url
  ], { stdio: 'ignore' });

  let cdp = null;
  try {
    await waitForDevtools(debugPort, 15000);
    let targets = [];
    for (let i = 0; i < 40; i++) {
      const r = await fetch('http://127.0.0.1:' + debugPort + '/json/list');
      targets = await r.json();
      if (targets.some(function (t) { return t.type === 'page' && t.webSocketDebuggerUrl; })) break;
      await sleep(150);
    }
    const page = targets.find(function (t) { return t.type === 'page' && t.webSocketDebuggerUrl; });
    if (!page) throw new Error('未找到页面 target');
    cdp = new CDP(page.webSocketDebuggerUrl);
    await cdp.open();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');

    // 固定随机数种子 + 固定步长 rAF：页面加载前注入，保证含动画/粒子的画面也可像素级复现
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `(function(){
        var seed = 123456789;
        Math.random = function(){
          seed = (seed * 1664525 + 1013904223) >>> 0;
          return seed / 4294967296;
        };
        var rafQ = [];
        var rafId = 1;
        var fixedTs = 0;
        window.requestAnimationFrame = function(cb){ rafQ.push(cb); return rafId++; };
        window.cancelAnimationFrame = function(){};
        window.__advanceFrames = function(n){
          for (var k = 0; k < n; k++) {
            fixedTs += 16.6667;
            var q = rafQ; rafQ = [];
            for (var i = 0; i < q.length; i++) q[i](fixedTs);
          }
        };
      })();`
    });
    const loadEvent = cdp.once('Page.loadEventFired');
    await cdp.send('Page.navigate', { url: url });
    await loadEvent;
    for (let i = 0; i < 60; i++) {
      const ready = await cdp.evaluate('!!(window.Main && window.World && window.Battle && window.SPRITES && window.SAVE)');
      if (ready) break;
      await sleep(100);
    }
    // 等待导入素材预加载完成（保证截图使用导入皮肤）
    for (let i = 0; i < 60; i++) {
      const assetsReady = await cdp.evaluate('!!(window.IMPORTED_ASSETS && window.IMPORTED_ASSETS.isReady && window.IMPORTED_ASSETS.isReady())');
      if (assetsReady) break;
      await sleep(100);
    }
    await cdp.evaluate('window.__advanceFrames(2)');

    const manifest = {};
    for (const sc of SCENES) {
      await cdp.evaluate(`(function(){
        document.getElementById('game').focus();
        ${sc.script}
      })();`);
      // 固定步长推进固定帧数，保证每张截图的状态完全一致
      const frames = sc.frames || 2;
      await cdp.evaluate('window.__advanceFrames(' + frames + ')');
      const dataUrl = await cdp.evaluate(`(function(){
        var c = document.getElementById('game');
        return c.toDataURL('image/png');
      })()`);
      const buf = Buffer.from(dataUrl.split(',')[1], 'base64');
      fs.writeFileSync(path.join(RAW_DIR, sc.name + '.png'), buf);

      const upUrl = await cdp.evaluate(`(function(){
        var c = document.getElementById('game');
        var up = document.createElement('canvas');
        up.width = c.width * 3; up.height = c.height * 3;
        var g = up.getContext('2d');
        g.imageSmoothingEnabled = false;
        g.drawImage(c, 0, 0, up.width, up.height);
        return up.toDataURL('image/png');
      })()`);
      fs.writeFileSync(path.join(OUT_DIR, sc.name + '_3x.png'), Buffer.from(upUrl.split(',')[1], 'base64'));
      manifest[sc.name] = { raw: 'raw/' + sc.name + '.png', review: sc.name + '_3x.png' };
      console.log('captured:', sc.name);
    }
    fs.writeFileSync(path.join(OUT_DIR, 'manifest.json'), JSON.stringify({
      resolution: [384, 216],
      scenes: manifest
    }, null, 2));
    console.log('done ->', OUT_DIR);
  } finally {
    if (cdp) cdp.close();
    try { chrome.kill(); } catch (e) {}
    server.close();
    await sleep(300);
    try { fs.rmSync(userDir, { recursive: true, force: true }); } catch (e) {}
  }
}

main().catch(function (err) {
  console.error(err && err.stack || err);
  process.exit(1);
});
