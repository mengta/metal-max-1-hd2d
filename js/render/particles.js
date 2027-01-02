/* particles.js — 粒子层：固定容量对象池（环境风沙 / 尘粒 / 炊烟 + 通用爆发粒子）
 *
 * 约束：
 *  - 粒子数量有硬上限，槽位复用，不随时间无限创建
 *  - 环境粒子按“主题 + 地图 ID”确定性初始化，不依赖每帧随机
 *  - 低画质档关闭环境粒子
 */
(function (global) {
  'use strict';

  const VIEW_W = 384, VIEW_H = 216;
  const MAX_STREAK = 48;
  const MAX_MOTE = 16;
  const MAX_SMOKE = 8;
  const MAX_BURST = 64;

  let curTheme = '';
  let curMap = '';
  let curQuality = '';
  let emitter = { x: 60, y: 16 };
  let streaks = [];
  let motes = [];
  let smoke = [];
  let burstPool = null;
  let burstSeed = 1;

  function hash2(x, y, seed) {
    let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul((seed | 0) + 1, 2246822519)) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  function mapSeed(id) {
    let s = 7;
    for (let i = 0; i < id.length; i++) s = (s * 31 + id.charCodeAt(i)) >>> 0;
    return s;
  }
  function quality() {
    if (global.ENV && global.ENV.quality) return global.ENV.quality();
    return 'medium';
  }

  function findEmitter(map) {
    if (!map || !map.rows) return { x: 60, y: 16 };
    let sx = 0, sy = 0, n = 0;
    for (let y = 0; y < map.rows.length; y++) {
      for (let x = 0; x < map.rows[y].length; x++) {
        if (map.rows[y][x] === 'i') { sx += x; sy += y; n++; }
      }
    }
    if (!n) return { x: 60, y: 16 };
    return { x: (sx / n) * 16 + 23, y: (sy / n) * 16 - 22 };
  }

  function configure(theme, mapId, map) {
    const q = quality();
    if (theme === curTheme && mapId === curMap && q === curQuality) return;
    curTheme = theme; curMap = mapId; curQuality = q;
    streaks = []; motes = []; smoke = [];
    const seed = mapSeed(mapId || '');
    if (theme === 'wild') {
      const nStreak = q === 'low' ? 0 : (q === 'high' ? 42 : 26);
      for (let i = 0; i < nStreak; i++) {
        streaks.push({
          x: hash2(i, 1, seed) * VIEW_W,
          y: hash2(i, 2, seed) * VIEW_H,
          len: 2 + Math.floor(hash2(i, 3, seed) * 5),
          speed: 26 + hash2(i, 4, seed) * 46,
          alpha: 0.10 + hash2(i, 5, seed) * 0.16,
          wob: hash2(i, 6, seed) * 6.283,
          wrap: 0
        });
      }
      // 低对比度沙尘团（大颗粒，极低透明度）
      const nDust = q === 'low' ? 0 : (q === 'high' ? 5 : 2);
      for (let i = 0; i < nDust; i++) {
        motes.push({
          x: hash2(i, 11, seed + 3) * VIEW_W,
          y: hash2(i, 12, seed + 3) * VIEW_H,
          speed: 10 + hash2(i, 13, seed) * 14,
          alpha: 0.045 + hash2(i, 14, seed) * 0.03,
          size: 3 + Math.floor(hash2(i, 15, seed) * 2),
          phase: hash2(i, 16, seed) * 6.283
        });
      }
    } else if (theme === 'town') {
      emitter = findEmitter(map);
      const nMote = q === 'low' ? 0 : (q === 'high' ? 14 : 8);
      for (let i = 0; i < nMote; i++) {
        motes.push({
          x: hash2(i, 21, seed) * VIEW_W,
          y: hash2(i, 22, seed) * VIEW_H,
          speed: 4 + hash2(i, 23, seed) * 7,
          alpha: 0.14 + hash2(i, 24, seed) * 0.12,
          size: 1,
          phase: hash2(i, 25, seed) * 6.283
        });
      }
      const nSmoke = q === 'low' ? 0 : (q === 'high' ? 6 : 4);
      for (let i = 0; i < nSmoke; i++) {
        smoke.push({ offset: i / Math.max(1, nSmoke), drift: (hash2(i, 31, seed) - 0.5) * 8 });
      }
    } else if (theme === 'dungeon') {
      // 地牢悬浮尘埃：数量克制、低透明度，不遮挡角色
      const nMote = q === 'low' ? 0 : (q === 'high' ? 14 : 8);
      for (let i = 0; i < nMote; i++) {
        motes.push({
          x: hash2(i, 41, seed) * VIEW_W,
          y: hash2(i, 42, seed) * VIEW_H,
          speed: 2 + hash2(i, 43, seed) * 5,
          alpha: 0.10 + hash2(i, 44, seed) * 0.10,
          size: 1,
          phase: hash2(i, 45, seed) * 6.283
        });
      }
    }
  }

  function burstPoolInit() {
    if (burstPool) return;
    burstPool = [];
    for (let i = 0; i < MAX_BURST; i++) {
      burstPool.push({ active: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, maxLife: 1, size: 1, color: '#e8dcc4', gravity: 0 });
    }
  }

  function burst(wx, wy, count, opts) {
    burstPoolInit();
    opts = opts || {};
    const colors = opts.colors || ['#e8dcc4', '#c98d4b', '#b3a88d'];
    const speed = opts.speed == null ? 26 : opts.speed;
    const life = opts.life == null ? 0.45 : opts.life;
    const size = opts.size == null ? 2 : opts.size;
    const grav = opts.gravity == null ? 24 : opts.gravity;
    let created = 0;
    for (let i = 0; i < burstPool.length && created < count; i++) {
      const p = burstPool[i];
      if (p.active) continue;
      const a = hash2(burstSeed, i, 3) * 6.283;
      const sp = speed * (0.45 + hash2(burstSeed, i, 4) * 0.8);
      p.active = true;
      p.x = wx + (hash2(burstSeed, i, 5) - 0.5) * (opts.spread || 4);
      p.y = wy + (hash2(burstSeed, i, 6) - 0.5) * (opts.spread || 4);
      p.vx = Math.cos(a) * sp + (opts.vx || 0);
      p.vy = Math.sin(a) * sp * 0.65 + (opts.vy || 0) - 8;
      p.maxLife = life * (0.6 + hash2(burstSeed, i, 7) * 0.8);
      p.life = p.maxLife;
      p.size = size;
      p.color = colors[i % colors.length];
      p.gravity = grav;
      created++;
    }
    burstSeed++;
  }

  function clearBurst() {
    if (!burstPool) return;
    for (let i = 0; i < burstPool.length; i++) burstPool[i].active = false;
  }

  function updateBurst(dt) {
    if (!burstPool || !(dt > 0)) return;
    for (let i = 0; i < burstPool.length; i++) {
      const p = burstPool[i];
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) { p.active = false; continue; }
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
  }

  function drawBurst(ctx, camX, camY) {
    if (!burstPool) return;
    ctx.save();
    for (let i = 0; i < burstPool.length; i++) {
      const p = burstPool[i];
      if (!p.active) continue;
      const sx = Math.round(p.x - (camX || 0) * 16), sy = Math.round(p.y - (camY || 0) * 16);
      if (sx < -8 || sy < -8 || sx > VIEW_W + 8 || sy > VIEW_H + 8) continue;
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life / p.maxLife));
      ctx.fillStyle = p.color;
      ctx.fillRect(sx, sy, p.size, p.size);
    }
    ctx.restore();
  }

  // 仅环境粒子（风沙/浮尘/炊烟）的推进；不含通用爆发池，供战斗场景独立调用
  function updateAmbient(dt) {
    if (!(dt > 0)) return;
    const q = quality();
    // 风沙条带（屏幕空间，向左吹）
    for (let i = 0; i < streaks.length; i++) {
      const s = streaks[i];
      s.x -= s.speed * dt;
      if (s.x < -s.len - 2) {
        s.wrap++;
        s.x = VIEW_W + hash2(i, s.wrap, 91) * 36;
        s.y = hash2(i, s.wrap, 93) * VIEW_H;
      }
    }
    // 尘粒 / 浮尘
    for (let i = 0; i < motes.length; i++) {
      const m = motes[i];
      if (curTheme === 'wild') {
        m.x -= m.speed * dt;
        m.y += Math.sin((m.phase || 0) + m.x * 0.03) * 3 * dt;
        if (m.x < -6) { m.x = VIEW_W + hash2(i, 77, 95) * 20; }
      } else if (curTheme === 'town') {
        m.x += Math.cos(m.phase + m.y * 0.04) * m.speed * dt;
        m.y += Math.sin(m.phase + m.x * 0.05) * m.speed * 0.5 * dt;
        if (m.x < -2) m.x = VIEW_W + 2;
        if (m.x > VIEW_W + 2) m.x = -2;
        if (m.y < -2) m.y = VIEW_H + 2;
        if (m.y > VIEW_H + 2) m.y = -2;
      } else {
        // dungeon：缓慢上浮飘尘
        m.x += Math.sin(m.phase + m.y * 0.03) * m.speed * 0.6 * dt;
        m.y -= m.speed * 0.5 * dt;
        if (m.y < -2) { m.y = VIEW_H + 2; m.x = (m.x * 1.37 + 53) % VIEW_W; }
      }
    }
    // 低画质下避免保留未消费的环境粒子
    if (q === 'low') { streaks.length = 0; }
  }

  function update(dt) {
    updateAmbient(dt);
    // 通用爆发粒子
    updateBurst(dt);
  }

  // 仅环境粒子绘制（不含爆发池），供战斗背景使用；世界场景仍用 draw() 一并绘制
  function drawAmbient(ctx, theme, camX, camY, time) {
    drawAmbientBody(ctx, theme, camX, camY, time);
  }

  function draw(ctx, theme, camX, camY, time) {
    drawAmbientBody(ctx, theme, camX, camY, time);
    // 通用爆发粒子（世界坐标 -> 屏幕坐标）
    drawBurst(ctx, camX, camY);
  }

  function drawAmbientBody(ctx, theme, camX, camY, time) {
    if (theme === 'wild') {
      // 风沙条带
      if (streaks.length) {
        ctx.save();
        for (let i = 0; i < streaks.length; i++) {
          const s = streaks[i];
          const yy = s.y + Math.sin(time * 2.1 + s.wob) * 2;
          ctx.fillStyle = 'rgba(244,220,170,' + s.alpha.toFixed(3) + ')';
          ctx.fillRect(Math.round(s.x), Math.round(yy), s.len, 1);
        }
        ctx.restore();
      }
      // 沙尘团
      for (let i = 0; i < motes.length; i++) {
        const m = motes[i];
        ctx.fillStyle = 'rgba(226,196,146,' + m.alpha.toFixed(3) + ')';
        ctx.fillRect(Math.round(m.x), Math.round(m.y + Math.sin(time * 0.7 + m.phase) * 3), m.size, m.size);
      }
    } else if (theme === 'dungeon') {
      // 地牢飘尘（冷色微光）
      for (let i = 0; i < motes.length; i++) {
        const m = motes[i];
        const al = m.alpha * (0.65 + 0.35 * Math.sin(time * 0.8 + m.phase));
        ctx.fillStyle = 'rgba(188,224,214,' + al.toFixed(3) + ')';
        ctx.fillRect(Math.round(m.x), Math.round(m.y), 1, 1);
      }
    } else if (theme === 'town') {
      // 浮尘
      for (let i = 0; i < motes.length; i++) {
        const m = motes[i];
        const al = m.alpha * (0.7 + 0.3 * Math.sin(time * 0.9 + m.phase));
        ctx.fillStyle = 'rgba(246,228,188,' + al.toFixed(3) + ')';
        ctx.fillRect(Math.round(m.x), Math.round(m.y), 1, 1);
      }
      // 客栈烟囱炊烟（固定数量，周期上升）
      if (smoke.length) {
        const ex = emitter.x - camX * 16, ey = emitter.y - camY * 16;
        for (let i = 0; i < smoke.length; i++) {
          const s = smoke[i];
          const period = 4.2;
          const t = ((time + s.offset * period) % period) / period; // 0..1
          const rise = t * 34;
          const drift = s.drift * t + Math.sin(t * 5.2 + i) * 2.2;
          const size = 2 + Math.floor(t * 4);
          const alpha = Math.max(0, 0.22 * (1 - t) * (t < 0.12 ? t / 0.12 : 1));
          if (alpha <= 0.004) continue;
          ctx.fillStyle = 'rgba(214,204,188,' + alpha.toFixed(3) + ')';
          const px = Math.round(ex + drift), py = Math.round(ey - rise);
          ctx.fillRect(px, py, size, size);
          ctx.fillRect(px - 1, py + 1, size + 2, Math.max(1, size - 1));
        }
      }
    }
  }

  global.Particles = {
    configure: configure,
    update: update,
    updateAmbient: updateAmbient,
    draw: draw,
    drawAmbient: drawAmbient,
    burst: burst,
    updateBurst: updateBurst,
    drawBurst: drawBurst,
    clearBurst: clearBurst,
    /* 仅供测试/诊断：当前活跃粒子数 */
    count: function () {
      let n = streaks.length + motes.length + smoke.length;
      if (burstPool) for (let i = 0; i < burstPool.length; i++) if (burstPool[i].active) n++;
      return n;
    }
  };
})(window);
