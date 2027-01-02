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

  /* ---------- 主角：12×14 基准 + 1px 描边 => 14×16 ----------
   * 外套三阶明暗（c 高光肩带 / C 主体 / d 暗部：臂内外缘、衣领开襟、下摆），
   * 手臂与躯干以 1px 暗线分离，面部鼻影/嘴影，头发高光。光源“上方偏左”。 */
  const hunterPal = {
    H: '#8a4b2e', h: '#9c5c36', F: '#e6d3b3', f: '#d0b48f', E: '#1b1f20',
    C: '#c98d4b', c: '#e6ae62', d: '#a06a32', D: '#744428',
    B: '#3c4a52', L: '#5e6b57', O: '#2b2620'
  };
  const hunterRows = [
    "...HHHHHH...",
    "..HhhhhhHH..",
    "..HFFFFFFH..",
    "..HFEFFEFH..",
    "...FFfFFF...",
    "....FFfF....",
    "..cCCCCCCc..",
    ".dCdCddCdCd.",
    ".dCcDCCDCCd.",
    ".dddddddddd.",
    "..BBBBBBBB..",
    "..LLL..LLL..",
    "..LLL..LLL..",
    "..OOO..OOO.."
  ];
  /* 步行第二帧：左脚抬起（靴上提一像素），右脚落地——替代整体 1px 抖动 */

  /* ---------- 猎犬：12×8 基准 + 1px 描边 => 14×10 ----------
   * 四肢与躯干分离（留 1px 空隙），背部毛色断点，耳内层/尾尖高光。 */
  const dogPal = { D: '#8a6b4b', G: '#b08a62', F: '#e6d3b3', E: '#1b1f20', g: '#c9a87c', d: '#6e5434', O: '#2b2620' };
  const dogRows = [
    ".DD.........",
    ".DDD....gD..",
    ".DGFFDFFFDD.",
    ".DFEFFEFFFD.",
    "..GGGGdGGG..",
    "...DDDDDD...",
    "..DD....DD..",
    "..OO....OO.."
  ];
  /* 猎犬行走第二帧：左前腿抬起 1px（靴面上提、原靴位露出地面），与静止帧交替 */
  const dogStepRows = dogRows.slice();
  dogStepRows[6] = "..DO....DD..";
  dogStepRows[7] = "...D....OO..";

  /* ---------- 战车：24×16 基准 + 1px 描边 => 26×18 ----------
   * 三种底盘独立像素：统一“上方偏左”主光源，装甲板亮/中/暗三阶 + 分缝铆钉，
   * 负重轮 2×2（高光/胎面/暗毂），履带节距错位纹理，锈迹沿焊缝与下缘分布。
   * scout：橄榄圆塔 + 塔顶机枪 + 天线 + 细长主炮（2px 炮管 + 炮口制退器）
   */
  const tankScoutPal = {
    n: '#23292b', A: '#8b9c89', B: '#64756a', C: '#45544a', K: '#55645a',
    L: '#84947a', M: '#5e6b57', H: '#3d483e', D: '#232a25',
    G: '#454f52', g: '#6b7679', E: '#c2a271', X: '#9c5c36', x: '#744428',
    S: '#333b3e',
    T: '#2a2f28', R: '#454e44', W: '#4d5750', U: '#5f6b61', V: '#262c25',
    F: '#333d36', r: '#2a322c', P: '#3a4144', p: '#22282a', w: '#3a453c', o: '#2c3329'
  };
  const tankScoutRows = [
    "...................n....",
    "........ABKBBBBBA.Sn....",
    ".......KABBBBBBBAgGGGEE.",
    ".......CBBCBBBBBCgGGGEE.",
    "......DHCCCCCCCCHD......",
    ".....DMLLLLLLLLLLMD.....",
    ".....DPpMMMMMMMMMMD.....",
    ".....DMwwMMMMMMxxXD.....",
    ".....DHHHHHHHHHHHHD.....",
    "....FFDDDDDDDDDDDDFF....",
    "....TTTTTTTTTTTTTTTT....",
    "....TWWTWWTWWTWWTWWT....",
    "....TWVTWVTWVTWVTWVT....",
    "....TRRRRRRRRRRRRRRT....",
    "....TTTTTTTTTTTTTTTT....",
    "....TDDDDDDDDDDDDDDT...."
  ];

  /* guard：钢蓝方塔 + 指挥舱盖 + 探照灯 + 侧裙板 + 双排气 + 3px 粗炮大型制退器 */
  const tankGuardPal = {
    K: '#6e7d88', A: '#8fa0ac', B: '#6e7f8c', C: '#4b5a66',
    L: '#93a1ab', M: '#5f6f7c', H: '#3c4954', D: '#232c33',
    G: '#3d4750', g: '#5f6d77', E: '#b7a488', X: '#8a5a3a', x: '#6e4529',
    Y: '#ffd98c',
    T: '#2a3036', R: '#434d55', W: '#4d5860', U: '#5f6c76', V: '#262e35',
    F: '#46545e', r: '#2e3841', P: '#3a4247', p: '#232a2e', w: '#43525c', o: '#2b3238'
  };
  const tankGuardRows = [
    "........KKKK............",
    "......AABBBBBBBBBBYA....",
    ".....DBBBBBBBBBBBBCGGEEE",
    ".....DBBBBBBBBBBBBCGGgEE",
    ".....DCCBBBBBBBBCCCGGEEE",
    "....DHLLLLLLLLLLLLHD....",
    "....DPpMrMMMMMrMPpXD....",
    "....DMwwMMMMMMMMwwXD....",
    "....DHHHHHHHHHHHHHHHD...",
    "....FFrFFrFFrFFrFFrF....",
    "....DFFFFFFFFFFFFFFFD...",
    "....RUWRUWRUWRUWRUWR....",
    "....RWVRWVRWVRWVRWVR....",
    "....TRRRRRRRRRRRRRRT....",
    "....TTTTTTTTTTTTTTTT....",
    "....TDDDDDDDDDDDDDDT...."
  ];

  /* scrapper：废土拼装车：锈色/橄榄混色补丁装甲 + 铆接补板 + 后货架 + 短炮（无副炮） */
  const tankScrapperPal = {
    A: '#a3805c', B: '#836545', C: '#6e5439',
    L: '#7f8f77', M: '#5e6b57', H: '#3d483e', D: '#26221c',
    G: '#4a4038', g: '#6b5f52', E: '#9a8a6a',
    X: '#a05f38', x: '#744428',
    T: '#2e2a23', R: '#4a4437', W: '#544c40', U: '#665c4c', V: '#2a251e',
    F: '#4a4238', r: '#3a352e', w: '#4e463c', o: '#2c2721'
  };
  const tankScrapperRows = [
    "...FF...................",
    "..FFFF..ABBBBA..........",
    "....xDABBBBBBAxDgGGGEE..",
    "....xDBBBBBBBBDxgGGGE...",
    "...DALLMMMMMMMLLAXD.....",
    "...DXxLrMMMMMrMxxXD.....",
    "...DMLMMMMXxMMMMLXD.....",
    "...DMwwMMMMMMMMwoXD.....",
    "...DHHHHHHHHHHHHHHD.....",
    "..FFDDDDDDDDDDDDDDFF....",
    "..TTTTTTTTTTTTTTTTTT....",
    "..TWWTWWTWWTWWTWWTW.....",
    "..TWVTWVTWVTWVTWTV.....",
    "..TRRRRRRRRRRRRRRRRT....",
    "..TTTTTTTTTTTTTTTTTT....",
    "..TDDDDDDDDDDDDDDDDT...."
  ];

  // 敌人精灵：B 身体主色，D 暗部，L 高光/眼睛，M 金属色，E 眼
  const enemyDefs = {
    en_wolf: {
      pal: { B: '#7d7466', D: '#4a453c', L: '#e8dcc4', E: '#e89a4a' },
      rows: [
        "B..........B.",
        "BB........BB.",
        "BBB.BBBBB.BBB",
        "BBEBBBBBBEBB.",
        ".BBBBBBBBBBB.",
        "..BDDDDDDDB..",
        "...B.B.B...",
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
        "....BB...L.",
        "...B..B..L.",
        "..BEBBEBB..",
        ".BBBDBBBB..",
        ".BBBDBBB...",
        "..BDDDB....",
        ".B.B..B.B..",
        ".D.D..D.D.."
      ]
    },
    en_drone: {
      pal: { B: '#7fb7b8', D: '#3c4a52', L: '#e8dcc4', E: '#e89a4a', M: '#b3a88d' },
      rows: [
        ".MMMMMMMMMM.",
        ".....MM.....",
        ".MBBBBBBBBM.",
        ".MBEBBEBBM..",
        ".MBBDDDBBM..",
        "..BBBBBBB...",
        "..M..MM..M..",
        "..D..DD..D.."
      ]
    },
    en_beetle: {
      pal: { B: '#6b5a3a', D: '#3d3423', L: '#c98d4b', E: '#e89a4a' },
      rows: [
        "....BBBB....",
        "..BBBDBBBB..",
        ".BBEBDBBEBB.",
        "BBBBDBBBBBBB",
        "BBDBBBBBBDBB",
        ".BDDBDDDB...",
        "..B..B..B...",
        "..D..D..D..."
      ]
    },
    en_robot: {
      pal: { B: '#8a4b2e', D: '#4a2a1b', L: '#b3a88d', E: '#7fb7b8', M: '#3c4a52', n: '#23292b' },
      rows: [
        ".........n..",
        "..MMMMMMMM..",
        ".MBdBBBBBBM.",
        ".MBEBBBBEBM.",
        ".MBdBBdBBBM.",
        "..MBDDDBM...",
        ".M.BBBBB.M..",
        "M..B...B..M.",
        "M..D...D..M."
      ]
    },
    en_cutter: {
      pal: { B: '#6b5a3a', D: '#3d3423', L: '#c98d4b', E: '#7fb7b8', M: '#b3a88d', S: '#9aa3a8' },
      rows: [
        "....MMMM....",
        "..MBBBBBBMS.",
        ".MBEBBBBEBMS",
        ".MBBBBBBBMSM",
        "M.BBDDDBB.M.",
        "M..BBBBB..M.",
        "M..B...B..M.",
        "M..D...D..M."
      ]
    },
    en_boss: {
      pal: { A: '#8b9c89', B: '#64756a', C: '#45544a', D: '#262d28', G: '#3c4a52', g: '#5a6b74', e: '#ffd98c', E: '#e89a4a', M: '#2d3436', R: '#8a4b2e', T: '#1d231d', W: '#c98d4b', w: '#4a5448' },
      rows: [
        "..MM....................",
        "..MM..........GGGGGGG...",
        ".DABBBBBBBDGGGGGGGGGGG..",
        ".DABBBBBBBBDDBBBBBBBBBBD",
        ".DABBBBBBBBBBBBBBBBeED...",
        ".DABBBBBBBBBBBBBBBBeED...",
        ".DABBBBBBBBBBBBBBBBBBD..",
        ".DBwBBBBBBBBBBBBwBBBBBD.",
        ".DBBBBBBRRBBBBBBBBBBBD..",
        ".DBBBBBBRRBBBBBBBBBBBD..",
        ".DWDWDWDWDWDWDWDWDWDWD..",
        "...TTTT........TTTT.....",
        "...TTTT........TTTT.....",
        "...TWWT........TWWT.....",
        "..TTTTT.......TTTTT.....",
        "..DDDDD.......DDDDD....."
      ]
    }
  };

  const OUTLINE = '#1a1510';
  const cache = {};
  function build() {
    cache.hunter = withOutline(makeSprite(hunterRows, hunterPal), OUTLINE);
    const hunterStepRows = hunterRows.slice();
    hunterStepRows[12] = "..OOO..LLL..";
    hunterStepRows[13] = ".......OOO..";
    cache.hunter_step = withOutline(makeSprite(hunterStepRows, hunterPal), OUTLINE);
    cache.dog = withOutline(makeSprite(dogRows, dogPal), OUTLINE);
    cache.dog_step = withOutline(makeSprite(dogStepRows, dogPal), OUTLINE);
    cache.tank = withOutline(makeSprite(tankScoutRows, tankScoutPal), OUTLINE);
    cache.tank_scout = cache.tank;
    cache.tank_guard = withOutline(makeSprite(tankGuardRows, tankGuardPal), OUTLINE);
    cache.tank_scrapper = withOutline(makeSprite(tankScrapperRows, tankScrapperPal), OUTLINE);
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

  /* 受击剪影着色：按精灵自身 alpha 生成单色（默认白）离屏画布并缓存。
   * 替代按包围盒填充矩形的旧做法，闪光严格贴合像素轮廓；
   * 每个精灵 × 每种颜色只生成一次，运行时仅多一次 drawImage。 */
  const tintCache = new WeakMap();
  function tint(sprite, color) {
    if (typeof sprite === 'string') sprite = cache[sprite];
    if (!sprite) return null;
    color = color || '#ffffff';
    let byColor = tintCache.get(sprite);
    if (!byColor) { byColor = new Map(); tintCache.set(sprite, byColor); }
    let out = byColor.get(color);
    if (out) return out;
    out = document.createElement('canvas');
    out.width = sprite.width;
    out.height = sprite.height;
    const g = out.getContext('2d');
    g.drawImage(sprite, 0, 0);
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = color;
    g.fillRect(0, 0, out.width, out.height);
    byColor.set(color, out);
    return out;
  }

  global.SPRITES = {
    init: build,
    get: function (name) { return cache[name] || null; },
    /* 按底盘取战车精灵：未知底盘回落到默认 scout */
    forTank: function (chassis) { return cache['tank_' + chassis] || cache.tank; },
    draw: draw,
    tint: tint,
    outline: OUTLINE
  };
})(window);
