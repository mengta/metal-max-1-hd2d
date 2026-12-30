/* main.js — 入口、标题/开场、输入分发（键盘 / 鼠标 / 触屏指针）、音效与主循环 */
(function (global) {
  'use strict';

  const canvas = document.getElementById('game');
  const ctx = canvas ? canvas.getContext('2d') : null;
  if (ctx) ctx.imageSmoothingEnabled = false;

  // 音效对象由独立的 js/sound.js 提供（global.Sound）；此处仅取用引用
  const Sound = global.Sound;

  const Main = {
    scene: 'title',       // title | slots | intro | world
    titleIndex: 0,
    titleTime: 0,
    slotIndex: 0,
    slotMode: 'new',      // new | continue（槽位选择模式）
    currentSlot: 0,       // 运行时当前槽索引（不强制写入存档）
    introIdx: 0,
    state: null,
    titleButtons: [],
    slotButtons: []
  };

  /* ---------- 指针坐标换算与点击命中（触屏 / 鼠标共用） ---------- */

  // 纯换算：给定画布矩形 / 逻辑宽高 / 指针物理坐标，返回 384×216 逻辑坐标
  function scalePoint(rect, width, height, clientX, clientY) {
    const sx = width / Math.max(1, rect.width);
    const sy = height / Math.max(1, rect.height);
    return {
      x: (clientX - rect.left) * sx,
      y: (clientY - rect.top) * sy
    };
  }

  // 内部逻辑分辨率固定 384×216；CSS 等比缩放后，按画布矩形把指针物理坐标换算回逻辑坐标
  function logicalPoint(targetCanvas, clientX, clientY) {
    const rect = targetCanvas.getBoundingClientRect();
    return scalePoint(rect, targetCanvas.width, targetCanvas.height, clientX, clientY);
  }

  // 矩形命中测试；pad 为逻辑像素触控热区外扩，避免小屏点按偏空
  function inRect(rect, x, y, pad) {
    const p = (pad == null ? 0 : pad);
    return x >= rect[0] - p && x <= rect[0] + rect[2] + p &&
           y >= rect[1] - p && y <= rect[1] + rect[3] + p;
  }

  const Input = {
    logicalPoint: logicalPoint,
    scalePoint: scalePoint,
    inRect: inRect,
    TAP_PAD: 6
  };
  global.Input = Input;

  function startNew(slotIndex) {
    Main.state = global.SAVE.freshState();
    Main.currentSlot = (slotIndex === undefined) ? 0 : slotIndex;
    Main.state.currentSlot = Main.currentSlot;
    Main.scene = 'intro';
    Main.introIdx = 0;
  }

  function continueGame(slotIndex) {
    const i = (slotIndex === undefined) ? 0 : slotIndex;
    const s = global.SAVE.load(i);
    if (!s) return;
    Main.state = s;
    Main.currentSlot = i;
    s.currentSlot = i;
    global.World.enter(s);
    Main.scene = 'world';
  }

  // 槽位选择条目：continue 模式只列已占用槽；new 模式列出全部 3 槽
  function slotEntries() {
    const list = global.SAVE.listSlots();
    if (Main.slotMode === 'continue') {
      return list.map(function (summary, idx) { return { slot: idx, summary: summary }; })
        .filter(function (e) { return e.summary.occupied; });
    }
    return list.map(function (summary, idx) { return { slot: idx, summary: summary }; });
  }

  function openSlotSelect(mode) {
    Main.slotMode = mode;
    const entries = slotEntries();
    Main.slotIndex = entries.length ? 0 : 0;
    Main.scene = 'slots';
  }

  function truncate(str, n) {
    str = String(str == null ? '' : str);
    return str.length > n ? str.slice(0, n - 1) + '…' : str;
  }

  function confirmSlotEntry() {
    const entries = slotEntries();
    const entry = entries[Main.slotIndex];
    if (!entry) return;
    if (Main.slotMode === 'continue') {
      continueGame(entry.slot);
    } else {
      // 新游戏：空槽直接开场；已占用槽覆盖写入后开场
      startNew(entry.slot);
    }
  }

  function finishIntro() {
    global.World.enter(Main.state);
    Main.scene = 'world';
  }

  /* ---------- 输入：键盘分发（触屏方向 / 确认键复用同一套路径） ---------- */

  const titleChoices = function () {
    const arr = ["开始新的冒险"];
    if (global.SAVE.hasSave()) arr.push("继续冒险");
    arr.push("操作说明");
    return arr;
  };

  function handleGameKey(key) {
    if (Main.scene === 'title') {
      if (key === 'Escape' && helpOpen) { helpOpen = false; return; }
      const choices = titleChoices();
      if (key === 'ArrowUp' || key === 'KeyW') { Main.titleIndex = (Main.titleIndex + choices.length - 1) % choices.length; Sound.cursor(); }
      else if (key === 'ArrowDown' || key === 'KeyS') { Main.titleIndex = (Main.titleIndex + 1) % choices.length; Sound.cursor(); }
      else if (key === 'Enter' || key === ' ') { Sound.confirm(); pickTitle(choices[Main.titleIndex]); }
      return;
    }
    if (Main.scene === 'slots') {
      const entries = slotEntries();
      if (!entries.length) { if (key === 'Escape' || key === 'Enter' || key === ' ') { Sound.cancel(); Main.scene = 'title'; } return; }
      if (key === 'ArrowUp' || key === 'KeyW') { Main.slotIndex = (Main.slotIndex + entries.length - 1) % entries.length; Sound.cursor(); }
      else if (key === 'ArrowDown' || key === 'KeyS') { Main.slotIndex = (Main.slotIndex + 1) % entries.length; Sound.cursor(); }
      else if (key === 'Escape') { Sound.cancel(); Main.scene = 'title'; }
      else if (key === 'Enter' || key === ' ') { Sound.confirm(); confirmSlotEntry(); }
      return;
    }
    if (Main.scene === 'intro') {
      if (key === 'Enter' || key === ' ' || key === 'Escape') {
        Sound.confirm();
        Main.introIdx += 1;
        if (Main.introIdx >= global.GAME_DATA.intro.length) finishIntro();
      }
      return;
    }
    if (global.Battle.active) { global.Battle.handleKey(key); return; }
    global.World.handleKey(key);
  }

  document.addEventListener('keydown', function (e) {
    Sound.ensure();
    let code = e.code;
    if (code === 'Space') code = ' ';
    const key = code;
    // G：切换全屏；全屏下 Esc 由浏览器退出全屏，本次按键不进入游戏
    if (code === 'KeyG' && !e.repeat) { e.preventDefault(); toggleFullscreen(); return; }
    if (code === 'Escape' && fsElement()) { applyFullscreenUi(false); return; }
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    handleGameKey(key);
  });

  function pickTitle(label) {
    if (label === "开始新的冒险") openSlotSelect('new');
    else if (label === "继续冒险") openSlotSelect('continue');
    else showHelp();
  }

  let helpOpen = false;
  function showHelp() { helpOpen = !helpOpen; }

  /* ---------- 指针点击（鼠标 click 与触屏 pointerdown 统一进入此函数） ---------- */

  function handleTap(x, y) {
    if (Main.scene === 'title') {
      for (const b of Main.titleButtons) {
        if (Input.inRect(b.rect, x, y, Input.TAP_PAD)) {
          pickTitle(b.label); return;
        }
      }
      return;
    }
    if (Main.scene === 'slots') {
      for (const b of Main.slotButtons) {
        if (Input.inRect(b.rect, x, y, Input.TAP_PAD)) {
          Main.slotIndex = b.index; confirmSlotEntry(); return;
        }
      }
      return;
    }
    if (Main.scene === 'intro') {
      Main.introIdx += 1;
      if (Main.introIdx >= global.GAME_DATA.intro.length) finishIntro();
      return;
    }
    if (global.Battle.active) { global.Battle.click(x, y); return; }

    const w = global.World;
    // 世界地图点按：相邻格子触发行走（复用 World.handleKey 方向键路径，不另写碰撞逻辑）；
    // 点按脚下格子等价确认（NPC / 车库 V / 商店 S）；其余情况交给既有 World.click 菜单命中
    if (w.state && !w.dialog && !w.menuOpen && !w.garage.open && !w.shop.open) {
      const tx = Math.floor(x / 16), ty = Math.floor(y / 16);
      const dx = tx - w.x, dy = ty - w.y;
      if (Math.abs(dx) <= 1 && Math.abs(dy) <= 1) {
        if (dx === 0 && dy === 0) { w.handleKey('Enter'); return; }
        const dirKey = dx > 0 ? 'ArrowRight' : (dx < 0 ? 'ArrowLeft' : (dy > 0 ? 'ArrowDown' : 'ArrowUp'));
        w.handleKey(dirKey);
        return;
      }
    }
    global.World.click(x, y);
  }

  function onPointerTap(e) {
    if (!canvas) return;
    e.preventDefault();
    Sound.ensure();
    const p = logicalPoint(canvas, e.clientX, e.clientY);
    handleTap(p.x, p.y);
  }
  // pointerdown 同时覆盖触屏、触控笔与鼠标；不再依赖 click，避免点按后二次触发
  canvas.addEventListener('pointerdown', onPointerTap);
  canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  /* ---------- 触屏方向控制器（D-pad） ---------- */

  function detectTouch() {
    if (global.matchMedia && typeof global.matchMedia === 'function' && global.matchMedia('(pointer: coarse)').matches) return true;
    if ('ontouchstart' in global) return true;
    return !!(global.navigator && navigator.maxTouchPoints && navigator.maxTouchPoints > 0);
  }

  const Touch = {
    held: { up: false, down: false, left: false, right: false },
    dirKey: { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' },
    visible: false,

    init() {
      let mode = 'auto';
      try { mode = global.SAVE.getSettings().touch || 'auto'; } catch (err) { mode = 'auto'; }
      this.visible = mode === 'on' || (mode === 'auto' && detectTouch());
      if (typeof document !== 'undefined' && document.body) {
        document.body.classList.toggle('touch', this.visible);
      }
      this.bindButtons();
    },

    bindButtons() {
      if (typeof document === 'undefined') return;
      const pad = document.getElementById('touch-pad');
      if (!pad) return;
      pad.querySelectorAll('[data-dir]').forEach(function (btn) {
        const dir = btn.getAttribute('data-dir');
        btn.addEventListener('pointerdown', function (e) {
          e.preventDefault();
          e.stopPropagation();
          this.press(dir);
        }.bind(this));
        const release = function (e) { e.preventDefault(); this.release(dir); }.bind(this);
        btn.addEventListener('pointerup', release);
        btn.addEventListener('pointerleave', release);
        btn.addEventListener('pointercancel', release);
      }, this);
      pad.querySelectorAll('[data-action]').forEach(function (btn) {
        const action = btn.getAttribute('data-action');
        btn.addEventListener('pointerdown', function (e) {
          e.preventDefault();
          e.stopPropagation();
          this.act(action);
        }.bind(this));
      }, this);
    },

    press(dir) {
      if (!this.held[dir]) this.held[dir] = true;
      // 首次按下立即走一次方向键路径；持续按住由 update() 每帧驱动
      this.dispatchDir(this.dirKey[dir]);
    },

    release(dir) { this.held[dir] = false; },

    releaseAll() {
      Object.keys(this.held).forEach(function (d) { this.held[d] = false; }.bind(this));
    },

    currentDir() {
      const order = ['right', 'down', 'left', 'up'];
      for (let i = 0; i < order.length; i++) if (this.held[order[i]]) return order[i];
      return null;
    },

    dispatchDir(key) {
      if (global.Battle.active) global.Battle.handleKey(key);
      else if (Main.scene === 'world' && global.World && global.World.state) global.World.handleKey(key);
      else handleGameKey(key);
    },

    act(action) {
      if (action === 'menu') handleGameKey('Escape');
      else handleGameKey('Enter');
    },

    update() {
      const dir = this.currentDir();
      if (dir) this.dispatchDir(this.dirKey[dir]);
    }
  };
  global.Touch = Touch;
  global.Main = Main;
  Main.toggleFullscreen = toggleFullscreen;
  Main.applyFullscreenUi = applyFullscreenUi;

  /* ---------- 渲染 ---------- */

  /* ---------- 标题 / 存档 / 开场渲染（像素风 HD-2D 标题构图 + 统一 UI） ---------- */

  let titleBg = null;
  function tHash(x, y, seed) {
    let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul((seed | 0) + 1, 2246822519)) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  function tBayer(x, y) {
    const b = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
    return (b[((y & 3) << 2) | (x & 3)] + 0.5) / 16;
  }
  function tCircle(g, cx, cy, r, color) {
    g.fillStyle = color;
    const rr = Math.round(r);
    for (let dy = -rr; dy <= rr; dy++) {
      const t = dy / (rr + 0.01);
      const w = Math.round(rr * Math.sqrt(Math.max(0, 1 - t * t)));
      if (w > 0) g.fillRect(Math.round(cx - w), Math.round(cy + dy), w * 2, 1);
    }
  }

  function buildTitleBg() {
    const c = document.createElement('canvas');
    c.width = 384; c.height = 216;
    const g = c.getContext('2d');
    const W = 384, H = 216;

    // 1) 天空：8 段暖色像素带 + Bayer 抖动过渡
    const sky = ['#121617', '#181615', '#221a16', '#2f2118', '#3e2a1b', '#523620', '#6a4627', '#855630'];
    const img = g.createImageData(W, 150);
    const d = img.data;
    const skyRgb = sky.map(function (hx) {
      const n = parseInt(hx.slice(1), 16);
      return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    });
    for (let y = 0; y < 150; y++) {
      const t = y / 150;
      for (let x = 0; x < W; x++) {
        const base = t * 7;
        const v = Math.max(0, Math.min(6.999, base + (tBayer(x, y) - 0.5) * 0.85 + (tHash(x, y, 7) - 0.5) * 0.22));
        const i0 = Math.floor(v);
        const i1 = Math.min(7, i0 + 1);
        const f = v - i0;
        const col = f > (tHash(x, y, 9) > 0.5 ? 0.58 : 0.42) ? skyRgb[i1] : skyRgb[i0];
        const o = (y * W + x) * 4;
        d[o] = col[0]; d[o + 1] = col[1]; d[o + 2] = col[2]; d[o + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    // 稀疏星点
    for (let i = 0; i < 38; i++) {
      const sx = Math.floor(tHash(i, 3, 11) * W);
      const sy = Math.floor(tHash(i, 7, 11) * 68);
      g.fillStyle = i % 4 === 0 ? 'rgba(255,226,170,.5)' : 'rgba(230,220,200,.22)';
      g.fillRect(sx, sy, 1, 1);
    }
    // 2) 落日（右侧，避让标题文字）
    tCircle(g, 286, 122, 38, 'rgba(232,154,74,.10)');
    tCircle(g, 286, 122, 30, 'rgba(232,154,74,.18)');
    tCircle(g, 286, 122, 24, '#c97a3c');
    tCircle(g, 286, 122, 20, '#e89a4a');
    tCircle(g, 286, 122, 15, '#ffc36a');
    // 3) 远山剪影（两层）
    g.fillStyle = '#241b16';
    g.beginPath(); g.moveTo(0, 150);
    for (let x = 0; x <= W; x += 12) {
      const yy = 112 - Math.sin(x * 0.021) * 9 - Math.sin(x * 0.055 + 1.1) * 4;
      g.lineTo(x, yy);
    }
    g.lineTo(W, 150); g.closePath(); g.fill();
    g.fillStyle = '#31241a';
    g.beginPath(); g.moveTo(0, 150);
    for (let x = 0; x <= W; x += 10) {
      const yy = 131 - Math.sin(x * 0.033 + 0.6) * 5 - tHash(x, 2, 17) * 2;
      g.lineTo(x, yy);
    }
    g.lineTo(W, 150); g.closePath(); g.fill();
    // 4) 中景废墟轮廓 + 暖窗
    g.fillStyle = '#1d1612';
    [[16, 106, 18, 44], [38, 116, 12, 34], [54, 110, 10, 40], [70, 122, 16, 28],
     [330, 112, 16, 38], [350, 120, 12, 30], [366, 106, 14, 44]].forEach(function (r, i) {
      g.fillRect(r[0], r[1], r[2], r[3]);
      if (i % 2 === 0) g.fillRect(r[0] + 3, r[1] - 4, 3, r[4]);
    });
    g.fillStyle = 'rgba(232,154,74,.5)';
    [[22, 118], [44, 126], [60, 120], [336, 124], [354, 130], [370, 118]].forEach(function (p) {
      g.fillRect(p[0], p[1], 2, 3);
    });
    // 远景电线杆
    g.fillStyle = '#171210';
    g.fillRect(104, 108, 2, 42); g.fillRect(96, 114, 18, 2); g.fillRect(98, 110, 14, 1);
    // 5) 地面分层
    for (let y = 150; y < H; y++) {
      const t = (y - 150) / 66;
      g.fillStyle = t < 0.35 ? '#473521' : (t < 0.7 ? '#3b2d1e' : '#2c2117');
      g.fillRect(0, y, W, 1);
      if (y % 11 === 0) { g.fillStyle = 'rgba(190,150,100,.10)'; g.fillRect(0, y, W, 1); }
    }
    for (let i = 0; i < 70; i++) {
      const x = Math.floor(tHash(i, 5, 21) * W);
      const y = 154 + Math.floor(tHash(i, 9, 21) * 58);
      g.fillStyle = i % 3 === 0 ? 'rgba(210,180,130,.22)' : 'rgba(20,14,8,.28)';
      g.fillRect(x, y, 4 + Math.floor(tHash(i, 2, 21) * 8), 1);
    }
    // 6) 地面剪影：废弃战车（右侧，不与菜单重叠）
    g.fillStyle = 'rgba(14,10,7,.45)'; g.fillRect(262, 196, 72, 4);
    g.fillStyle = '#3a463c'; g.fillRect(266, 178, 56, 12);
    g.fillStyle = '#4d5c4c'; g.fillRect(270, 174, 44, 4); g.fillRect(282, 166, 22, 8);
    g.fillStyle = '#2f3a3c'; g.fillRect(292, 160, 34, 4); g.fillRect(324, 158, 6, 3);
    g.fillStyle = '#1a1f1e'; g.fillRect(268, 190, 12, 6); g.fillRect(306, 190, 12, 6);
    g.fillStyle = '#8a4b2e'; g.fillRect(274, 182, 8, 3); g.fillRect(312, 180, 6, 3);
    // 7) 左侧前景岩石
    g.fillStyle = '#1a1410'; g.fillRect(0, 186, 34, 30); g.fillRect(10, 176, 22, 12); g.fillRect(6, 170, 8, 8);
    g.fillStyle = '#2b2118'; g.fillRect(0, 186, 34, 4);
    // 8) 暗角
    const vg = g.createLinearGradient(0, 0, W, H);
    vg.addColorStop(0, 'rgba(10,8,6,.26)');
    vg.addColorStop(0.45, 'rgba(10,8,6,0)');
    vg.addColorStop(1, 'rgba(10,8,6,.42)');
    g.fillStyle = vg; g.fillRect(0, 0, W, H);
    return c;
  }

  function renderTitle(ctx) {
    if (!titleBg) titleBg = buildTitleBg();
    ctx.drawImage(titleBg, 0, 0);

    // 飘尘（克制、数量固定）
    for (let i = 0; i < 10; i++) {
      const sp = 7 + tHash(i, 3, 31) * 13;
      let x = (tHash(i, 1, 31) * 420 - Main.titleTime * sp) % 420;
      if (x < -10) x += 420;
      const y = 44 + tHash(i, 2, 31) * 150;
      ctx.fillStyle = 'rgba(240,214,170,' + (0.08 + tHash(i, 4, 31) * 0.12).toFixed(3) + ')';
      ctx.fillRect(Math.round(x), Math.round(y + Math.sin(Main.titleTime * 1.3 + i) * 2), 1, 1);
    }

    // 标题（深色描边 + 沙金填充，与背景落日错开）
    ctx.save();
    ctx.font = 'bold 22px sans-serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(14,11,8,.94)';
    ctx.strokeText("废土赏金猎人", 192, 48);
    ctx.fillStyle = '#e8b25c';
    ctx.fillText("废土赏金猎人", 192, 48);
    ctx.restore();
    if (global.UI) {
      ctx.fillStyle = '#8a4b2e'; ctx.fillRect(120, 57, 144, 1);
      ctx.fillStyle = '#c98d4b'; ctx.fillRect(184, 56, 16, 3);
      UI.text(ctx, "HD-2D 风格 · 可玩原型 Demo（原创素材）", 192, 70, { size: 9, align: 'center', color: '#c9b48f' });
    }

    // 菜单按钮
    const choices = titleChoices();
    const btnW = 132, btnH = 22, gap = 5;
    const totalH = choices.length * btnH + (choices.length - 1) * gap;
    if (global.UI) UI.panel(ctx, 118, 82, 148, totalH + 20, {});
    Main.titleButtons = [];
    choices.forEach(function (label, i) {
      const r = [126, 92 + i * (btnH + gap), btnW, btnH];
      if (global.UI) UI.button(ctx, r, label, { selected: i === Main.titleIndex, center: true, size: 10 });
      Main.titleButtons.push({ rect: r, label: label });
    });

    if (helpOpen) {
      if (global.UI) {
        UI.dim(ctx, 0.35);
        UI.panel(ctx, 40, 34, 304, 172, { title: '操作说明' });
        const helpLines = [
          "· 方向键 / WASD：移动",
          "· 空格 / 回车：确认、对话推进",
          "· Esc / M：菜单（状态 / 装备 / 道具 / 存档）",
          "· E：乘骑 / 下车战车；V 车库，S 商店；站在 NPC 旁回车对话",
          "· 车库可修理、换装武器、改装引擎 / 装甲 / 耐久 / SE 槽 / 火控、租用底盘",
          "· 商店购买武器 / 防具 / 战车武器；敌人集中攻击残血目标",
          "· 战斗指令：攻击 / 技能 / 防御 / 道具 / 逃跑；防御减伤，技能有冷却",
          "· 再次点击「操作说明」或按 Esc 关闭"
        ];
        let yy = 68;
        helpLines.forEach(function (line) {
          UI.wrapText(ctx, line, 272, '9px sans-serif').forEach(function (seg) {
            if (yy <= 196) { UI.text(ctx, seg, 56, yy, { size: 9, color: '#d9ceb6' }); yy += 12; }
          });
        });
      }
    }
  }

  function renderSlots(ctx) {
    if (!titleBg) titleBg = buildTitleBg();
    ctx.drawImage(titleBg, 0, 0);
    if (global.UI) UI.dim(ctx, 0.58);
    if (global.UI) {
      UI.panel(ctx, 52, 34, 280, 168, { title: Main.slotMode === 'continue' ? "继续冒险 · 选择存档" : "开始新的冒险 · 选择存档" });
      UI.text(ctx, Main.slotMode === 'continue' ? "仅列出已有进度的槽位" : "空槽为新游戏；选中已有槽将覆盖", 68, 68, { size: 9, color: '#b3a88d' });
    }

    const entries = slotEntries();
    Main.slotButtons = [];
    if (!entries.length) {
      if (global.UI) {
        UI.text(ctx, "暂无存档，Esc 返回标题。", 192, 116, { align: 'center', color: '#e8dcc4' });
        UI.text(ctx, "Esc 返回", 192, 190, { align: 'center', color: '#b3a88d', size: 9 });
      }
      return;
    }
    entries.forEach(function (entry, i) {
      const r = [68, 80 + i * 30, 248, 26];
      const sel = i === Main.slotIndex;
      const s = entry.summary;
      let line;
      if (s.occupied) {
        line = "槽" + (entry.slot + 1) + "  Lv." + s.level + "  G" + s.money +
          "  " + truncate(s.mapName || '', 9) + "  " + truncate(s.stageTitle || '', 11) +
          "  " + s.playSeconds + "s";
      } else {
        line = "槽" + (entry.slot + 1) + "  新游戏（空槽位）";
      }
      if (global.UI) {
        UI.button(ctx, r, UI.truncate(ctx, truncate(line, 34), 228, '9px sans-serif'), { selected: sel, size: 9 });
      }
      Main.slotButtons.push({ rect: r, index: i, slot: entry.slot });
    });
    if (global.UI) UI.text(ctx, "↑/↓ 选择 · 回车确认 · Esc 返回", 192, 190, { size: 9, align: 'center', color: '#b3a88d' });
  }

  function renderIntro(ctx) {
    if (!titleBg) titleBg = buildTitleBg();
    ctx.drawImage(titleBg, 0, 0);
    if (global.UI) UI.dim(ctx, 0.62);
    if (global.UI) {
      UI.panel(ctx, 32, 58, 320, 100, { title: '序幕' });
      const line = global.GAME_DATA.intro[Main.introIdx];
      const lines = UI.wrapText(ctx, line, 288, '10px sans-serif');
      lines.slice(0, 3).forEach(function (seg, i) {
        UI.text(ctx, seg, 48, 92 + i * 14, { size: 10, color: '#e8dcc4' });
      });
      UI.text(ctx, "空格 / 回车 继续 ▼", 192, 148, { size: 9, align: 'center', color: '#b3a88d' });
    }
  }

  /* ---------- 主循环 ---------- */

  let last = 0;
  function frame(ts) {
    const dt = Math.min(0.05, (ts - last) / 1000 || 0.016);
    last = ts;

    if (Main.scene === 'title') Main.titleTime += dt;
    if (global.Battle.active) global.Battle.update(dt);
    else if (Main.scene === 'world') global.World.update(dt);
    // 触屏方向键持续驱动；走既有 World.handleKey / Battle.handleKey 路径
    Touch.update();

    if (ctx) {
      // 每帧复位变换矩阵，避免任何场景的 translate/scale 泄漏到后续帧
      if (ctx.setTransform) ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, 384, 216);
      if (global.Battle.active) global.Battle.render(ctx);
      else if (Main.scene === 'world') global.World.render(ctx);
      else if (Main.scene === 'intro') renderIntro(ctx);
      else if (Main.scene === 'slots') renderSlots(ctx);
      else renderTitle(ctx);
    }

    requestAnimationFrame(frame);
  }

  // 调试直达：#world 直接进入地图，#battle 直接进入 Boss 战
  if (global.location && location.hash === '#world') {
    Main.state = global.SAVE.freshState();
    global.World.enter(Main.state);
    Main.scene = 'world';
  } else if (global.location && location.hash === '#battle') {
    Main.state = global.SAVE.freshState();
    global.World.enter(Main.state);
    Main.scene = 'world';
    global.World.startBattle(['boss']);
  }

  /* ---------- 全屏切换（G 键 / 按钮） ---------- */

  function fsElement() {
    if (typeof document === 'undefined') return null;
    return document.fullscreenElement || document.webkitFullscreenElement || null;
  }

  function applyFullscreenUi(active) {
    if (typeof document !== 'undefined' && document.body) document.body.classList.toggle('fs', !!active);
  }

  function toggleFullscreen() {
    if (typeof document === 'undefined') return;
    if (fsElement()) {
      if (document.exitFullscreen) document.exitFullscreen();
      else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
      return;
    }
    var el = document.documentElement;
    if (el.requestFullscreen) {
      var p = el.requestFullscreen();
      if (p && p.catch) p.catch(function () {});
    } else if (el.webkitRequestFullscreen) {
      el.webkitRequestFullscreen();
    }
  }

  document.addEventListener('fullscreenchange', function () { applyFullscreenUi(!!fsElement()); });
  document.addEventListener('webkitfullscreenchange', function () { applyFullscreenUi(!!fsElement()); });
  var fsBtn = document.getElementById('fs-btn');
  if (fsBtn) fsBtn.addEventListener('click', function (e) { e.stopPropagation(); toggleFullscreen(); });

  Touch.init();
  SPRITES.init();
  requestAnimationFrame(frame);
})(window);
