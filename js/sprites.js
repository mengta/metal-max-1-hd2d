// sprites.js — 原创像素精灵：字符矩阵 + 调色板，运行时绘制并缓存
(function (global) {
  'use strict';

  const PALETTE = {
    '.': null,
    'k': '#1b1f20',   // 描边 / 黑
    'K': '#2a2018',   // 深棕描边
    's': '#c98d5a',   // 肤色
    'S': '#8a5a38',   // 阴影肤色
    'h': '#5a3a24',   // 头发
    'H': '#33231a',   // 深发
    'c': '#6e7b58',   // 外套
    'C': '#46523e',   // 外套暗部
    'b': '#3d4a5c',   // 裤子
    'B': '#27313e',   // 裤暗
    'l': '#8a6a3e',   // 皮革
    'L': '#5c4528',   // 皮革暗
    'w': '#d8cbb6',   // 白 / 牙
    'W': '#8f8676',   // 灰
    'm': '#7a8288',   // 金属灰
    'M': '#4b5359',   // 金属暗
    'r': '#b3402f',   // 红
    'R': '#7a2b22',   // 暗红
    'y': '#e8b84a',   // 黄
    'Y': '#a87c2a',   // 暗黄
    'g': '#6f9a52',   // 绿
    'G': '#476b36',   // 暗绿
    'p': '#9a6bb0',   // 紫
    'P': '#67457a',   // 暗紫
    'o': '#e08a3c',   // 橙
    'O': '#9c5424',   // 暗橙
    't': '#8a5a33',   // 棕
    'T': '#5e3c21',   // 暗棕
    'i': '#7fb7b8',   // 青蓝
    'I': '#3d7478',   // 暗青
    'e': '#ffd257',   // 眼 / 高光
    'E': '#e85a4a',   // 强调红
    'd': '#241a14'    // 深色细节
  };

  // 每个矩阵 16×16（角色）；战车 24×16 / 32×18
  const SPRITES = {};

  function def(id, rows) {
    const h = rows.length;
    const w = rows[0].length;
    SPRITES[id] = { id, rows, w, h, cache: null, flashCache: null, tintCache: {} };
  }

  /* ---------- 猎人：帽子 + 红围巾 + 绿外套 + 枪 ---------- */
  def('hunter', [
    "....hhhhhhhh....",
    "...hhhhhhhhhh...",
    "...HHHHHHHHHH...",
    "....ssssssss....",
    "....sessssses....",
    "....ssssssss....",
    ".....sSSSSs.....",
    "...rrrRRRrrr...",
    "..cccccccccccc..",
    "..cCcccccccccC..",
    "..cccccmmmmm....",
    "..cccccmmmmm....",
    "...bbb..bb......",
    "...bbb..bbb......",
    "...LLL..LLL......",
    "................"
  ]);

  /* ---------- 猎犬：棕白 ---------- */
  def('dog', [
    "................",
    "................",
    ".....TT.....TT...",
    "....TTT....TTT..",
    "....TwwTTTTwwT..",
    "....TweTTTTeT..",
    "....TwwTTTTwwT..",
    ".....TwwwwwwT.....",
    "...TTTwwwwwwTTT...",
    "..TTTTwwwwwwwwTT..",
    "..TwwwwwwwwwwwwT..",
    "...TwwwwwwwwwwT...",
    "...TT..TT..TT.....",
    "...TT..TT..TT.....",
    "................",
    "................"
  ]);

  /* ---------- 战车通用底盘（24×16）：履带 + 车体 + 炮塔，参数化主色 ---------- */
  function tankRows(body, dark, track, turret, accent) {
    return [
      "........................",
      ".........." + turret + "" + turret + "..........",
      "........." + turret + turret + turret + "...........",
      "........" + turret + turret + turret + turret + ".........",
      "......" + body + body + body + body + body + body + body + body + body + body + "......",
      "...." + body + body + body + body + body + body + body + body + body + body + body + body + body + body + "....",
      "..." + body + body + body + body + body + body + body + body + body + body + body + body + body + body + body + body + "...",
      "..." + dark + dark + dark + dark + dark + dark + dark + dark + dark + dark + dark + dark + dark + dark + dark + dark + "...",
      ".." + track + track + track + track + track + track + track + track + track + track + track + track + track + track + track + track + track + track + "..",
      "..TWTWTWTWTWTWTWTWTWTWTW..",
      "..TWTWTWTWTWTWTWTWTWTWTW..",
      ".." + track + track + track + track + track + track + track + track + track + track + track + track + track + track + track + track + track + track + "..",
      "..." + dark + dark + dark + dark + dark + dark + dark + dark + dark + dark + dark + dark + dark + dark + dark + dark + "...",
      "........................",
      "........................",
      "........................"
    ];
  }

  // 让矩阵宽度严格为 24：上面手写的履带行可能因字符数不齐，运行时按行补齐/裁切
  function normalizeRows(rows, w) {
    return rows.map(function (r) {
      if (r.length < w) return r + new Array(w - r.length + 1).join('.');
      return r.slice(0, w);
    });
  }

  def('tank_buggy', normalizeRows(tankRows('o', 'O', 'T', 'Y', 'e'), 24));
  def('tank_scrapper', normalizeRows(tankRows('m', 'M', 'T', 'y', 'e'), 24));
  def('tank_iron', normalizeRows(tankRows('g', 'G', 'T', 'Y', 'e'), 24));
  def('tank_legend', normalizeRows(tankRows('r', 'R', 'T', 'y', 'e'), 24));

  // 特殊战车：沙漠之舟（32×18）
  def('tank_desert', [
    "................................",
    "................yyyy............",
    "...............yyyyyy...........",
    "..............yyyyyyyy..........",
    ".....oooooooooooooooooooooo.....",
    "...oooooooooooooooooooooooooo...",
    "..ooooooOOOOOOOOOOOOOOOOoooooo..",
    "..oOOOooooooooooooooooooooOOOo..",
    "..TWTWTWTWTWTWTWTWTWTWTWTWTWTW..",
    "..TWTWTWTWTWTWTWTWTWTWTWTWTWTW..",
    "..TWTWTWTWTWTWTWTWTWTWTWTWTWTW..",
    "..TTTTTTTTTTTTTTTTTTTTTTTTTTTT..",
    "...TTTTTTTTTTTTTTTTTTTTTTTTTT...",
    "................................",
    "................................",
    "................................",
    "................................",
    "................................"
  ]);

  /* ---------- 敌人 ---------- */
  def('wolf', [
    "................",
    "................",
    "...TT......TT...",
    "...TTT....TTT..",
    "....TwwwwwwT...",
    "....TwewwweT...",
    "....TwwwwwwT...",
    ".....TwwwwT.....",
    "...TTTwwwwwwTTT...",
    "..TTwwwwwwwwwwTT..",
    "..TwwwwwwwwwwwwT..",
    "...TwwwwwwwwwwT...",
    "...TT.TT..TT.TT...",
    "................",
    "................",
    "................"
  ]);

  def('bandit', [
    "....hhhhhhhh....",
    "...hhhhhhhhhh...",
    "...HHHHHHHHHH...",
    "....ssssssss....",
    "....seesseess....",
    "....ssssssss....",
    ".....sSSSSs.....",
    "...rrrrrrrrrr...",
    "..rrrrrrrrrrrr..",
    "..rrrRRRRRRrr..",
    "..rrrrrrrrrrrr..",
    "...bbb..bbb.....",
    "...bbb..bbb......",
    "...LLL..LLL......",
    "................",
    "................"
  ]);

  def('scorpion', [
    "................",
    "..........y......",
    ".........yyy.....",
    "........yyyy......",
    "..o...yyyyy......",
    "..oo..oooooooo...",
    ".oooooOOOOOOOOoo..",
    ".oooooooooooooo...",
    "..oOooooooOOo....",
    "...oOooooOOo.....",
    "...o.o.o.o.o.....",
    "................",
    "................",
    "................",
    "................",
    "................"
  ]);

  def('robot', [
    "................",
    "....MMMMMMMM....",
    "....MeMMMMeM....",
    "....MMMMMMMM....",
    "....MEEEEEEM....",
    "...MMMMMMMMMM...",
    "..MMMYYYYYYMMM..",
    "..MMMYyyyyyYMMM..",
    "..MMMYYYYYYMMM..",
    "...MMMMMMMMMM...",
    "...MM.MMMM.MM...",
    "...MM.MMMM.MM...",
    "...MM..MM..MM...",
    "...MM..MM..MM...",
    "................",
    "................"
  ]);

  def('boss_iron', [
    "............kkkkkkkk............",
    "..........kkkkkkkkkkkk..........",
    ".........kkYYYYYYYYYYkk.........",
    "........kkYYYYYYYYYYYYkk........",
    ".....kkkkkkkkkkkkkkkkkkkk.....",
    "....kMMMMMMMMMMMMMMMMMMMMk....",
    "...kMMMMMMMMMMMMMMMMMMMMMMk...",
    "...kMMEEMMMMMMMMMMMEEMMMMMk...",
    "...kMMMMMMMMMMMMMMMMMMMMMMk...",
    "....kMMMMMMEEEEEEEMMMMMMMk....",
    "....kMMMMMEEEEEEEEMMMMMMk....",
    "...kMMMMMMMMMMMMMMMMMMMMMMk...",
    "...kMMMMMMMMMMMMMMMMMMMMMMk...",
    "....kMMMMMMMMMMMMMMMMMMk....",
    "....kkkkkkkkkkkkkkkkkkkk....",
    "................",
    "................",
    "................",
    "................",
    "................",
    "................",
    "................",
    "................"
  ]);

  def('boss_warlord', [
    "......RRRRRRRR......",
    "....RRRRRRRRRRRR....",
    "...RRRYYYYYYRRRR...",
    "...RRYeYYYYeYRRR...",
    "...RRRYYYYYYRRRR...",
    "....RRRRRRRRRRRR....",
    "..RRRRRRRRRRRRRRRR..",
    ".RRRrrrrrrrrrrrrrrRRR.",
    ".RRrrrrrrrrrrrrrrrrRR.",
    "..RrrrrrrrrrrrrrrrrR..",
    "..RrrrRRRRRRRRrrrR..",
    "..RrrRRRYYYYRRRrrR..",
    "...RRRRRRRRRRRRRR...",
    "...RRR....RR....RRR...",
    "...RRR....RR....RRR...",
    "................",
    "................",
    "................",
    "................"
  ]);

  /* ---------- NPC / 商店 ---------- */
  def('npc_elder', [
    "....hhhhhhhh....",
    "...hhhhhhhhhh...",
    "....ssssssss....",
    "....seesseess....",
    "....ssssssss....",
    ".....sSSSSs.....",
    "...wwwwwwwwww...",
    "..wwwwwwwwwwww..",
    "..wwcCccccCww..",
    "..wwccccccccww..",
    "...ccc..ccc......",
    "...bbb..bbb......",
    "...LLL..LLL......",
    "................"
  ]);
  def('npc_shop', [
    "....hhhhhhhh....",
    "...hhhhhhhhhh...",
    "....ssssssss....",
    "....seesseess....",
    "....ssssssss....",
    ".....sSSSSs.....",
    "...yyyyyyyyyy...",
    "..yyyyyyyyyyyy..",
    "..yycCccccCyy..",
    "..yyccccccccyy..",
    "...bbb..bbb......",
    "...bbb..bbb......",
    "...LLL..LLL......",
    "................"
  ]);

  function tintedCanvas(sprite, color) {
    if (sprite.tintCache[color]) return sprite.tintCache[color];
    const c = document.createElement('canvas');
    c.width = sprite.w; c.height = sprite.h;
    const g = c.getContext('2d');
    g.drawImage(SPRITES.get(sprite.id), 0, 0);
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = color;
    g.fillRect(0, 0, sprite.w, sprite.h);
    sprite.tintCache[color] = c;
    return c;
  }

  function render(sprite) {
    if (sprite.cache) return sprite.cache;
    const c = document.createElement('canvas');
    c.width = sprite.w; c.height = sprite.h;
    const g = c.getContext('2d');
    for (let y = 0; y < sprite.h; y++) {
      const row = sprite.rows[y];
      for (let x = 0; x < sprite.w; x++) {
        const ch = row[x];
        const col = PALETTE[ch];
        if (col) { g.fillStyle = col; g.fillRect(x, y, 1, 1); }
      }
    }
    sprite.cache = c;
    return c;
  }

  global.SPRITES = {
    def: def,
    get: function (id) { return SPRITES[id]; },
    forTank: function (chassisId) { return SPRITES['tank_' + chassisId] || SPRITES.tank_buggy; },
    tint: function (sprite, color) { return tintedCanvas(sprite, color); },
    draw: function (ctx, spriteOrId, x, y, scale, flip) {
      const sp = typeof spriteOrId === 'string' ? SPRITES[spriteOrId] : spriteOrId;
      if (!sp) return;
      const img = render(sp);
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      if (flip) {
        ctx.translate(Math.round(x) + sp.w * scale, Math.round(y));
        ctx.scale(-1, 1);
        ctx.drawImage(img, 0, 0, sp.w * scale, sp.h * scale);
      } else {
        ctx.drawImage(img, Math.round(x), Math.round(y), sp.w * scale, sp.h * scale);
      }
      ctx.restore();
    },
    width: function (id) { const s = SPRITES[id]; return s ? s.w : 0; },
    height: function (id) { const s = SPRITES[id]; return s ? s.h : 0; }
  };
})(window);
