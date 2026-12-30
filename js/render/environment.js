/* environment.js — 主题环境层：确定性地面缓存、建筑/道具装饰、远景与边界
 *
 * 职责：
 *  - 按“地图 ID + 主题”生成一次离屏地面缓存（含纹理、道路、建筑、投影、道具、NPC）
 *  - 所有纹理变化基于地图坐标 hash 确定性生成，不每帧随机
 *  - 只做视觉层，不改变 MAPS 碰撞、任务触发与 transition 坐标
 *  - 为光照层提供每个主题的点光锚点
 */
(function (global) {
  'use strict';

  const TILE = 16;
  const VIEW_W = 384, VIEW_H = 216;
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  const groundCache = {};
  const backdropCache = {};

  /* ---------- 确定性随机 / 噪声 ---------- */

  function hash2(x, y, seed) {
    let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul((seed | 0) + 1, 2246822519)) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  function rnd2(x, y, seed, a, b) { return a + (b - a) * hash2(x, y, seed); }
  function bayer(x, y) { return (BAYER[((y & 3) << 2) | (x & 3)] + 0.5) / 16; }

  function vnoise(x, y, scale, seed) {
    const fx = x / scale, fy = y / scale;
    const ix = Math.floor(fx), iy = Math.floor(fy);
    let tx = fx - ix, ty = fy - iy;
    tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
    const a = hash2(ix, iy, seed), b = hash2(ix + 1, iy, seed);
    const c = hash2(ix, iy + 1, seed), d = hash2(ix + 1, iy + 1, seed);
    const ab = a + (b - a) * tx, cd = c + (d - c) * tx;
    return ab + (cd - ab) * ty;
  }

  function hexToRgb(hex) {
    const h = hex.replace('#', '');
    const n = parseInt(h.length === 3 ? h.split('').map(function (c) { return c + c; }).join('') : h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function rgba(hex, a) {
    const c = hexToRgb(hex);
    return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')';
  }
  function makeCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    return c;
  }
  function fill(g, x, y, w, h, color) { g.fillStyle = color; g.fillRect(x, y, w, h); }

  /* ---------- 画质档位 ---------- */

  function quality() {
    try {
      const q = global.SAVE && global.SAVE.getSettings ? global.SAVE.getSettings().quality : 'medium';
      return (q === 'low' || q === 'high') ? q : 'medium';
    } catch (e) { return 'medium'; }
  }

  /* ---------- 地面基底（逐像素噪声 + Bayer 抖动，只在缓存构建时执行一次） ---------- */

  function fillTerrain(g, w, h, palette, seed, scale, wave) {
    const img = g.createImageData(w, h);
    const data = img.data;
    const rgb = palette.map(hexToRgb);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const n1 = vnoise(x, y, scale, seed);
        const n2 = vnoise(x, y, scale * 2.6, seed + 11);
        let v = n1 * 0.72 + n2 * 0.28;
        if (wave) {
          const n3 = vnoise(x, y, scale * 3.0, seed + 23);
          const band = 0.5 + 0.5 * Math.sin((x * 0.24 + y * 0.92) / 40 + n3 * 4.2);
          v = v * 0.54 + band * 0.46;
        }
        const b = bayer(x, y);
        let idx = 1;
        if (v > 0.60 + (b - 0.5) * 0.10) idx = 2;
        if (v > 0.79 + (b - 0.5) * 0.06) idx = 3;
        if (v < 0.40 + (b - 0.5) * 0.10) idx = 0;
        const c = rgb[idx];
        const o = (y * w + x) * 4;
        data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2]; data[o + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
  }

  function scatterGrains(g, w, h, seed, count) {
    for (let i = 0; i < count; i++) {
      const x = (hash2(i, 7, seed) * w) | 0;
      const y = (hash2(i, 13, seed) * h) | 0;
      const light = hash2(i, 19, seed) > 0.5;
      fill(g, x, y, hash2(i, 23, seed) > 0.86 ? 2 : 1, 1,
        light ? 'rgba(250,228,180,.16)' : 'rgba(58,40,22,.18)');
    }
  }

  function scatterRipples(g, w, h, seed, count) {
    for (let i = 0; i < count; i++) {
      const x = (hash2(i, 31, seed) * w) | 0;
      const y = (hash2(i, 37, seed) * h) | 0;
      const len = 3 + ((hash2(i, 41, seed) * 5) | 0);
      const light = (i & 1) === 0;
      g.fillStyle = light ? 'rgba(246,222,172,.20)' : 'rgba(72,50,26,.22)';
      g.fillRect(x, y, len, 1);
      g.fillRect(x + 1, y + 1, Math.max(1, len - 2), 1);
    }
  }

  /* ---------- 通用像素小件 ---------- */

  function drawScrub(g, x, y, seed) {
    const n = 1 + Math.floor(hash2(x, y, seed) * 2);
    for (let i = 0; i < n; i++) {
      const bx = x + 2 + Math.floor(hash2(x + i * 7, y, seed + 3) * 11);
      const by = y + 4 + Math.floor(hash2(x, y + i * 5, seed + 5) * 10);
      fill(g, bx - 2, by + 2, 7, 2, 'rgba(38,30,16,.24)');
      fill(g, bx - 2, by - 1, 6, 4, '#4f5d44');
      fill(g, bx - 1, by - 3, 4, 3, '#5e6b57');
      fill(g, bx - 1, by - 2, 2, 2, '#76855f');
      fill(g, bx + 3, by - 3, 1, 4, '#b29a62');
      fill(g, bx - 3, by - 1, 1, 3, '#94804f');
    }
  }

  function drawStone(g, x, y, seed) {
    const w = 5 + ((hash2(x, y, seed) * 4) | 0);
    const h = 3 + ((hash2(x, y, seed + 1) * 3) | 0);
    fill(g, x + 1, y + h, w, 2, 'rgba(35,28,18,.25)');
    fill(g, x, y, w, h, '#827a6c');
    fill(g, x + 1, y, w - 2, 1, '#a29a88');
    fill(g, x, y + h - 1, w, 1, '#5b554a');
  }

  /* ---------- 人物（NPC 与设施标识的像素化绘制，NPC 仍由原瓦片字符定位） ---------- */

  const NPC_PAL = {
    E: { coat: '#6b5a8a', dark: '#463b5c', hat: '#4a3f62', accent: '#e8dcc4', skin: '#e6d3b3' },
    K: { coat: '#4f6355', dark: '#324139', hat: '#3c4a52', accent: '#e89a4a', skin: '#e6d3b3' },
    C: { coat: '#9a5a35', dark: '#63381f', hat: '#7fb7b8', accent: '#e8dcc4', skin: '#e6d3b3' },
    P: { coat: '#5d6b8a', dark: '#3a4459', hat: '#3c4a52', accent: '#c98d4b', skin: '#e6d3b3' },
    Q: { coat: '#8a6b4b', dark: '#5b432c', hat: '#c98d4b', accent: '#7fb7b8', skin: '#e6d3b3' },
    N: { coat: '#5d6b8a', dark: '#3a4459', hat: '#2f3a40', accent: '#e89a4a', skin: '#e6d3b3' },
    L: { coat: '#6b6b57', dark: '#454536', hat: '#7fb7b8', accent: '#e8dcc4', skin: '#e6d3b3' },
    A: { coat: '#6b5a8a', dark: '#453a5c', hat: '#3c4a52', accent: '#c98d4b', skin: '#e6d3b3' },
    M: { coat: '#5e6b57', dark: '#3c4637', hat: '#8a6b3a', accent: '#e8dcc4', skin: '#e6d3b3' },
    H: { coat: '#5e6b57', dark: '#3c4637', hat: '#3c4a52', accent: '#e89a4a', skin: '#e6d3b3' },
    J: { coat: '#7a6038', dark: '#4e3c22', hat: '#c98d4b', accent: '#e8dcc4', skin: '#e6d3b3' }
  };
  const NPC_MARK = { E: '!', K: 'wrench', C: '!', P: '!', Q: 'coin', N: '!', L: '!', A: '!', M: '!', H: '!', J: '!' };

  function drawNpc(g, cx, by, ch) {
    const p = NPC_PAL[ch] || NPC_PAL.P;
    // 接触阴影
    fill(g, cx - 5, by - 1, 10, 2, 'rgba(20,14,8,.36)');
    fill(g, cx - 4, by, 8, 1, 'rgba(20,14,8,.24)');
    // 腿与靴
    fill(g, cx - 3, by - 4, 2, 4, p.dark);
    fill(g, cx + 1, by - 4, 2, 4, p.dark);
    fill(g, cx - 4, by - 1, 3, 1, '#231d16');
    fill(g, cx + 1, by - 1, 3, 1, '#231d16');
    // 外套
    fill(g, cx - 4, by - 10, 8, 7, p.coat);
    fill(g, cx - 4, by - 10, 1, 7, p.dark);
    fill(g, cx + 3, by - 10, 1, 7, p.dark);
    fill(g, cx - 3, by - 7, 6, 1, p.accent);
    // 手臂
    fill(g, cx - 5, by - 9, 1, 4, p.coat);
    fill(g, cx + 4, by - 9, 1, 4, p.coat);
    // 头与帽子
    fill(g, cx - 3, by - 15, 6, 5, p.skin);
    fill(g, cx - 2, by - 13, 1, 1, '#1b1f20');
    fill(g, cx + 1, by - 13, 1, 1, '#1b1f20');
    fill(g, cx - 4, by - 17, 8, 2, p.hat);
    fill(g, cx - 5, by - 15, 10, 1, p.dark);
    fill(g, cx - 1, by - 17, 2, 2, p.accent);
    // 头顶交互提示（像素菱形）
    fill(g, cx, by - 22, 2, 1, '#e89a4a');
    fill(g, cx - 1, by - 21, 4, 2, '#e89a4a');
    fill(g, cx, by - 19, 2, 1, '#e89a4a');
    fill(g, cx, by - 21, 2, 1, '#fff1c9');
  }

  /* ---------- 城镇主题 ---------- */

  function drawTownWall(g, map, seed) {
    const rows = map.rows, h = rows.length, w = rows[0].length;
    for (let my = 0; my < h; my++) {
      for (let mx = 0; mx < w; mx++) {
        if (rows[my][mx] !== '#') continue;
        const x = mx * TILE, y = my * TILE;
        fill(g, x, y, TILE, TILE, '#322b21');
        for (let row = 0; row < 4; row++) {
          const yy = y + row * 4;
          fill(g, x, yy, TILE, 1, 'rgba(16,12,8,.45)');
          const off = (row & 1) ? 4 : 0;
          for (let bx = off; bx < TILE; bx += 8) fill(g, x + bx, yy, 1, 4, 'rgba(16,12,8,.35)');
          fill(g, x, yy + 1, TILE, 1, 'rgba(255,224,168,.06)');
        }
        // 顶面亮边 / 底部投影
        if (my > 0 && rows[my - 1][mx] !== '#') {
          fill(g, x, y, TILE, 2, '#5a4f3d');
          fill(g, x, y + 2, TILE, 1, 'rgba(0,0,0,.35)');
        }
        if (my + 1 < h && rows[my + 1][mx] !== '#') {
          fill(g, x, y + TILE - 3, TILE, 3, 'rgba(0,0,0,.32)');
        }
        if (mx + 1 < w && rows[my][mx + 1] !== '#') {
          fill(g, x + TILE - 3, y, 3, TILE, 'rgba(0,0,0,.28)');
        }
        if (mx > 0 && rows[my][mx - 1] !== '#') {
          fill(g, x, y, 2, TILE, 'rgba(255,224,168,.08)');
        }
      }
    }
  }

  function drawRoadPath(g, pts, width, seed) {
    if (!pts.length) return;
    function trace() {
      g.beginPath(); g.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y);
      g.stroke();
    }
    g.save();
    g.lineCap = 'round'; g.lineJoin = 'round';
    // 外缘磨损（较淡，避免路面像抬高路缘）
    g.strokeStyle = 'rgba(86,64,38,.38)'; g.lineWidth = width + 2;
    trace();
    // 路面（与地表接近的压实土色）
    g.strokeStyle = '#8d6e46'; g.lineWidth = width;
    trace();
    // 路面中心提亮（极淡，形成踩实感）
    g.strokeStyle = 'rgba(190,156,106,.16)'; g.lineWidth = Math.max(3, width - 6);
    trace();
    g.restore();
    // 车辙 / 石子（沿折线段的确定性散点，尺寸缩小避免像按钮）
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      const steps = Math.max(1, Math.floor(len / 8));
      for (let s = 0; s < steps; s++) {
        const t = s / steps;
        const px = a.x + (b.x - a.x) * t;
        const py = a.y + (b.y - a.y) * t;
        const h1 = hash2(i * 13 + s, 3, seed);
        const horiz = (b.y === a.y);
        const off = (hash2(i + s, 9, seed) - 0.5) * width * 0.62;
        if (h1 > 0.62) {
          fill(g, Math.round(px + (horiz ? 0 : off)), Math.round(py + (horiz ? off : 0)), horiz ? 4 : 1, horiz ? 1 : 4, 'rgba(70,50,28,.28)');
        }
        if (h1 < 0.12) {
          const off2 = (hash2(i + s, 17, seed) - 0.5) * (width + 2);
          const sx = Math.round(px + (horiz ? off2 : 0));
          const sy = Math.round(py + (horiz ? 0 : off2));
          fill(g, sx, sy, 1, 1, '#bda67c');
        }
      }
    }
  }

  function drawLampPost(g, x, y, lights) {
    // y 为灯柱底部
    fill(g, x - 2, y, 5, 2, 'rgba(20,14,8,.35)');
    fill(g, x - 1, y - 13, 2, 13, '#2f383c');
    fill(g, x, y - 13, 1, 12, '#4c5a60');
    fill(g, x - 3, y - 16, 6, 4, '#3c4a52');
    fill(g, x - 2, y - 15, 4, 3, '#ffd98c');
    fill(g, x - 1, y - 14, 2, 1, '#fff3c4');
    if (lights) lights.push({ x: x, y: y - 13, radius: 34, color: '#ffc06a', intensity: 0.20, flicker: 0.06 });
  }

  function drawInn(g, cx, by, lights) {
    const left = cx - 26, right = cx + 26;
    // 上沿夹紧：靠近地图上边界的驿站/据点客栈不被画布裁切
    const top = Math.max(0, by - 36);
    // 投影
    g.fillStyle = 'rgba(20,12,6,.30)';
    g.fillRect(left + 5, top + 8, right - left, by - top + 4);
    // 墙体
    fill(g, left, top + 12, right - left, 22, '#bf9d6d');
    fill(g, right - 10, top + 12, 10, 22, '#9c7d52');
    fill(g, left, by - 4, right - left, 4, '#7a603e');
    fill(g, left, top + 12, right - left, 1, 'rgba(255,236,190,.25)');
    // 墙面裂纹与砖迹
    fill(g, left + 8, top + 22, 8, 1, 'rgba(90,64,34,.35)');
    fill(g, left + 12, top + 23, 1, 4, 'rgba(90,64,34,.30)');
    fill(g, left + 34, top + 18, 6, 1, 'rgba(90,64,34,.28)');
    // 屋顶（斜铁皮）
    g.fillStyle = '#465258';
    g.beginPath();
    g.moveTo(left - 4, top + 13); g.lineTo(left + 2, top); g.lineTo(right - 2, top);
    g.lineTo(right + 4, top + 13); g.closePath(); g.fill();
    for (let x = left; x < right + 2; x += 4) {
      fill(g, x, top + 2, 1, 10, 'rgba(110,128,136,.42)');
      if (hash2(x, top, 77) > 0.72) fill(g, x + 1, top + 4, 2, 3, 'rgba(138,75,46,.55)');
    }
    fill(g, left - 4, top + 12, right - left + 8, 2, '#2c353a');
    fill(g, left, top + 14, right - left, 3, 'rgba(0,0,0,.30)');
    // 门与暖光缝隙
    fill(g, cx - 6, by - 16, 12, 16, '#3e2a17');
    fill(g, cx - 5, by - 15, 10, 15, '#553a22');
    fill(g, cx - 1, by - 15, 1, 15, '#2e1e10');
    fill(g, cx - 5, by - 15, 10, 2, 'rgba(255,200,110,.35)');
    fill(g, cx + 2, by - 8, 1, 2, '#e89a4a');
    // 窗（亮暖色 + 十字框）
    fill(g, left + 5, top + 19, 10, 9, '#3a2a18');
    fill(g, left + 6, top + 20, 8, 7, '#ffcf7a');
    fill(g, left + 9, top + 20, 1, 7, '#5a3d22');
    fill(g, left + 6, top + 23, 8, 1, '#5a3d22');
    fill(g, right - 20, top + 19, 10, 9, '#3a2a18');
    fill(g, right - 19, top + 20, 8, 7, '#f4b45f');
    fill(g, right - 16, top + 20, 1, 7, '#5a3d22');
    fill(g, right - 19, top + 23, 8, 1, '#5a3d22');
    // 招牌（床铺图标）
    fill(g, cx - 13, top + 14, 16, 9, '#232a2c');
    fill(g, cx - 12, top + 15, 14, 7, '#2f383b');
    fill(g, cx - 10, top + 18, 9, 1, '#e8dcc4');
    fill(g, cx - 10, top + 17, 3, 1, '#e8dcc4');
    fill(g, cx + 1, top + 16, 2, 3, '#c98d4b');
    // 烟囱（同样夹紧在地图内）
    const chimY = Math.max(0, top - 7);
    const chimH = (top + 3) - chimY;
    if (chimH > 2) {
      fill(g, right - 14, chimY, 6, chimH, '#57463a');
      fill(g, right - 15, Math.max(0, chimY - 1), 8, 2, '#3c2f26');
    }
    // 门廊脚垫 / 石板
    fill(g, cx - 12, by + 2, 24, 10, '#8d7654');
    for (let i = 0; i < 6; i++) fill(g, cx - 11 + (i % 3) * 8, by + 3 + ((i / 3) | 0) * 4, 7, 3, i & 1 ? '#9c845e' : '#7d6848');
    if (lights) {
      lights.push({ x: left + 10, y: top + 24, radius: 28, color: '#ffbe66', intensity: 0.22, flicker: 0.04 });
      lights.push({ x: cx, y: by - 8, radius: 24, color: '#ffb45c', intensity: 0.16, flicker: 0.03 });
    }
  }

  function drawGarage(g, cx, by, lights) {
    const left = cx - 30, top = by - 36, right = cx + 30;
    // 场地硬化
    fill(g, left - 4, top + 16, right - left + 10, by - top + 4, '#77674f');
    for (let i = 0; i < 14; i++) {
      const gx = left - 2 + Math.floor(hash2(i, 3, 91) * 62);
      const gy = top + 20 + Math.floor(hash2(i, 7, 91) * 26);
      fill(g, gx, gy, 2, 1, 'rgba(40,32,22,.35)');
    }
    // 油渍
    g.fillStyle = 'rgba(24,22,20,.35)';
    g.beginPath(); g.ellipse(cx - 14, by + 2, 9, 3, 0, 0, Math.PI * 2); g.fill();
    // 投影
    g.fillStyle = 'rgba(15,10,6,.34)';
    g.fillRect(left + 5, top + 26, right - left, by - top - 18);
    // 铁皮棚顶
    g.fillStyle = '#3d4a51';
    g.beginPath();
    g.moveTo(left - 2, top + 20); g.lineTo(left + 4, top); g.lineTo(right - 4, top);
    g.lineTo(right + 2, top + 20); g.closePath(); g.fill();
    for (let x = left + 2; x < right - 2; x += 5) {
      fill(g, x, top + 2, 1, 17, 'rgba(110,130,140,.45)');
      if (hash2(x, 2, 93) > 0.7) fill(g, x + 1, top + 6, 2, 4, 'rgba(138,75,46,.55)');
    }
    fill(g, left - 2, top + 19, right - left + 4, 2, '#232b2f');
    // 两侧立柱墙
    fill(g, left, top + 21, 10, by - top - 21, '#99825f');
    fill(g, right - 10, top + 21, 10, by - top - 21, '#99825f');
    fill(g, left, top + 21, 2, by - top - 21, 'rgba(255,235,190,.20)');
    fill(g, right - 10, top + 21, 10, by - top - 21, '#7f6c4f');
    // 维修车间开口（深色内部 + 卷帘）
    fill(g, cx - 19, top + 21, 38, by - top - 21, '#1c2325');
    fill(g, cx - 18, top + 22, 36, 6, '#46565d');
    for (let x = cx - 17; x < cx + 17; x += 4) fill(g, x, top + 22, 1, 6, 'rgba(20,26,28,.5)');
    fill(g, cx - 15, top + 33, 5, 9, '#283337');
    fill(g, cx + 9, top + 31, 8, 11, '#303c40');
    fill(g, cx - 8, top + 30, 14, 2, '#3a474b');
    // 警示条纹
    for (let x = left; x < right; x += 8) {
      fill(g, x, by - 6, 4, 5, '#c98d4b');
      fill(g, x + 4, by - 6, 4, 5, '#2a241d');
    }
    // 招牌（扳手图标）
    fill(g, cx - 14, top + 6, 28, 10, '#20272a');
    fill(g, cx - 13, top + 7, 26, 8, '#2b3438');
    fill(g, cx - 8, top + 9, 9, 2, '#e8dcc4');
    fill(g, cx - 10, top + 8, 3, 4, '#e8dcc4');
    fill(g, cx - 10, top + 8, 1, 1, '#2b3438');
    fill(g, cx + 3, top + 9, 2, 4, '#e89a4a');
    fill(g, cx + 5, top + 10, 2, 2, '#e89a4a');
    // 灯具
    fill(g, left + 3, top + 23, 4, 3, '#ffd98c');
    fill(g, right - 7, top + 23, 4, 3, '#ffd98c');
    // 轮胎 / 油桶 / 木箱（非碰撞装饰）
    // 油桶
    fill(g, left - 8, by - 8, 7, 9, '#8a4b2e');
    fill(g, left - 8, by - 8, 7, 2, '#b5633c');
    fill(g, left - 8, by - 5, 7, 1, '#5c301c');
    fill(g, left - 8, by - 2, 7, 1, '#5c301c');
    // 木箱
    fill(g, right + 2, by - 9, 9, 10, '#8a653c');
    fill(g, right + 2, by - 9, 9, 2, '#ab8251');
    fill(g, right + 6, by - 7, 1, 8, 'rgba(50,32,14,.45)');
    // 轮胎堆
    g.strokeStyle = '#23292b'; g.lineWidth = 2;
    g.beginPath(); g.ellipse(left - 3, by - 15, 4, 2.5, 0, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.ellipse(left - 3, by - 12, 4, 2.5, 0, 0, Math.PI * 2); g.stroke();
    if (lights) {
      lights.push({ x: left + 5, y: top + 24, radius: 30, color: '#ffbf6b', intensity: 0.22, flicker: 0.05 });
      lights.push({ x: right - 5, y: top + 24, radius: 30, color: '#ffbf6b', intensity: 0.22, flicker: 0.05 });
    }
  }

  function drawShop(g, cx, by, lights) {
    const left = cx - 24, right = cx + 24;
    const top = by - 38;
    // 投影
    g.fillStyle = 'rgba(18,11,6,.28)';
    g.fillRect(left + 3, top + 20, right - left, by - top - 14);
    // 立柱
    fill(g, left, top + 12, 3, 26, '#4c3722');
    fill(g, right - 3, top + 12, 3, 26, '#4c3722');
    // 条纹遮阳篷
    for (let x = left - 3, i = 0; x < right + 3; x += 6, i++) {
      fill(g, x, top, Math.min(6, right + 3 - x), 13, i & 1 ? '#a05a36' : '#d5c39a');
      fill(g, x, top + 11, Math.min(6, right + 3 - x), 2, i & 1 ? '#7c4026' : '#b3a17c');
    }
    fill(g, left - 3, top, right - left + 6, 2, '#3a2a18');
    fill(g, left - 1, top + 13, right - left + 2, 3, 'rgba(0,0,0,.28)');
    // 柜台
    fill(g, left, top + 22, right - left, 13, '#7a5230');
    fill(g, left, top + 22, right - left, 3, '#ab7a48');
    fill(g, left, top + 33, right - left, 3, '#523720');
    // 货物（小盒与瓶）
    const goods = ['#7fb7b8', '#e89a4a', '#e8dcc4', '#8a4b2e', '#5e6b57', '#c98d4b'];
    for (let i = 0; i < 7; i++) {
      const gx = left + 3 + i * 6;
      const gh = 3 + (i % 2) * 2;
      fill(g, gx, top + 22 - gh, 4, gh, goods[i % goods.length]);
      fill(g, gx, top + 22 - gh, 4, 1, 'rgba(255,255,255,.25)');
    }
    // 招牌（金币图标）
    fill(g, cx - 10, top - 12, 20, 9, '#22282a');
    fill(g, cx - 9, top - 11, 18, 7, '#2d3538');
    fill(g, cx - 3, top - 9, 6, 5, '#e89a4a');
    fill(g, cx - 2, top - 8, 4, 3, '#ffd98c');
    fill(g, cx - 1, top - 7, 1, 1, '#8a4b2e');
    // 门口地垫
    fill(g, cx - 8, by - 2, 16, 8, '#7a4a2c');
    fill(g, cx - 7, by - 1, 14, 2, '#c98d4b');
    // 挂灯
    fill(g, left + 1, top + 15, 5, 4, '#ffd98c');
    if (lights) {
      lights.push({ x: left + 3, y: top + 18, radius: 28, color: '#ffc070', intensity: 0.22, flicker: 0.05 });
    }
  }

  function drawRuinProp(g, x, y, seed, kind) {
    // 实心 R / T 格位上的视觉障碍物（碰撞保持原样）
    const by = y + 16;
    const h = kind === 'T' ? 8 + Math.floor(hash2(x, y, seed) * 4) : 11 + Math.floor(hash2(x, y, seed + 2) * 4);
    // 投影
    g.fillStyle = 'rgba(18,14,8,.32)';
    g.beginPath();
    g.moveTo(x + 4, by - 2); g.lineTo(x + 18, by - 3); g.lineTo(x + 18, by + 2); g.lineTo(x + 3, by + 3);
    g.closePath(); g.fill();
    // 墙体（锯齿轮廓）
    g.save();
    g.beginPath();
    g.moveTo(x + 1, by);
    g.lineTo(x + 1, by - h + 2);
    g.lineTo(x + 4, by - h - 2);
    g.lineTo(x + 8, by - h);
    g.lineTo(x + 11, by - h - 1);
    g.lineTo(x + 15, by - h + 1);
    g.lineTo(x + 15, by);
    g.closePath(); g.clip();
    fill(g, x, by - h - 4, 16, h + 6, '#4c463c');
    fill(g, x, by - h - 4, 16, 5, '#7d7567');
    fill(g, x, by - h - 4, 16, 1, '#999083');
    for (let r = 0; r < 5; r++) fill(g, x, by - h + r * 4, 16, 1, 'rgba(22,18,12,.35)');
    for (let r = 0; r < 5; r++) fill(g, x + ((r & 1) ? 5 : 10), by - h + r * 4, 1, 4, 'rgba(22,18,12,.28)');
    g.restore();
    // 锈蚀钢筋 / 瓦砾
    if (hash2(x, y, seed + 9) > 0.55) {
      fill(g, x + 9, by - h - 5, 1, 6, '#8a4b2e');
      fill(g, x + 9, by - h - 6, 3, 1, '#8a4b2e');
    }
    fill(g, x + 12, by - 3, 4, 3, '#3a352d');
    fill(g, x + 13, by - 4, 2, 2, '#6a6254');
  }

  function drawGateMarker(g, cx, cy, seed) {
    // 出口/城门（G/X）：木牌 + 立柱 + 地面印记
    fill(g, cx - 9, cy + 2, 18, 10, 'rgba(70,50,28,.55)');
    for (let i = 0; i < 5; i++) fill(g, cx - 8 + (i % 2) * 8, cy + 3 + ((i / 2) | 0) * 3, 7, 2, 'rgba(160,130,86,.35)');
    fill(g, cx - 10, cy - 10, 3, 22, '#4b3521');
    fill(g, cx - 10, cy - 10, 1, 22, '#77583a');
    fill(g, cx + 8, cy - 10, 3, 22, '#4b3521');
    fill(g, cx - 16, cy - 14, 32, 3, '#3f2c1b');
    fill(g, cx - 13, cy - 19, 26, 10, '#262c2e');
    fill(g, cx - 12, cy - 18, 24, 8, '#323b3e');
    // 向下箭头
    fill(g, cx - 1, cy - 17, 2, 4, '#e8dcc4');
    fill(g, cx - 2, cy - 15, 4, 1, '#e8dcc4');
    fill(g, cx - 3, cy - 14, 6, 1, '#c98d4b');
    fill(g, cx - 1, cy - 13, 2, 1, '#c98d4b');
  }

  function drawTownProp(g, x, y, seed, ch) {
    // 'o' 等环境点：沙堆 / 石块 / 灌木
    const v = hash2(x, y, seed);
    if (v < 0.34) {
      fill(g, x + 2, y + 11, 12, 3, 'rgba(60,44,24,.25)');
      fill(g, x + 3, y + 8, 10, 5, '#9a805a');
      fill(g, x + 5, y + 6, 7, 3, '#b09066');
      fill(g, x + 6, y + 6, 4, 1, '#c5a678');
    } else if (v < 0.67) {
      drawScrub(g, x, y, seed);
    } else {
      drawStone(g, x + 3, y + 8, seed);
      drawStone(g, x + 9, y + 11, seed + 4);
    }
  }

  function buildTown(mapId, map, theme) {
    const rows = map.rows, mh = rows.length, mw = rows[0].length;
    const w = mw * TILE, h = mh * TILE;
    const c = makeCanvas(w, h);
    const g = c.getContext('2d');
    let seed = 101;
    for (let i = 0; i < mapId.length; i++) seed = (seed * 31 + mapId.charCodeAt(i)) >>> 0;
    const lights = [];

    // 1) 地表
    fillTerrain(g, w, h, ['#8d6a43', '#9d7749', '#aa8253', '#b78e5e'], seed, 42, false);
    scatterGrains(g, w, h, seed + 2, Math.floor(w * h / 140));
    scatterRipples(g, w, h, seed + 3, Math.floor(w * h / 900));

    // 2) 收集设施 / 出口 / NPC 坐标
    const facilities = [], exits = [], npcs = [], props = [], solids = [];
    for (let my = 0; my < mh; my++) {
      for (let mx = 0; mx < mw; mx++) {
        const ch = rows[my][mx];
        const cx = mx * TILE + 8, cy = my * TILE + 8;
        if (ch === 'V' || ch === 'S' || ch === 'i') facilities.push({ ch: ch, x: cx, y: cy, mx: mx, my: my });
        else if (ch === 'G' || ch === 'X') exits.push({ ch: ch, x: cx, y: cy });
        else if (NPC_PAL[ch]) npcs.push({ ch: ch, x: cx, y: cy, mx: mx, my: my });
        else if (ch === 'o') props.push({ ch: ch, x: mx * TILE, y: my * TILE });
        else if (ch === 'R' || ch === 'T') solids.push({ ch: ch, x: mx * TILE, y: my * TILE });
      }
    }

    // 3) 地面装饰（灌木 / 石块 / 沙堆）；先画装饰再画道路，避免灌木石块压在路面上
    for (let my = 1; my < mh - 1; my++) {
      for (let mx = 1; mx < mw - 1; mx++) {
        const ch = rows[my][mx];
        if (ch !== '.' && ch !== 'o') continue;
        if (ch === 'o') { drawTownProp(g, mx * TILE, my * TILE, seed + 5, 'o'); continue; }
        const hv = hash2(mx, my, seed + 6);
        if (hv > 0.93) drawScrub(g, mx * TILE + 1, my * TILE + 2, seed + 7);
        else if (hv < 0.05) drawStone(g, mx * TILE + 4, my * TILE + 9, seed + 8);
      }
    }

    // 4) 道路网（按设施与出口自动生成折线，纯视觉）
    const gate = exits.find(function (e) { return e.ch === 'G'; }) || exits[0] || null;
    const hub = gate ? { x: gate.x, y: gate.y - 10 } : { x: (mw * TILE) / 2, y: (mh * TILE) / 2 };
    g.save();
    g.beginPath(); g.rect(TILE, TILE, w - TILE * 2, h - TILE * 2); g.clip();
    const doors = {};
    facilities.forEach(function (f) {
      if (f.ch === 'i') { if (!doors.i) doors.i = { x: f.x, y: f.y + 8 }; return; }
      doors[f.ch] = { x: f.x, y: f.y + 8 };
    });
    Object.keys(doors).forEach(function (k) {
      const d = doors[k];
      const pts = [{ x: hub.x, y: hub.y }];
      const midY = d.y;
      if (gate) pts.push({ x: hub.x, y: midY });
      else pts.push({ x: d.x, y: hub.y });
      pts.push({ x: d.x, y: midY });
      drawRoadPath(g, pts, k === 'V' ? 14 : 11, seed + 40);
    });
    if (gate) drawRoadPath(g, [{ x: gate.x - 8, y: gate.y - 24 }, { x: gate.x - 8, y: Math.min(h - TILE, gate.y + 24) }], 14, seed + 41);
    g.restore();

    // 5) 城墙 / 边界
    drawTownWall(g, map, seed);

    // 6) 设施建筑与道具（按底部 y 排序，模拟遮挡）
    const draws = [];
    if (doors.i) {
      let iSum = 0, iX = 0, iY = 0;
      facilities.forEach(function (f) { if (f.ch === 'i') { iSum++; iX += f.x; iY += f.y; } });
      const ix = iX / iSum, iy = iY / iSum;
      draws.push({ y: iy + 8, fn: function () { drawInn(g, ix, iy + 8, lights); } });
    }
    if (doors.V) {
      const v = doors.V;
      draws.push({ y: v.y, fn: function () { drawGarage(g, v.x, v.y, lights); } });
    }
    if (doors.S) {
      const s = doors.S;
      draws.push({ y: s.y, fn: function () { drawShop(g, s.x, s.y, lights); } });
    }
    solids.forEach(function (s) {
      draws.push({ y: s.y + 16, fn: function () { drawRuinProp(g, s.x, s.y, seed + 20, s.ch); } });
    });
    exits.forEach(function (e) {
      draws.push({ y: e.y + 8, fn: function () { drawGateMarker(g, e.x, e.y, seed + 30); } });
    });
    npcs.forEach(function (n) {
      draws.push({ y: n.y + 8, fn: function () { drawNpc(g, n.x, n.y + 8, n.ch); } });
    });
    draws.sort(function (a, b) { return a.y - b.y; });
    draws.forEach(function (d) { d.fn(); });

    // 7) 路灯（沿主要道路两侧，确定性）
    const lampSpots = [];
    if (gate) lampSpots.push({ x: gate.x + 24, y: gate.y - 14 });
    if (doors.V) lampSpots.push({ x: doors.V.x - 34, y: doors.V.y + 14 });
    if (doors.S) lampSpots.push({ x: doors.S.x + 32, y: doors.S.y + 4 });
    lampSpots.forEach(function (p) {
      if (p.x > TILE + 4 && p.x < w - TILE - 4 && p.y > TILE + 18 && p.y < h - TILE) drawLampPost(g, p.x, p.y, lights);
    });

    return { canvas: c, cols: mw, rows: mh, theme: theme, lights: lights };
  }

  /* ---------- 荒野主题 ---------- */

  function drawWildRoadTiles(g, map, seed) {
    const rows = map.rows, mh = rows.length, mw = rows[0].length;
    function isS(x, y) {
      if (x < 0 || y < 0 || y >= mh || x >= mw) return false;
      return rows[y][x] === 's';
    }
    // 连续沙土小径：线段并集 + 圆头，避免被瓦片方格切碎
    function pass(width, color) {
      g.save();
      g.strokeStyle = color; g.fillStyle = color;
      g.lineWidth = width; g.lineCap = 'round'; g.lineJoin = 'round';
      g.beginPath();
      for (let my = 0; my < mh; my++) {
        for (let mx = 0; mx < mw; mx++) {
          if (rows[my][mx] !== 's') continue;
          const cx = mx * TILE + 8, cy = my * TILE + 8;
          if (isS(mx + 1, my)) { g.moveTo(cx, cy); g.lineTo(cx + TILE, cy); }
          if (isS(mx, my + 1)) { g.moveTo(cx, cy); g.lineTo(cx, cy + TILE); }
        }
      }
      g.stroke();
      for (let my = 0; my < mh; my++) {
        for (let mx = 0; mx < mw; mx++) {
          if (rows[my][mx] !== 's') continue;
          g.beginPath();
          g.arc(mx * TILE + 8, my * TILE + 8, width * 0.5 - 0.6, 0, Math.PI * 2);
          g.fill();
        }
      }
      g.restore();
    }
    pass(16, 'rgba(80,58,34,.28)');
    pass(12.6, '#8d6e46');
    pass(6, 'rgba(186,152,102,.10)');
    // 车辙与沙面颗粒（确定性散点，只落在沙路瓦片上）
    for (let my = 0; my < mh; my++) {
      for (let mx = 0; mx < mw; mx++) {
        if (rows[my][mx] !== 's') continue;
        const x = mx * TILE, y = my * TILE;
        const vR = isS(mx + 1, my), vD = isS(mx, my + 1);
        g.fillStyle = 'rgba(70,50,28,.22)';
        if (vR) { g.fillRect(x + 2, y + 5, 14, 1); g.fillRect(x + 2, y + 10, 14, 1); }
        if (vD) { g.fillRect(x + 5, y + 2, 1, 14); g.fillRect(x + 10, y + 2, 1, 14); }
        for (let k = 0; k < 3; k++) {
          const h1 = hash2(mx * 5 + k, my * 3 + k, seed + 51);
          const px = x + 3 + Math.floor(h1 * 10);
          const py = y + 3 + Math.floor(hash2(mx + k, my * 7 + k, seed + 52) * 10);
          if (h1 > 0.64) fill(g, px, py, 2, 1, '#b9a074');
          else if (h1 < 0.32) fill(g, px, py, 1, 2, 'rgba(62,44,24,.35)');
        }
      }
    }
  }

  function drawWildRuins(g, map, seed) {
    const rows = map.rows, mh = rows.length, mw = rows[0].length;
    function solid(x, y) {
      if (x < 0 || y < 0 || y >= mh || x >= mw) return false;
      return rows[y][x] === 'R' || rows[y][x] === 'T';
    }
    for (let my = 0; my < mh; my++) {
      for (let mx = 0; mx < mw; mx++) {
        const ch = rows[my][mx];
        if (ch !== 'R' && ch !== 'T') continue;
        const x = mx * TILE, y = my * TILE;
        const by = y + 16;
        const v = hash2(mx, my, seed + 61);
        const v2 = hash2(mx, my, seed + 62);
        const v3 = hash2(mx, my, seed + 63);
        const connL = solid(mx - 1, my), connR = solid(mx + 1, my), connU = solid(mx, my - 1);
        const lowRubble = (v < 0.15) && !connU;
        const h = lowRubble ? 3 + Math.floor(v2 * 3) : (ch === 'T' ? 7 + Math.floor(v * 6) : 9 + Math.floor(v * 7));
        // 投影（右下）
        g.fillStyle = 'rgba(16,12,6,.28)';
        g.beginPath();
        g.moveTo(x + 3, by - 2); g.lineTo(x + 18, by - 3); g.lineTo(x + 19, by + 3); g.lineTo(x + 3, by + 3);
        g.closePath(); g.fill();
        // 基部积沙
        fill(g, x, by - 2, 16, 2, '#b08a54');
        fill(g, x + 1, by - 3, 6 + Math.floor(v2 * 7), 1, '#c19b63');
        if (lowRubble) {
          // 低矮瓦砾段：散落砖块 + 残筋，打破整齐墙体重复感
          fill(g, x + 2 + Math.floor(v2 * 6), by - 5, 6, 3, '#6d6558');
          fill(g, x + 2 + Math.floor(v2 * 6), by - 5, 6, 1, '#8f8778');
          fill(g, x + 9 + Math.floor(v3 * 3), by - 4, 4, 3, '#5b554a');
          if (v3 > 0.5) fill(g, x + 11, by - 8, 1, 4, '#8a4b2e');
          continue;
        }
        const left = connL ? x - 1 : x + Math.floor(v2 * 2);
        const right = connR ? x + 17 : x + 16 - Math.floor(v3 * 2);
        const top = by - h;
        // 阶梯状断口轮廓
        g.save();
        g.beginPath();
        g.moveTo(left, by - 1);
        g.lineTo(left + Math.floor(v2 * 2), top + 2);
        const steps = 4, sw = (right - left) / steps;
        for (let i = 0; i < steps; i++) {
          const hh = Math.floor(hash2(mx * 7 + i, my * 5 + i, seed + 64) * 3);
          g.lineTo(left + i * sw, top - hh);
          g.lineTo(left + (i + 1) * sw, top - hh);
        }
        g.lineTo(right - Math.floor(v3 * 2), top + 2);
        g.lineTo(right, by - 1);
        g.closePath(); g.clip();
        fill(g, left, top - 2, right - left, h + 4, '#4e483d');
        fill(g, left, top - 2, right - left, 4, '#7f7768');
        fill(g, left, top - 2, right - left, 1, '#9c9382');
        for (let r = 0; r < 4; r++) {
          const yy = by - h + 1 + r * 4;
          fill(g, left, yy, right - left, 1, 'rgba(24,19,12,.34)');
          fill(g, x + (((r + Math.floor(v * 4)) & 1) ? 4 : 9), yy, 1, 4, 'rgba(24,19,12,.26)');
        }
        g.restore();
        // 钢筋 / 砖块残留（低频）
        if (v > 0.74) {
          const rx = x + 8 + Math.floor(v2 * 5);
          fill(g, rx, top - 6, 1, 7, '#8a4b2e');
          fill(g, rx, top - 6, 3, 1, '#8a4b2e');
        }
        if (v < 0.40) {
          const bx = x + 1 + Math.floor(v3 * 8);
          fill(g, bx, by - 4, 4, 3, '#665f52');
          fill(g, bx, by - 4, 4, 1, '#857d6e');
        }
      }
    }
  }

  function drawWildScrub(g, map, seed) {
    const rows = map.rows, mh = rows.length, mw = rows[0].length;
    for (let my = 0; my < mh; my++) {
      for (let mx = 0; mx < mw; mx++) {
        if (rows[my][mx] !== 'g') continue;
        drawScrub(g, mx * TILE, my * TILE, seed + 71 + mx + my);
      }
    }
  }

  function drawWildWreck(g, cx, baseY, seed) {
    // 废弃战车残骸（沙埋、锈蚀、断炮管）；baseY 为残骸底部地面线
    const cy = baseY - 11;
    g.fillStyle = 'rgba(22,16,8,.32)';
    g.beginPath(); g.ellipse(cx + 4, cy + 11, 26, 8, 0, 0, Math.PI * 2); g.fill();
    // 沙丘堆积
    g.fillStyle = '#b18b55';
    g.beginPath(); g.ellipse(cx, cy + 9, 25, 8, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#c19b63';
    g.beginPath(); g.ellipse(cx - 4, cy + 7, 15, 4, 0, 0, Math.PI * 2); g.fill();
    // 车体（倾斜的锈蚀装甲）
    g.fillStyle = '#7a472a';
    g.beginPath();
    g.moveTo(cx - 20, cy - 1); g.lineTo(cx + 12, cy - 10); g.lineTo(cx + 21, cy - 3);
    g.lineTo(cx + 16, cy + 6); g.lineTo(cx - 15, cy + 9); g.lineTo(cx - 23, cy + 4);
    g.closePath(); g.fill();
    g.fillStyle = '#a05f38';
    g.beginPath();
    g.moveTo(cx - 18, cy - 1); g.lineTo(cx + 11, cy - 9); g.lineTo(cx + 16, cy - 5);
    g.lineTo(cx - 14, cy + 2); g.closePath(); g.fill();
    // 锈斑与破口
    fill(g, cx - 12, cy + 1, 7, 3, '#55301b');
    fill(g, cx + 3, cy - 4, 5, 2, '#c98d4b');
    fill(g, cx + 13, cy - 1, 4, 4, '#4a2a18');
    // 炮塔
    g.fillStyle = '#465055';
    g.beginPath(); g.ellipse(cx - 3, cy - 6, 9, 4, -0.18, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#6f7d83';
    g.beginPath(); g.ellipse(cx - 4, cy - 8, 6, 2, -0.18, 0, Math.PI * 2); g.fill();
    // 折断的炮管
    g.strokeStyle = '#333b3f'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(cx + 4, cy - 8); g.lineTo(cx + 19, cy - 17); g.stroke();
    g.strokeStyle = '#5d6a70'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(cx + 4, cy - 9); g.lineTo(cx + 18, cy - 18); g.stroke();
    fill(g, cx + 18, cy - 19, 4, 3, '#2d3436');
    // 履带与负重轮（半埋）
    fill(g, cx - 19, cy + 5, 34, 5, '#2a2620');
    for (let i = 0; i < 5; i++) {
      fill(g, cx - 17 + i * 7, cy + 5, 4, 5, '#454a47');
      fill(g, cx - 16 + i * 7, cy + 6, 2, 2, '#6a6f67');
    }
    fill(g, cx - 10, cy + 9, 18, 2, '#b18b55');
    // 散落残片
    fill(g, cx + 24, cy + 5, 3, 2, '#7a472a');
    fill(g, cx - 26, cy - 4, 2, 2, '#5c3520');
  }

  function drawWildExit(g, cx, cy, seed) {
    // 荒野出口（X / G）：风化门柱 + 木牌
    fill(g, cx - 11, cy + 3, 22, 9, 'rgba(76,56,30,.45)');
    fill(g, cx - 12, cy - 12, 4, 24, '#5b4630');
    fill(g, cx - 12, cy - 12, 2, 24, '#826746');
    fill(g, cx + 8, cy - 12, 4, 24, '#5b4630');
    fill(g, cx + 8, cy - 12, 2, 24, '#826746');
    fill(g, cx - 14, cy - 17, 28, 6, '#3a2a19');
    fill(g, cx - 12, cy - 16, 24, 3, '#8a6a45');
    fill(g, cx - 2, cy - 15, 4, 1, '#e8dcc4');
    // 地面磨损轨迹
    fill(g, cx - 7, cy + 6, 14, 2, 'rgba(210,180,130,.35)');
    fill(g, cx - 4, cy + 10, 8, 2, 'rgba(210,180,130,.25)');
  }

  function buildWild(mapId, map, theme) {
    const rows = map.rows, mh = rows.length, mw = rows[0].length;
    const w = mw * TILE, h = mh * TILE;
    const c = makeCanvas(w, h);
    const g = c.getContext('2d');
    let seed = 211;
    for (let i = 0; i < mapId.length; i++) seed = (seed * 37 + mapId.charCodeAt(i)) >>> 0;
    const lights = [];

    // 1) 沙地基底（大尺度沙丘明暗 + Bayer 抖动）
    fillTerrain(g, w, h, ['#8b6c42', '#9d7b4b', '#ae8954', '#bc9660'], seed, 68, true);
    scatterGrains(g, w, h, seed + 2, Math.floor(w * h / 150));
    scatterRipples(g, w, h, seed + 3, Math.floor(w * h / 620));

    // 2) 沙路
    drawWildRoadTiles(g, map, seed);

    // 3) 灌木 / 枯草
    drawWildScrub(g, map, seed);

    // 4) 残垣断壁
    drawWildRuins(g, map, seed);

    // 5) 废弃战车残骸（对 D 瓦片聚类只画一次）
    const cells = {};
    for (let my = 0; my < mh; my++) {
      for (let mx = 0; mx < mw; mx++) {
        if (rows[my][mx] === 'D') cells[mx + ',' + my] = true;
      }
    }
    const seen = {};
    Object.keys(cells).forEach(function (k) {
      if (seen[k]) return;
      const parts = k.split(','); const sx = +parts[0], sy = +parts[1];
      // BFS 聚类
      const q = [[sx, sy]]; const group = [];
      seen[k] = true;
      while (q.length) {
        const cur = q.pop(); const cx = cur[0], cy = cur[1];
        group.push(cur);
        [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]].forEach(function (d) {
          const nk = (cx + d[0]) + ',' + (cy + d[1]);
          if (cells[nk] && !seen[nk]) { seen[nk] = true; q.push([cx + d[0], cy + d[1]]); }
        });
      }
      let minx = 1e9, maxx = -1e9, maxy = -1e9;
      group.forEach(function (p) {
        if (p[0] < minx) minx = p[0];
        if (p[0] > maxx) maxx = p[0];
        if (p[1] > maxy) maxy = p[1];
      });
      const ax = (minx + maxx + 1) * TILE / 2;
      const ay = (maxy + 1) * TILE;
      drawWildWreck(g, ax, ay, seed + 80);
    });

    // 6) 出口 / 路牌
    for (let my = 0; my < mh; my++) {
      for (let mx = 0; mx < mw; mx++) {
        const ch = rows[my][mx];
        if (ch === 'G' || ch === 'X') drawWildExit(g, mx * TILE + 8, my * TILE + 8, seed + 90);
      }
    }

    // 7) 荒漠边界的石壁（若地图带 #）
    for (let my = 0; my < mh; my++) {
      for (let mx = 0; mx < mw; mx++) {
        if (rows[my][mx] === '#') {
          const x = mx * TILE, y = my * TILE;
          fill(g, x, y, 16, 16, '#5b4a35');
          fill(g, x, y, 16, 3, '#7b6649');
          fill(g, x, y + 12, 16, 4, 'rgba(30,22,12,.4)');
        }
      }
    }

    return { canvas: c, cols: mw, rows: mh, theme: theme, lights: lights };
  }

  /* ---------- 远景 / 地图外背景（小地图露边时使用） ---------- */

  function buildBackdrop(theme) {
    const c = makeCanvas(VIEW_W, VIEW_H);
    const g = c.getContext('2d');
    if (theme === 'town') {
      const img = g.createImageData(VIEW_W, VIEW_H);
      const data = img.data;
      const pal = ['#2b241b', '#3a3125', '#443a2b'].map(hexToRgb);
      for (let y = 0; y < VIEW_H; y++) {
        for (let x = 0; x < VIEW_W; x++) {
          const n = vnoise(x, y, 34, 7) * 0.6 + vnoise(x, y, 11, 9) * 0.4;
          const idx = n > 0.60 + (bayer(x, y) - 0.5) * 0.12 ? 2 : (n < 0.42 ? 0 : 1);
          const col = pal[idx];
          const o = (y * VIEW_W + x) * 4;
          data[o] = col[0]; data[o + 1] = col[1]; data[o + 2] = col[2]; data[o + 3] = 255;
        }
      }
      g.putImageData(img, 0, 0);
    } else {
      // 荒野：暗化沙地 + 远处沙丘剪影
      const img = g.createImageData(VIEW_W, VIEW_H);
      const data = img.data;
      const pal = ['#5c472a', '#6d5532', '#7d633c'].map(hexToRgb);
      for (let y = 0; y < VIEW_H; y++) {
        for (let x = 0; x < VIEW_W; x++) {
          const n = vnoise(x, y, 38, 17) * 0.6 + vnoise(x, y, 12, 19) * 0.4;
          const idx = n > 0.58 + (bayer(x, y) - 0.5) * 0.14 ? 2 : (n < 0.40 ? 0 : 1);
          const col = pal[idx];
          const o = (y * VIEW_W + x) * 4;
          data[o] = col[0]; data[o + 1] = col[1]; data[o + 2] = col[2]; data[o + 3] = 255;
        }
      }
      g.putImageData(img, 0, 0);
      // 远山剪影
      g.fillStyle = 'rgba(52,40,24,.55)';
      g.beginPath();
      g.moveTo(0, 56);
      for (let x = 0; x <= VIEW_W; x += 12) {
        const yy = 46 - Math.sin(x * 0.021) * 8 - Math.sin(x * 0.052 + 1.3) * 4 - hash2(x, 3, 29) * 4;
        g.lineTo(x, yy);
      }
      g.lineTo(VIEW_W, 70); g.lineTo(0, 70); g.closePath(); g.fill();
    }
    return c;
  }

  function drawBackdrop(ctx, theme, camX, camY, map, cols, rows) {
    const mapW = cols * TILE, mapH = rows * TILE;
    const ox = -camX * TILE, oy = -camY * TILE;
    const covers = (ox <= 0 && oy <= 0 && ox + mapW >= VIEW_W && oy + mapH >= VIEW_H);
    if (covers) return;
    const key = (theme === 'wild') ? 'wild' : 'town';
    if (!backdropCache[key]) backdropCache[key] = buildBackdrop(key);
    ctx.drawImage(backdropCache[key], 0, 0);
    // 地图边沿投影，形成“地台”边缘
    ctx.fillStyle = 'rgba(0,0,0,.40)';
    if (ox > 0) ctx.fillRect(ox - 4, Math.max(0, oy), 4, Math.min(mapH, VIEW_H));
    if (oy > 0) ctx.fillRect(Math.max(0, ox), oy - 4, Math.min(mapW, VIEW_W), 4);
    if (ox + mapW < VIEW_W) ctx.fillRect(ox + mapW, Math.max(0, oy), 4, Math.min(mapH, VIEW_H));
    if (oy + mapH < VIEW_H) ctx.fillRect(Math.max(0, ox), oy + mapH, Math.min(mapW, VIEW_W), 4);
  }

  /* ---------- 对外接口 ---------- */

  function getGround(mapId, map, theme) {
    // 第一轮只覆盖 town / wild 主题；其余主题回退旧瓦片渲染
    if (theme !== 'town' && theme !== 'wild') return null;
    const key = theme + '|' + mapId;
    if (!groundCache[key]) {
      groundCache[key] = theme === 'town' ? buildTown(mapId, map, theme) : buildWild(mapId, map, theme);
    }
    return groundCache[key];
  }

  function getLights(mapId, map, theme) {
    const g = getGround(mapId, map, theme);
    return (g && g.lights) ? g.lights : [];
  }

  global.ENV = {
    TILE: TILE,
    hash2: hash2,
    rnd2: rnd2,
    vnoise: vnoise,
    quality: quality,
    getGround: getGround,
    getLights: getLights,
    drawBackdrop: drawBackdrop
  };
})(window);
