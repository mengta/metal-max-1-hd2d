// environment.js — 原创程序化环境：多层视差背景、地面细节、道路、装饰与角色/战车绘制
(function (global) {
  'use strict';

  const W = 384, H = 216;

  // 简单确定性随机（同一地图帧稳定，不随刷新乱跳）
  function hash(n) {
    const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  }

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  const Env = {
    time: 0,
    update(dt) { this.time += dt; },

    draw(ctx, map, cam, state) {
      const theme = map.theme;
      if (theme === 'town') this.town(ctx, map, cam, state);
      else if (theme === 'dungeon') this.dungeon(ctx, map, cam, state);
      else this.wild(ctx, map, cam, state);
    },

    // 公共：世界坐标 → 屏幕
    sx(cam, wx) { return Math.round(wx - cam.x); },
    sy(cam, wy) { return Math.round(wy - cam.y); },

    // 柔和的接触阴影，避免像素精灵“浮在地面上”
    shadow(ctx, x, y, rx, ry, a) {
      if (global.Lighting && global.Lighting.groundShadow) {
        global.Lighting.groundShadow(ctx, x, y, rx, ry, a);
        return;
      }
      ctx.fillStyle = 'rgba(15,10,5,' + a + ')';
      ctx.beginPath();
      ctx.ellipse(Math.round(x), Math.round(y), rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
    },

    /* ================= 荒野 ================= */
    wild(ctx, map, cam, state) {
      const horizon = 92;
      // 天空（黄昏土橙色，呼应废土）
      const sky = ctx.createLinearGradient(0, 0, 0, horizon + 20);
      sky.addColorStop(0, '#2a2018');
      sky.addColorStop(0.55, '#6b4a2e');
      sky.addColorStop(1, '#b07a45');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, W, horizon + 20);

      // 低垂太阳 / 霾光
      const sunX = W - (cam.x * 0.04) % 120;
      ctx.fillStyle = 'rgba(255,214,140,.35)';
      ctx.beginPath(); ctx.arc(sunX, 64, 22, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,232,180,.5)';
      ctx.beginPath(); ctx.arc(sunX, 64, 12, 0, Math.PI * 2); ctx.fill();

      // 远山（视差 0.15）
      this.hills(ctx, cam, 0.15, 78, '#3b2c20', 26, 11);
      this.hills(ctx, cam, 0.3, 86, '#4a3524', 18, 29);

      // 地面
      ctx.fillStyle = '#6f5636';
      ctx.fillRect(0, horizon + 8, W, H - horizon);
      const groundGrad = ctx.createLinearGradient(0, horizon, 0, H);
      groundGrad.addColorStop(0, 'rgba(190,140,80,.25)');
      groundGrad.addColorStop(1, 'rgba(35,24,14,.45)');
      ctx.fillStyle = groundGrad;
      ctx.fillRect(0, horizon + 8, W, H - horizon);

      // 网格路面细点（视差 1.0）
      const x0 = Math.floor(cam.x / 16) * 16;
      for (let wx = x0; wx < cam.x + W + 16; wx += 16) {
        const sx = this.sx(cam, wx);
        for (let wy = horizon + 14; wy < H; wy += 12) {
          const n = hash(wx * 0.7 + wy * 1.3);
          if (n > 0.72) {
            ctx.fillStyle = n > 0.88 ? 'rgba(40,28,16,.35)' : 'rgba(220,178,118,.18)';
            ctx.fillRect(sx + Math.floor(n * 10), wy + Math.floor(hash(wx + wy) * 8), 2, 1);
          }
        }
      }

      // 连续土路与车辙：沿地图主路在地表层绘制，宽度随屏幕距离轻微收窄
      this.dirtRoad(ctx, map, cam, horizon);

      // 装饰：枯树、石柱、仙人掌、碎石、残骸（按世界格确定性分布）
      const tx0 = Math.floor(cam.x / 48) - 1, tx1 = Math.ceil((cam.x + W) / 48) + 1;
      const ty0 = Math.floor((cam.y - 20) / 48), ty1 = Math.ceil((cam.y + H) / 48);
      for (let gx = tx0; gx <= tx1; gx++) {
        for (let gy = ty0; gy <= ty1; gy++) {
          const h = hash(gx * 3.1 + gy * 7.7);
          if (h < 0.30) continue;
          const wx = gx * 48 + 24 + (hash(gx * 13 + gy) - 0.5) * 26;
          const wy = gy * 48 + 30 + (hash(gx + gy * 19) - 0.5) * 20;
          const sx = this.sx(cam, wx), sy = this.sy(cam, wy);
          if (sy < horizon + 10 || sy > H + 20) continue;
          if (map.blockedAt && map.blockedAt(wx, wy)) continue;
          const kind = Math.floor(h * 100) % 5;
          if (kind === 0) this.deadTree(ctx, sx, sy, 1 + (h > .8 ? 1 : 0));
          else if (kind === 1) this.rock(ctx, sx, sy, h);
          else if (kind === 2) this.cactus(ctx, sx, sy);
          else if (kind === 3) this.bones(ctx, sx, sy, h);
          else this.rubble(ctx, sx, sy, h);
        }
      }

      // 地块装饰（道路 / 草地 / 沙地裂缝）
      if (map.tiles) this.tiles(ctx, map, cam, horizon);

      // 建筑 / 入口 / 招牌（世界对象）
      this.structures(ctx, map, cam, state);

      // 暗角
      this.vignette(ctx);
    },

    dirtRoad(ctx, map, cam, horizon) {
      if (!map.road || !map.road.length) return;
      const pts = map.road;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      // 深棕路床 + 浅土路面
      for (let pass = 0; pass < 2; pass++) {
        ctx.beginPath();
        let started = false;
        for (let i = 0; i < pts.length; i++) {
          const p = pts[i];
          const x = this.sx(cam, p.x), y = this.sy(cam, p.y);
          if (x < -80 || x > W + 80 || y < horizon || y > H + 30) { started = false; continue; }
          if (!started) { ctx.moveTo(x, y); started = true; }
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = pass === 0 ? 'rgba(74,52,31,.58)' : 'rgba(143,103,58,.42)';
        ctx.lineWidth = pass === 0 ? 30 : 22;
        ctx.stroke();
      }
      // 两道断续车辙（相对道路法线偏移）
      ctx.strokeStyle = 'rgba(54,38,22,.34)';
      ctx.lineWidth = 2;
      ctx.setLineDash([10, 13]);
      ctx.lineDashOffset = -(cam.x * 0.7 + cam.y * 0.3) % 23;
      for (let side = -1; side <= 1; side += 2) {
        ctx.beginPath();
        let started = false;
        for (let i = 0; i < pts.length; i++) {
          const p = pts[i];
          const prev = pts[Math.max(0, i - 1)], next = pts[Math.min(pts.length - 1, i + 1)];
          let dx = next.x - prev.x, dy = next.y - prev.y;
          const len = Math.hypot(dx, dy) || 1;
          dx /= len; dy /= len;
          const nx = -dy * 7 * side, ny = dx * 7 * side;
          const x = this.sx(cam, p.x + nx), y = this.sy(cam, p.y + ny);
          if (x < -40 || x > W + 40 || y < horizon || y > H + 20) { started = false; continue; }
          if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.restore();
    },

    hills(ctx, cam, par, baseY, color, amp, seed) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(0, H);
      for (let x = 0; x <= W; x += 8) {
        const wx = x + cam.x * par;
        const y = baseY + Math.sin(wx * 0.018 + seed) * amp + Math.sin(wx * 0.041 + seed * 2) * amp * .35;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
    },

    deadTree(ctx, x, y, scale) {
      ctx.save(); ctx.translate(Math.round(x), Math.round(y)); ctx.scale(scale, scale);
      this.shadow(ctx, 0, 2, 9, 3, .25);
      ctx.fillStyle = '#3a2819';
      ctx.fillRect(-2, -24, 4, 25);
      ctx.fillRect(-1, -20, 2, 20);
      ctx.strokeStyle = '#3a2819'; ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -17); ctx.lineTo(-9, -25); ctx.lineTo(-12, -30);
      ctx.moveTo(1, -14); ctx.lineTo(9, -21); ctx.lineTo(12, -27);
      ctx.moveTo(0, -22); ctx.lineTo(5, -29);
      ctx.stroke();
      ctx.restore();
    },
    rock(ctx, x, y, h) {
      this.shadow(ctx, x, y + 2, 8, 3, .22);
      ctx.fillStyle = '#5d5145';
      ctx.beginPath();
      ctx.moveTo(x - 8, y); ctx.lineTo(x - 5, y - 6 - h * 3); ctx.lineTo(x + 2, y - 8);
      ctx.lineTo(x + 8, y - 2); ctx.lineTo(x + 7, y); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#7a6b59'; ctx.fillRect(x - 4, y - 5, 4, 2);
    },
    cactus(ctx, x, y) {
      this.shadow(ctx, x, y + 1, 7, 2, .2);
      ctx.fillStyle = '#476b36';
      ctx.fillRect(x - 2, y - 18, 4, 19);
      ctx.fillRect(x - 8, y - 13, 3, 7); ctx.fillRect(x - 8, y - 14, 6, 3);
      ctx.fillRect(x + 5, y - 11, 3, 6); ctx.fillRect(x + 2, y - 12, 6, 3);
      ctx.fillStyle = '#6f9a52'; ctx.fillRect(x - 1, y - 17, 1, 16);
    },
    bones(ctx, x, y, h) {
      this.shadow(ctx, x, y + 1, 8, 2, .18);
      ctx.strokeStyle = '#d8cbb6'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(x - 7, y); ctx.lineTo(x + 6, y - 2); ctx.stroke();
      ctx.fillStyle = '#d8cbb6'; ctx.fillRect(x + 5, y - 5, 4, 4);
      ctx.fillStyle = '#2a2018'; ctx.fillRect(x + 6, y - 4, 1, 1);
      if (h > .5) { ctx.fillRect(x - 5, y - 3, 2, 2); }
    },
    rubble(ctx, x, y, h) {
      this.shadow(ctx, x, y + 1, 10, 3, .18);
      ctx.fillStyle = '#4b3a28';
      ctx.fillRect(x - 8, y - 3, 5, 3); ctx.fillRect(x - 2, y - 5, 7, 5); ctx.fillRect(x + 6, y - 2, 4, 2);
      ctx.fillStyle = '#6b5538'; ctx.fillRect(x - 1, y - 4, 3, 1);
    },

    /* ================= 城镇 ================= */
    town(ctx, map, cam, state) {
      // 天空与城墙
      const sky = ctx.createLinearGradient(0, 0, 0, 110);
      sky.addColorStop(0, '#33261a'); sky.addColorStop(1, '#8a5e38');
      ctx.fillStyle = sky; ctx.fillRect(0, 0, W, 110);
      ctx.fillStyle = '#4a3524'; ctx.fillRect(0, 82, W, 24);
      ctx.fillStyle = '#5c452c';
      const bx0 = Math.floor(cam.x / 24) * 24;
      for (let wx = bx0; wx < cam.x + W; wx += 24) {
        ctx.fillRect(this.sx(cam, wx), 78, 12, 6);
      }
      // 地面石板
      ctx.fillStyle = '#6b5a43'; ctx.fillRect(0, 102, W, H - 102);
      const x0 = Math.floor(cam.x / 18) * 18;
      for (let wx = x0; wx < cam.x + W + 18; wx += 18) {
        const sx = this.sx(cam, wx);
        ctx.strokeStyle = 'rgba(35,25,16,.35)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(sx, 102); ctx.lineTo(sx - 8, H); ctx.stroke();
      }
      for (let y = 112; y < H; y += 14) {
        ctx.strokeStyle = 'rgba(35,25,16,.25)';
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
      }
      this.dirtRoad(ctx, map, cam, 102);

      // 建筑（确定性）
      if (map.buildings) {
        map.buildings.forEach((b, i) => {
          const sx = this.sx(cam, b.x), sy = this.sy(cam, b.y);
          if (sx < -140 || sx > W + 40) return;
          this.house(ctx, sx, sy, b.w, b.h, b.roof, i);
        });
      }
      // 井、摊位、灯柱等街道装饰
      const props = map.props || [];
      props.forEach(p => {
        const sx = this.sx(cam, p.x), sy = this.sy(cam, p.y);
        if (p.type === 'well') this.well(ctx, sx, sy);
        if (p.type === 'stall') this.stall(ctx, sx, sy, p.color);
        if (p.type === 'lamp') this.lamp(ctx, sx, sy, this.time + p.x);
        if (p.type === 'crate') this.crate(ctx, sx, sy);
      });
      this.structures(ctx, map, cam, state);
      this.vignette(ctx, .28);
    },

    house(ctx, x, y, w, h, roof, seed) {
      this.shadow(ctx, x + w / 2, y + 4, w / 2, 6, .28);
      // 墙体
      ctx.fillStyle = '#8a6a48'; ctx.fillRect(x, y - h, w, h);
      ctx.fillStyle = '#73563a'; ctx.fillRect(x, y - h, w, 4);
      // 木梁
      ctx.fillStyle = '#5c4028';
      ctx.fillRect(x, y - h + 12, w, 3); ctx.fillRect(x + 5, y - h, 3, h); ctx.fillRect(x + w - 8, y - h, 3, h);
      // 屋顶
      ctx.fillStyle = roof || '#7a3b2c';
      ctx.beginPath();
      ctx.moveTo(x - 6, y - h); ctx.lineTo(x + w / 2, y - h - 20); ctx.lineTo(x + w + 6, y - h);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(0,0,0,.22)';
      ctx.beginPath();
      ctx.moveTo(x + w / 2, y - h - 20); ctx.lineTo(x + w + 6, y - h); ctx.lineTo(x + w, y - h);
      ctx.closePath(); ctx.fill();
      // 门 / 窗
      ctx.fillStyle = '#3a2818'; ctx.fillRect(x + w / 2 - 6, y - 20, 12, 20);
      ctx.fillStyle = '#e8b84a'; ctx.fillRect(x + w / 2 - 4, y - 17, 3, 3);
      ctx.fillStyle = '#2b3a44'; ctx.fillRect(x + 8, y - h + 18, 12, 10);
      ctx.fillRect(x + w - 20, y - h + 18, 12, 10);
      ctx.fillStyle = 'rgba(255,210,120,.55)'; ctx.fillRect(x + 9, y - h + 19, 10, 8);
      ctx.fillRect(x + w - 19, y - h + 19, 10, 8);
    },
    well(ctx, x, y) {
      this.shadow(ctx, x, y + 2, 12, 4, .25);
      ctx.fillStyle = '#6b6256'; ctx.fillRect(x - 10, y - 8, 20, 9);
      ctx.fillStyle = '#3d4a52'; ctx.fillRect(x - 7, y - 6, 14, 5);
      ctx.strokeStyle = '#4a3524'; ctx.lineWidth = 2; ctx.beginPath();
      ctx.moveTo(x - 8, y - 8); ctx.lineTo(x - 8, y - 22); ctx.moveTo(x + 8, y - 8); ctx.lineTo(x + 8, y - 22);
      ctx.stroke();
      ctx.fillStyle = '#7a3b2c'; ctx.beginPath(); ctx.moveTo(x - 12, y - 22); ctx.lineTo(x, y - 29); ctx.lineTo(x + 12, y - 22); ctx.fill();
    },
    stall(ctx, x, y, color) {
      this.shadow(ctx, x, y + 2, 18, 4, .22);
      ctx.fillStyle = '#5c4028'; ctx.fillRect(x - 14, y - 12, 28, 13);
      ctx.fillStyle = color || '#9c5424';
      for (let i = -14; i < 14; i += 7) ctx.fillRect(x + i, y - 22, 6, 8);
      ctx.fillStyle = '#e8dcc4'; ctx.fillRect(x - 12, y - 10, 24, 3);
      ctx.fillStyle = '#b3402f'; ctx.fillRect(x - 8, y - 7, 4, 4);
      ctx.fillStyle = '#6f9a52'; ctx.fillRect(x - 1, y - 7, 5, 4);
      ctx.fillStyle = '#e8b84a'; ctx.fillRect(x + 6, y - 7, 4, 4);
    },
    lamp(ctx, x, y, t) {
      ctx.fillStyle = '#2a2018'; ctx.fillRect(x - 1, y - 28, 2, 29);
      const flick = .75 + Math.sin(t * 5) * .08 + hash(Math.floor(t * 3)) * .1;
      const glow = ctx.createRadialGradient(x, y - 30, 1, x, y - 30, 16);
      glow.addColorStop(0, 'rgba(255,214,120,' + (.5 * flick) + ')');
      glow.addColorStop(1, 'rgba(255,180,80,0)');
      ctx.fillStyle = glow; ctx.fillRect(x - 16, y - 46, 32, 32);
      ctx.fillStyle = '#ffd257'; ctx.fillRect(x - 3, y - 32, 6, 5);
      ctx.fillStyle = '#3a2818'; ctx.fillRect(x - 4, y - 33, 8, 2);
    },
    crate(ctx, x, y) {
      this.shadow(ctx, x, y + 1, 8, 3, .2);
      ctx.fillStyle = '#7a5632'; ctx.fillRect(x - 7, y - 9, 14, 10);
      ctx.strokeStyle = '#4a3524'; ctx.strokeRect(x - 6.5, y - 8.5, 13, 9);
      ctx.beginPath(); ctx.moveTo(x - 7, y - 9); ctx.lineTo(x + 7, y + 1); ctx.moveTo(x + 7, y - 9); ctx.lineTo(x - 7, y + 1); ctx.stroke();
    },

    /* ================= 地牢 / 工厂 ================= */
    dungeon(ctx, map, cam, state) {
      const horizon = 88;
      ctx.fillStyle = '#1c2529'; ctx.fillRect(0, 0, W, H);
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, '#263238'); g.addColorStop(.6, '#202a2e'); g.addColorStop(1, '#141b1e');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

      // 远景工业管道与墙板（视差 .4）
      const off = (cam.x * .4) % 64;
      for (let x = -off - 64; x < W + 64; x += 64) {
        ctx.fillStyle = '#182125'; ctx.fillRect(x, 18, 58, 72);
        ctx.fillStyle = '#2d3b40'; ctx.fillRect(x, 18, 58, 3);
        ctx.fillStyle = '#34454b'; ctx.fillRect(x + 8, 30, 42, 5);
        ctx.fillRect(x + 8, 62, 42, 4);
        ctx.fillStyle = '#11181a'; ctx.fillRect(x + 14, 42, 30, 14);
      }
      // 天花板管道
      ctx.fillStyle = '#11181a'; ctx.fillRect(0, 0, W, 14);
      ctx.fillStyle = '#334248'; ctx.fillRect(0, 5, W, 4);
      const pipeOff = (cam.x * .7) % 48;
      for (let x = -pipeOff; x < W; x += 48) {
        ctx.fillStyle = '#46575e'; ctx.fillRect(x, 2, 12, 10);
        ctx.fillStyle = '#6b7b80'; ctx.fillRect(x + 2, 3, 8, 2);
      }

      // 金属地面网格
      ctx.fillStyle = '#242f34'; ctx.fillRect(0, horizon + 8, W, H - horizon);
      const x0 = Math.floor(cam.x / 24) * 24;
      for (let wx = x0; wx < cam.x + W + 24; wx += 24) {
        const sx = this.sx(cam, wx);
        ctx.strokeStyle = 'rgba(8,12,14,.55)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(sx, horizon + 8); ctx.lineTo(sx - 18, H); ctx.stroke();
        ctx.fillStyle = 'rgba(120,150,155,.08)'; ctx.fillRect(sx + 2, horizon + 12, 2, H - horizon);
      }
      for (let y = horizon + 18; y < H; y += 18) {
        ctx.strokeStyle = 'rgba(8,12,14,.45)';
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
      }
      // 警示条纹带
      ctx.save();
      ctx.beginPath(); ctx.rect(0, horizon + 8, W, 5); ctx.clip();
      for (let x = -((cam.x) % 16) - 16; x < W; x += 16) {
        ctx.fillStyle = '#a87c2a'; ctx.fillRect(x, horizon + 8, 8, 5);
        ctx.fillStyle = '#1b1f20'; ctx.fillRect(x + 8, horizon + 8, 8, 5);
      }
      ctx.restore();

      // 机器、货箱、油桶、链条（确定性）
      const tx0 = Math.floor(cam.x / 56) - 1, tx1 = Math.ceil((cam.x + W) / 56) + 1;
      for (let gx = tx0; gx <= tx1; gx++) {
        const wx = gx * 56 + 28;
        const wy = 126 + hash(gx * 3.7) * 54;
        const sx = this.sx(cam, wx), sy = this.sy(cam, wy);
        if (map.blockedAt && map.blockedAt(wx, wy)) continue;
        const h = hash(gx * 9.1 + 2);
        if (h < .33) this.crate(ctx, sx, sy);
        else if (h < .58) this.barrel(ctx, sx, sy);
        else if (h < .8) this.machine(ctx, sx, sy, this.time + gx);
        else this.chain(ctx, sx, sy);
      }
      this.structures(ctx, map, cam, state);
      this.vignette(ctx, .34);
    },

    barrel(ctx, x, y) {
      this.shadow(ctx, x, y + 1, 8, 3, .25);
      ctx.fillStyle = '#7a4a2a'; ctx.fillRect(x - 7, y - 14, 14, 15);
      ctx.fillStyle = '#9c6338'; ctx.fillRect(x - 6, y - 13, 3, 13);
      ctx.fillStyle = '#3a2818'; ctx.fillRect(x - 7, y - 10, 14, 2); ctx.fillRect(x - 7, y - 4, 14, 2);
      ctx.fillStyle = '#c98d4b'; ctx.fillRect(x - 2, y - 9, 4, 4);
    },
    machine(ctx, x, y, t) {
      this.shadow(ctx, x, y + 2, 16, 4, .3);
      ctx.fillStyle = '#39484e'; ctx.fillRect(x - 15, y - 24, 30, 26);
      ctx.fillStyle = '#4b5c63'; ctx.fillRect(x - 13, y - 22, 26, 4);
      ctx.fillStyle = '#202a2e'; ctx.fillRect(x - 10, y - 16, 20, 9);
      const blink = Math.sin(t * 4) > 0;
      ctx.fillStyle = blink ? '#e85a4a' : '#7a2b22'; ctx.fillRect(x - 7, y - 13, 4, 4);
      ctx.fillStyle = '#7fb7b8'; ctx.fillRect(x, y - 13, 5, 4);
      ctx.fillStyle = '#141b1e'; ctx.fillRect(x - 15, y - 3, 30, 3);
    },
    chain(ctx, x, y) {
      ctx.strokeStyle = '#6b777c'; ctx.lineWidth = 2;
      for (let i = 0; i < 5; i++) {
        ctx.beginPath(); ctx.ellipse(x, y - 4 - i * 5, 3, 4, 0, 0, Math.PI * 2); ctx.stroke();
      }
    },

    /* ================= 通用：地图物件 / 出入口 ================= */
    structures(ctx, map, cam, state) {
      const list = map.structures || [];
      list.forEach(s => {
        const x = this.sx(cam, s.x), y = this.sy(cam, s.y);
        if (x < -100 || x > W + 100) return;
        if (s.type === 'entrance') {
          // 门洞 / 通道入口
          ctx.fillStyle = '#120e0a';
          ctx.fillRect(x - 14, y - 34, 28, 34);
          ctx.fillStyle = '#5c452c';
          ctx.fillRect(x - 17, y - 37, 34, 5);
          ctx.fillRect(x - 17, y - 34, 4, 34);
          ctx.fillRect(x + 13, y - 34, 4, 34);
          ctx.fillStyle = 'rgba(255,210,120,.18)';
          ctx.fillRect(x - 12, y - 30, 24, 30);
        } else if (s.type === 'sign') {
          ctx.fillStyle = '#5c4028'; ctx.fillRect(x - 2, y - 18, 4, 18);
          ctx.fillStyle = '#9c7444'; ctx.fillRect(x - 14, y - 30, 28, 14);
          ctx.strokeStyle = '#4a3524'; ctx.strokeRect(x - 13.5, y - 29.5, 27, 13);
          ctx.fillStyle = '#4a3524'; ctx.fillRect(x - 9, y - 25, 18, 2); ctx.fillRect(x - 9, y - 20, 13, 2);
        } else if (s.type === 'shop') {
          // 商店门面（与 town house 区分：大招牌 + 橱窗）
          ctx.fillStyle = '#8a6a48'; ctx.fillRect(x - 34, y - 46, 68, 46);
          ctx.fillStyle = '#7a3b2c';
          ctx.beginPath(); ctx.moveTo(x - 39, y - 46); ctx.lineTo(x, y - 64); ctx.lineTo(x + 39, y - 46); ctx.fill();
          ctx.fillStyle = '#e8b84a'; ctx.fillRect(x - 30, y - 42, 60, 12);
          ctx.fillStyle = '#3a2818'; ctx.fillRect(x - 24, y - 26, 22, 26); ctx.fillRect(x + 4, y - 26, 22, 26);
          ctx.fillStyle = 'rgba(255,225,150,.45)'; ctx.fillRect(x - 22, y - 24, 18, 22); ctx.fillRect(x + 6, y - 24, 18, 22);
          ctx.fillStyle = '#4a3524'; ctx.fillRect(x - 2, y - 26, 4, 26);
        } else if (s.type === 'inn') {
          ctx.fillStyle = '#7d6040'; ctx.fillRect(x - 30, y - 44, 60, 44);
          ctx.fillStyle = '#5c3a2a';
          ctx.beginPath(); ctx.moveTo(x - 35, y - 44); ctx.lineTo(x, y - 60); ctx.lineTo(x + 35, y - 44); ctx.fill();
          ctx.fillStyle = '#2b3a44'; ctx.fillRect(x - 24, y - 34, 14, 12); ctx.fillRect(x + 10, y - 34, 14, 12);
          ctx.fillStyle = '#3a2818'; ctx.fillRect(x - 7, y - 22, 14, 22);
          ctx.fillStyle = '#e8b84a'; ctx.fillRect(x - 26, y - 40, 52, 8);
        } else if (s.type === 'garage') {
          ctx.fillStyle = '#59646a'; ctx.fillRect(x - 36, y - 38, 72, 38);
          ctx.fillStyle = '#394348'; ctx.fillRect(x - 32, y - 32, 64, 32);
          ctx.strokeStyle = '#222a2e'; ctx.lineWidth = 2;
          for (let yy = -28; yy < 0; yy += 7) { ctx.beginPath(); ctx.moveTo(x - 32, y + yy); ctx.lineTo(x + 32, y + yy); ctx.stroke(); }
          ctx.fillStyle = '#e8b84a'; ctx.fillRect(x - 30, y - 44, 60, 8);
        } else if (s.type === 'bounty') {
          ctx.fillStyle = '#6e5636'; ctx.fillRect(x - 20, y - 34, 40, 34);
          ctx.fillStyle = '#3a2818'; ctx.fillRect(x - 14, y - 28, 28, 28);
          ctx.fillStyle = '#d8cbb6'; ctx.fillRect(x - 10, y - 24, 20, 16);
          ctx.fillStyle = '#b3402f'; ctx.font = 'bold 12px sans-serif'; ctx.textAlign = 'center';
          ctx.fillText('!', x, y - 11); ctx.textAlign = 'left';
        }
      });
    },

    tiles(ctx, map, cam, horizon) {
      // 简单地块纹理：草地 / 沙地裂缝 / 水，按 32px 格确定性绘制
      const ts = 32;
      const x0 = Math.floor(cam.x / ts) - 1, x1 = Math.ceil((cam.x + W) / ts) + 1;
      const y0 = Math.floor(cam.y / ts) - 1, y1 = Math.ceil((cam.y + H) / ts) + 1;
      for (let gx = x0; gx <= x1; gx++) {
        for (let gy = y0; gy <= y1; gy++) {
          const t = map.tileAt ? map.tileAt(gx, gy) : 0;
          if (!t) continue;
          const sx = this.sx(cam, gx * ts), sy = this.sy(cam, gy * ts);
          if (sy < horizon - 4) continue;
          if (t === 2) {
            ctx.fillStyle = '#315c68'; ctx.fillRect(sx, sy, ts, ts);
            ctx.fillStyle = 'rgba(160,220,220,.25)';
            ctx.fillRect(sx + 4, sy + 8 + Math.sin(this.time + gx) * 2, 18, 1);
          } else if (t === 1) {
            ctx.fillStyle = 'rgba(58,92,48,.35)'; ctx.fillRect(sx, sy, ts, ts);
            ctx.fillStyle = '#6f9a52';
            for (let i = 0; i < 4; i++) ctx.fillRect(sx + hash(gx * 7 + i) * 28, sy + hash(gy * 5 + i) * 28, 2, 3);
          }
        }
      }
    },

    vignette(ctx, alpha) {
      const a = alpha == null ? .32 : alpha;
      const g = ctx.createRadialGradient(W / 2, H / 2, 90, W / 2, H / 2, 230);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(1, 'rgba(10,7,4,' + a + ')');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    },

    /* ================= 角色 / 战车绘制（HD-2D 地面接触） ================= */
    drawActor(ctx, spriteId, x, y, scale, flip, opts) {
      opts = opts || {};
      const sp = global.SPRITES.get(spriteId);
      if (!sp) return;
      const w = sp.w * scale, h = sp.h * scale;
      if (opts.shadow !== false) this.shadow(ctx, x + w / 2, y + h - 1, w * .42, 4 * scale / 3, .28);
      ctx.save();
      if (opts.alpha != null) ctx.globalAlpha = opts.alpha;
      global.SPRITES.draw(ctx, sp, x, y, scale, flip);
      ctx.restore();
      // 受击闪白：按精灵轮廓着色，避免包围盒白块
      if (opts.flash > 0) {
        const tinted = global.SPRITES.tint(sp, '#fff4d0');
        ctx.save();
        ctx.globalAlpha = Math.min(.72, opts.flash * 2.4);
        if (flip) {
          ctx.translate(x + w, y); ctx.scale(-1, 1); ctx.drawImage(tinted, 0, 0, w, h);
        } else ctx.drawImage(tinted, x, y, w, h);
        ctx.restore();
      }
    },

    drawTank(ctx, chassis, x, y, scale, flip, opts) {
      opts = opts || {};
      const id = 'tank_' + chassis;
      const sp = global.SPRITES.get(id);
      if (!sp) return;
      const w = sp.w * scale, h = sp.h * scale;
      this.shadow(ctx, x + w / 2, y + h - 1, w * .46, 5 * scale / 3, .32);
      ctx.save();
      if (opts.alpha != null) ctx.globalAlpha = opts.alpha;
      global.SPRITES.draw(ctx, sp, x, y, scale, flip);
      ctx.restore();
      if (opts.flash > 0) {
        const tinted = global.SPRITES.tint(sp, '#fff4d0');
        ctx.save();
        ctx.globalAlpha = Math.min(.72, opts.flash * 2.4);
        if (flip) {
          ctx.translate(x + w, y); ctx.scale(-1, 1); ctx.drawImage(tinted, 0, 0, w, h);
        } else ctx.drawImage(tinted, x, y, w, h);
        ctx.restore();
      }
      // 损坏冒烟
      if (opts.broken) {
        for (let i = 0; i < 3; i++) {
          const t = (this.time * .7 + i * .33) % 1;
          ctx.fillStyle = 'rgba(60,55,50,' + (.5 * (1 - t)) + ')';
          ctx.beginPath();
          ctx.arc(x + w * .5 + Math.sin(t * 8 + i) * 4, y - t * 18, 3 + t * 4, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  };

  global.Environment = Env;
})(window);
