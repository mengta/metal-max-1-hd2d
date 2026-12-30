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

  /* ---------- 渲染 ---------- */

  function renderTitle(ctx) {
    ctx.fillStyle = '#1b1f20'; ctx.fillRect(0, 0, 384, 216);
    // 落日
    ctx.fillStyle = '#e89a4a';
    ctx.beginPath(); ctx.arc(192, 78, 34, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#1b1f20';
    ctx.beginPath(); ctx.arc(192, 86, 30, 0, Math.PI); ctx.fill();
    // 地面
    ctx.fillStyle = '#3d3423'; ctx.fillRect(0, 150, 384, 66);
    ctx.fillStyle = '#5a4630'; ctx.fillRect(0, 150, 384, 6);
    // 像素战车剪影
    ctx.fillStyle = '#5e6b57';
    ctx.fillRect(150, 128, 84, 18);
    ctx.fillStyle = '#3c4a52';
    ctx.fillRect(176, 116, 30, 12);
    ctx.fillRect(206, 119, 34, 4);
    ctx.fillStyle = '#2d3435';
    ctx.fillRect(156, 146, 14, 10); ctx.fillRect(214, 146, 14, 10);

    ctx.fillStyle = '#c98d4b'; ctx.font = 'bold 20px sans-serif';
    ctx.fillText("废土赏金猎人", 128, 52);
    ctx.fillStyle = '#b3a88d'; ctx.font = '10px sans-serif';
    ctx.fillText("HD-2D 风格 · 可玩原型 Demo（原创素材）", 116, 70);

    const choices = titleChoices();
    Main.titleButtons = [];
    choices.forEach(function (label, i) {
      const r = [132, 112 + i * 28, 120, 22];
      const sel = i === Main.titleIndex;
      ctx.fillStyle = sel ? '#c98d4b' : '#2d3435';
      ctx.fillRect(r[0], r[1], r[2], r[3]);
      ctx.strokeStyle = '#3d4647'; ctx.strokeRect(r[0], r[1], r[2], r[3]);
      ctx.fillStyle = sel ? '#1b1f20' : '#e8dcc4';
      ctx.fillText(label, r[0] + 12, r[1] + 15);
      Main.titleButtons.push({ rect: r, label: label });
    });

    if (helpOpen) {
      ctx.fillStyle = 'rgba(27,31,32,.95)'; ctx.fillRect(56, 86, 272, 124);
      ctx.strokeStyle = '#3d4647'; ctx.strokeRect(56, 86, 272, 124);
      ctx.fillStyle = '#e8dcc4'; ctx.font = '10px sans-serif';
      ctx.fillText("· 方向键 / WASD：移动", 72, 110);
      ctx.fillText("· 空格 / 回车：确认、对话推进", 72, 126);
      ctx.fillText("· Esc / M：菜单（状态 / 装备 / 道具 / 存档）", 72, 142);
      ctx.fillText("· E：乘骑 / 下车战车；V 车库，S 商店；站在 NPC 旁回车对话", 72, 158);
      ctx.fillText("· 车库修理、换装武器、改装引擎 / 装甲 / 耐久 / SE 槽 / 火控、租用底盘", 72, 174);
      ctx.fillText("· 商店购买武器 / 防具 / 战车武器；敌人集中攻击残血目标", 72, 190);
      ctx.fillText("· 战斗指令：攻击 / 技能 / 防御 / 道具 / 逃跑；防御减伤，技能有冷却", 72, 206);
    }
  }

  function renderSlots(ctx) {
    ctx.fillStyle = '#1b1f20'; ctx.fillRect(0, 0, 384, 216);
    ctx.fillStyle = '#c98d4b'; ctx.font = 'bold 16px sans-serif';
    ctx.fillText(Main.slotMode === 'continue' ? "继续冒险 · 选择存档" : "开始新的冒险 · 选择存档", 92, 56);
    ctx.fillStyle = '#b3a88d'; ctx.font = '10px sans-serif';
    ctx.fillText(Main.slotMode === 'continue' ? "仅列出已有进度的槽位" : "空槽为新游戏；选中已有槽将覆盖", 92, 74);

    const entries = slotEntries();
    Main.slotButtons = [];
    if (!entries.length) {
      ctx.fillStyle = '#e8dcc4'; ctx.fillText("暂无存档，Esc 返回标题。", 112, 116);
      return;
    }
    entries.forEach(function (entry, i) {
      const r = [72, 92 + i * 30, 240, 26];
      const sel = i === Main.slotIndex;
      const s = entry.summary;
      ctx.fillStyle = sel ? '#c98d4b' : '#2d3435';
      ctx.fillRect(r[0], r[1], r[2], r[3]);
      ctx.strokeStyle = '#3d4647'; ctx.strokeRect(r[0], r[1], r[2], r[3]);
      ctx.fillStyle = sel ? '#1b1f20' : '#e8dcc4';
      let line;
      if (s.occupied) {
        line = "槽" + (entry.slot + 1) + "  Lv." + s.level + "  G" + s.money +
          "  " + truncate(s.mapName || '', 9) + "  " + truncate(s.stageTitle || '', 11) +
          "  " + s.playSeconds + "s";
      } else {
        line = "槽" + (entry.slot + 1) + "  新游戏（空槽位）";
      }
      ctx.font = '10px sans-serif';
      ctx.fillText(truncate(line, 34), r[0] + 10, r[1] + 17);
      Main.slotButtons.push({ rect: r, index: i, slot: entry.slot });
    });
    ctx.fillStyle = '#b3a88d'; ctx.font = '10px sans-serif';
    ctx.fillText("↑/↓ 选择 · 回车确认 · Esc 返回", 104, 196);
  }

  function renderIntro(ctx) {
    ctx.fillStyle = '#1b1f20'; ctx.fillRect(0, 0, 384, 216);
    ctx.fillStyle = '#242a2b'; ctx.fillRect(32, 60, 320, 100);
    ctx.strokeStyle = '#3d4647'; ctx.strokeRect(32, 60, 320, 100);
    ctx.fillStyle = '#e8dcc4'; ctx.font = '11px sans-serif';
    const line = global.GAME_DATA.intro[Main.introIdx];
    ctx.fillText(line, 52, 108);
    ctx.fillStyle = '#b3a88d'; ctx.font = '10px sans-serif';
    ctx.fillText("空格 / 回车 继续 ▼", 140, 140);
  }

  /* ---------- 主循环 ---------- */

  let last = 0;
  function frame(ts) {
    const dt = Math.min(0.05, (ts - last) / 1000 || 0.016);
    last = ts;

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

  Touch.init();
  SPRITES.init();
  requestAnimationFrame(frame);
})(window);
