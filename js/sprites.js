/* sprites.js — 原创像素精灵（程序化绘制，不使用任何原作图片）
 *
 * 第二轮：主角 / 猎犬 / 战车重绘为多色阶像素精灵，并生成 1px 深色描边版本，
 * 保持像素硬边（非模糊），用于提高在沙地/城镇背景上的轮廓辨识度。
 * 敌方精灵保持原样，留待第三轮战斗视觉升级统一处理。
 */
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

  // 在精灵四周补 1px 深色描边：输出画布尺寸为 (w+2) × (h+2)，原图偏移 (1,1)
  function withOutline(src, color) {
    const w = src.width + 2, h = src.height + 2;
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    const sd = src.getContext('2d').getImageData(0, 0, src.width, src.height).data;
    function alphaAt(x, y) {
      if (x < 0 || y < 0 || x >= src.width || y >= src.height) return 0;
      return sd[(y * src.width + x) * 4 + 3];
    }
    g.fillStyle = color;
    for (let y = -1; y <= src.height; y++) {
      for (let x = -1; x <= src.width; x++) {
        if (alphaAt(x, y) > 0) continue;
        let near = false;
        for (let dy = -1; dy <= 1 && !near; dy++) {
          for (let dx = -1; dx <= 1 && !near; dx++) {
            if (dx === 0 && dy === 0) continue;
            if (alphaAt(x + dx, y + dy) > 0) near = true;
          }
        }
        if (near) g.fillRect(x + 1, y + 1, 1, 1);
      }
    }
    g.drawImage(src, 1, 1);
    return c;
  }

  /* ---------- 主角：12×14 基准 + 1px 描边 => 14×16 ---------- */
  const hunterPal = {
    H: '#8a4b2e', F: '#e6d3b3', E: '#1b1f20', C: '#c98d4b', c: '#e6ae62',
    D: '#8a4b2e', B: '#3c4a52', L: '#5e6b57', O: '#2b2620'
  };
  const hunterRows = [
    "....HHHH....",
    "...HHHHHH...",
    "..HHFFFFHH..",
    "..HFEFFEFH..",
    "...FFFFFF...",
    "....FFFF....",
    "..CCCCCCCC..",
    ".CCCCCCCCCC.",
    ".CcCDCCCDcC.",
    "..BBBBBBBB..",
    "..LLL..LLL..",
    "..LLL..LLL..",
    "..OOO..OOO..",
    "............"
  ];

  /* ---------- 猎犬：12×8 基准 + 1px 描边 => 14×10 ---------- */
  const dogPal = { D: '#8a6b4b', G: '#b08a62', F: '#e6d3b3', E: '#1b1f20', L: '#5e6b57', O: '#2b2620' };
  const dogRows = [
    "..DD........",
    ".DDDD....DD.",
    ".DFFDFFFFDD.",
    ".DFEFFEFFFD.",
    "..GGGGGGGG..",
    "...DDDDDD...",
    "..LLL..LLL..",
    "..OO...OO..."
  ];

  /* ---------- 战车：22×14 基准 + 1px 描边 => 24×16 ----------
   * 车体装甲 M/L/H 三阶 + 高光 ; 履带 T/R/W ; 炮塔 A/B 钢青 ; 主炮 C/c + 炮口制退器 E ;
   * 副炮 X（锈褐短管，位于炮塔顶部，与主炮形成明确区分）
   */
  const tankPal = {
    A: '#4f6068', B: '#7a8d95', X: '#b06a3e',
    c: '#6b7f86', C: '#3a474e', E: '#c9b089',
    M: '#5e6b57', L: '#7f8f77', H: '#3f4a3f', D: '#262d28',
    T: '#21261f', R: '#4a5447', W: '#6d7a6b'
  };
  const tankRows = [
    ".......AAAXXXXXX......",
    "......BAAAAAAB........",
    ".....BAAAAAAAABccCCEEE",
    ".....BAAMMMMAABCCCCEEE",
    "...HHHMMMMMMMMMMHHH...",
    "..DLLMMMMMMMMMMMMLLD..",
    ".DMMLLMMMMMMMMLLMMMMD.",
    "DMMMMMLLMMMMMMLLMMMMMD",
    ".DHHHHHHHHHHHHHHHHHHD.",
    "..DDDDDDDDDDDDDDDDDD..",
    ".TTTTTTTTTTTTTTTTTTTT.",
    ".TRRWTRRWTRRWTRRWTRRW.",
    ".TWRRTWRRTWRRTWRRTWRR.",
    "..TTTTTTTTTTTTTTTTTT.."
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

  const OUTLINE = '#1a1510';
  const cache = {};
  function build() {
    cache.hunter = withOutline(makeSprite(hunterRows, hunterPal), OUTLINE);
    cache.dog = withOutline(makeSprite(dogRows, dogPal), OUTLINE);
    cache.tank = withOutline(makeSprite(tankRows, tankPal), OUTLINE);
    Object.keys(enemyDefs).forEach(function (name) {
      const d = enemyDefs[name];
      cache[name] = withOutline(makeSprite(d.rows, d.pal), OUTLINE);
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
    draw: draw,
    outline: OUTLINE
  };
})(window);
