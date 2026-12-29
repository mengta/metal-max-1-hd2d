/* sprites.js — 原创像素精灵（程序化绘制，不使用任何原作图片） */
(function (global) {
  'use strict';

  function makeSprite(rows, palette) {
    const h = rows.length, w = rows[0].length;
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    for (let y = 0; y < h; y++) {
      const row = rows[y];
      for (let x = 0; x < row.length; x++) {
        const col = palette[row[x]];
        if (col) { g.fillStyle = col; g.fillRect(x, y, 1, 1); }
      }
    }
    return c;
  }

  const hunterPal = {
    H: '#8a4b2e', F: '#e6d3b3', E: '#1b1f20', C: '#c98d4b',
    D: '#8a4b2e', B: '#3c4a52', L: '#5e6b57', O: '#2b2620'
  };
  const hunterRows = [
    "....HHHH....",
    "...HHHHHH...",
    "...HFFFFH...",
    "...FEFFEF...",
    "...FFFFFF...",
    "....FFFF....",
    "..CCCCCCCC..",
    ".CCCCCCCCCC.",
    ".CCCDCCCDCC.",
    "..BBBBBBBB..",
    "..LLL..LLL..",
    "..LLL..LLL..",
    "..OOO..OOO..",
    "............"
  ];

  const dogPal = { D: '#8a6b4b', F: '#e6d3b3', E: '#1b1f20', L: '#5e6b57', O: '#2b2620' };
  const dogRows = [
    "..DD........",
    ".DDDD....DD.",
    ".DFFDFFFFDD.",
    ".DFEFFEFFFD.",
    "..FFFFFFFF..",
    "...DDDDDD...",
    "..LLL..LLL..",
    "..OO...OO..."
  ];

  // 战车精灵：车体 B / 暗部 D / 炮塔 T / 炮管 M / 履带 L / 轮 O（全部程序化原创像素）
  const tankPal = {
    B: '#5e6b57', D: '#3d463a', T: '#3c4a52', M: '#b3a88d', L: '#2b2620', O: '#1b1f20'
  };
  const tankRows = [
    "......TTTT......",
    ".....TTTTTT.....",
    ".....TTTTMMMM...",
    "....BBBBBBBBBB..",
    ".BBBBBBBBBBBBBBB",
    "BDBBBBBBBBBBBBBD",
    ".LLLLLLLLLLLLLLL",
    ".LOLLOLLOLLOLLOL",
    "................"
  ];

  // 敌人精灵：B 身体主色，D 暗部，L 高光/眼睛，M 金属色，E 眼
  const enemyDefs = {
    en_wolf: {
      pal: { B: '#7d7466', D: '#4a453c', L: '#e8dcc4', E: '#e89a4a' },
      rows: [
        "B..........B",
        "BB........BB",
        "BBB.BBBBB.BBB",
        "BBEBBBBBBEBB",
        ".BBBBBBBBBBB.",
        "..BDDDDDDDB..",
        "...B.B.B.B...",
        "...D.D.D.D..."
      ]
    },
    en_lizard: {
      pal: { B: '#5e6b57', D: '#3d463a', L: '#c98d4b', E: '#7fb7b8' },
      rows: [
        "....BBBB.....",
        "...BBBBBB....",
        "..BEBBBBEB...",
        ".BBBBBBBBBB..",
        ".BLBBBBBBLB..",
        "..BDBDBDB....",
        "...B....B....",
        "..D......D..."
      ]
    },
    en_ant: {
      pal: { B: '#3c4a52', D: '#222b30', L: '#b3a88d', E: '#e89a4a' },
      rows: [
        "....BB....",
        "...B..B...",
        "..BEBBEB..",
        ".BBBBBBBB.",
        "..BDDDB...",
        ".B.B..B.B.",
        ".D.D..D.D.",
        "..D....D.."
      ]
    },
    en_drone: {
      pal: { B: '#7fb7b8', D: '#3c4a52', L: '#e8dcc4', E: '#e89a4a', M: '#b3a88d' },
      rows: [
        "M..........M",
        ".M.BBBBBB.M.",
        "..BBBBBBBB..",
        "..BEBBBBEB..",
        "..BBBBBBBB..",
        "...BDDDB....",
        "....M.M.....",
        "....D.D....."
      ]
    },
    en_beetle: {
      pal: { B: '#6b5a3a', D: '#3d3423', L: '#c98d4b', E: '#e89a4a' },
      rows: [
        "....BBBB....",
        "..BBBBBBBB..",
        ".BBEBBBBEBB.",
        "BBBBBBBBBBBB",
        "BBDBBBBBBDBB",
        ".BDDBDDDB...",
        "..B..B..B...",
        "..D..D..D..."
      ]
    },
    en_robot: {
      pal: { B: '#8a4b2e', D: '#4a2a1b', L: '#b3a88d', E: '#7fb7b8', M: '#3c4a52' },
      rows: [
        "..MMMMMMMM..",
        ".MBBBBBBBBM.",
        ".MBEBBBBEBM.",
        ".MBBBBBBBBM.",
        "..MBDDDBM...",
        ".M.BBBBB.M..",
        "M..B...B..M.",
        "M..D...D..M."
      ]
    },
    en_cutter: {
      pal: { B: '#6b5a3a', D: '#3d3423', L: '#c98d4b', E: '#7fb7b8', M: '#b3a88d' },
      rows: [
        "....MMMM....",
        "..MBBBBBBM..",
        ".MBEBBBBEBM.",
        ".MBBBBBBBBM.",
        "M.BBDDDBB.M.",
        "M..BBBBB..M.",
        "M..B...B..M.",
        "M..D...D..M."
      ]
    },
    en_boss: {
      pal: { B: '#5e6b57', D: '#2d3435', L: '#c98d4b', E: '#e89a4a', M: '#3c4a52', R: '#8a4b2e' },
      rows: [
        "......MMMMMM......",
        "....MMBBBBBBMM....",
        "...MBBBBBBBBBBM...",
        "..MBEBBBBBBEBBM...",
        "..MBBBBBBBBBBBM...",
        ".RMBBDDDDDDBBMR...",
        ".R.MBBBBBBBBM.R...",
        "...MBBBMMBBBBM....",
        "...MBB.MM.BBBM....",
        "...MM...M...MM....",
        "..D.D.......D.D..."
      ]
    }
  };

  const cache = {};
  function build() {
    cache.hunter = makeSprite(hunterRows, hunterPal);
    cache.dog = makeSprite(dogRows, dogPal);
    cache.tank = makeSprite(tankRows, tankPal);
    Object.keys(enemyDefs).forEach(function (name) {
      const d = enemyDefs[name];
      cache[name] = makeSprite(d.rows, d.pal);
    });
  }

  function draw(ctx, sprite, x, y, scale, flip) {
    if (!sprite) return;
    const w = sprite.width * scale, h = sprite.height * scale;
    ctx.save();
    if (flip) {
      ctx.translate(x + w, y);
      ctx.scale(-1, 1);
      ctx.drawImage(sprite, 0, 0, w, h);
    } else {
      ctx.drawImage(sprite, x, y, w, h);
    }
    ctx.restore();
  }

  global.SPRITES = {
    init: build,
    get: function (name) { return cache[name] || null; },
    draw: draw
  };
})(window);
