/* main.js — 入口、标题/开场、输入分发、音效与主循环 */
(function (global) {
  'use strict';

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  /* ---------- 音效：全部为程序化合成的原创短音，不使用任何原作音乐 ---------- */
  const Sound = {
    ac: null,
    ensure: function () {
      if (!this.ac) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) this.ac = new AC();
      }
      if (this.ac && this.ac.state === 'suspended') this.ac.resume();
    },
    tone: function (freq, dur, type, vol) {
      if (!this.ac) return;
      const o = this.ac.createOscillator(), g = this.ac.createGain();
      o.type = type || 'square'; o.frequency.value = freq;
      g.gain.setValueAtTime(vol || 0.12, this.ac.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, this.ac.currentTime + dur);
      o.connect(g); g.connect(this.ac.destination);
      o.start(); o.stop(this.ac.currentTime + dur);
    },
    hit: function () { this.tone(170, 0.09, 'square', 0.12); },
    heal: function () { this.tone(520, 0.12, 'triangle', 0.12); this.tone(660, 0.14, 'triangle', 0.1); },
    victory: function () { [440, 554, 659, 880].forEach(function (f, i) { setTimeout(function () { Sound.tone(f, 0.14, 'square', 0.1); }, i * 110); }); },
    flee: function () { this.tone(300, 0.12, 'sawtooth', 0.08); this.tone(220, 0.14, 'sawtooth', 0.08); },
    battleStart: function () { this.tone(220, 0.1, 'square', 0.1); setTimeout(function () { Sound.tone(330, 0.12, 'square', 0.1); }, 100); },
    // 战车相关：主炮低鸣炮击、装甲金属格挡、乘骑切换
    cannon: function () { this.tone(95, 0.16, 'sawtooth', 0.14); this.tone(150, 0.08, 'square', 0.08); },
    armor: function () { this.tone(320, 0.06, 'square', 0.1); this.tone(240, 0.05, 'square', 0.07); },
    mount: function () { this.tone(260, 0.08, 'triangle', 0.1); this.tone(340, 0.1, 'triangle', 0.09); }
  };
  global.Sound = Sound;

  const Main = {
    scene: 'title',       // title | intro | world
    titleIndex: 0,
    introIdx: 0,
    state: null,
    titleButtons: []
  };

  function startNew() {
    Main.state = global.SAVE.freshState();
    Main.scene = 'intro';
    Main.introIdx = 0;
  }

  function continueGame() {
    const s = global.SAVE.load();
    if (!s) return;
    Main.state = s;
    global.World.enter(s);
    Main.scene = 'world';
  }

  function finishIntro() {
    global.World.enter(Main.state);
    Main.scene = 'world';
  }

  /* ---------- 输入 ---------- */

  const titleChoices = function () {
    const arr = ["开始新的冒险"];
    if (global.SAVE.hasSave()) arr.push("继续冒险");
    arr.push("操作说明");
    return arr;
  };

  document.addEventListener('keydown', function (e) {
    Sound.ensure();
    let code = e.code;
    if (code === 'Space') code = ' ';
    const key = code;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();

    if (Main.scene === 'title') {
      const choices = titleChoices();
      if (key === 'ArrowUp' || key === 'KeyW') Main.titleIndex = (Main.titleIndex + choices.length - 1) % choices.length;
      else if (key === 'ArrowDown' || key === 'KeyS') Main.titleIndex = (Main.titleIndex + 1) % choices.length;
      else if (key === 'Enter' || key === ' ') pickTitle(choices[Main.titleIndex]);
      return;
    }
    if (Main.scene === 'intro') {
      if (key === 'Enter' || key === ' ' || key === 'Escape') {
        Main.introIdx += 1;
        if (Main.introIdx >= global.GAME_DATA.intro.length) finishIntro();
      }
      return;
    }
    if (global.Battle.active) { global.Battle.handleKey(key); return; }
    global.World.handleKey(key);
  });

  function pickTitle(label) {
    if (label === "开始新的冒险") startNew();
    else if (label === "继续冒险") continueGame();
    else showHelp();
  }

  let helpOpen = false;
  function showHelp() { helpOpen = !helpOpen; }

  canvas.addEventListener('click', function (e) {
    Sound.ensure();
    const rect = canvas.getBoundingClientRect();
    const x = (e.clientX - rect.left) * (canvas.width / rect.width);
    const y = (e.clientY - rect.top) * (canvas.height / rect.height);

    if (Main.scene === 'title') {
      for (const b of Main.titleButtons) {
        if (x >= b.rect[0] && x <= b.rect[0] + b.rect[2] && y >= b.rect[1] && y <= b.rect[1] + b.rect[3]) {
          pickTitle(b.label); return;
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
    global.World.click(x, y);
  });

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
      ctx.fillStyle = 'rgba(27,31,32,.95)'; ctx.fillRect(56, 92, 272, 112);
      ctx.strokeStyle = '#3d4647'; ctx.strokeRect(56, 92, 272, 112);
      ctx.fillStyle = '#e8dcc4'; ctx.font = '10px sans-serif';
      ctx.fillText("· 方向键 / WASD：移动", 72, 110);
      ctx.fillText("· 空格 / 回车：确认、对话推进", 72, 126);
      ctx.fillText("· Esc / M：菜单（状态 / 装备 / 道具 / 存档）", 72, 142);
      ctx.fillText("· E：乘骑 / 下车战车；V 标记车库，S 标记商店", 72, 158);
      ctx.fillText("· 车库修理 HP/装甲、换装武器、租用与切换底盘", 72, 174);
      ctx.fillText("· 商店购买武器 / 防具 / 战车武器；敌人集中攻击残血目标", 72, 190);
    }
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

    ctx.clearRect(0, 0, 384, 216);
    if (global.Battle.active) global.Battle.render(ctx);
    else if (Main.scene === 'world') global.World.render(ctx);
    else if (Main.scene === 'intro') renderIntro(ctx);
    else renderTitle(ctx);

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

  SPRITES.init();
  requestAnimationFrame(frame);
})(window);
