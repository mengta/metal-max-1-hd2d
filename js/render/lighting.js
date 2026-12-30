/* lighting.js — 统一光照层：环境光 / 方向光叠加 / 点光源 / 柔光
 *
 * 所有场景通过同一 API 注册光源，不再在各场景写临时光照：
 *   Lighting.beginFrame();
 *   Lighting.add({x, y, radius, color, intensity, flicker});
 *   Lighting.render(ctx, {theme, camX, camY, time, quality});
 * 坐标均为世界像素坐标；光源贴图按颜色缓存，绘制阶段只做 drawImage。
 */
(function (global) {
  'use strict';

  const VIEW_W = 384, VIEW_H = 216;
  const GLOW_SIZE = 96;
  const glowCache = {};
  const ambientCache = {};
  const lights = [];

  function hexToRgb(hex) {
    const h = String(hex).replace('#', '');
    const s = h.length === 3 ? h.split('').map(function (c) { return c + c; }).join('') : h;
    const n = parseInt(s, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function makeGlow(color) {
    const key = String(color);
    if (glowCache[key]) return glowCache[key];
    const c = document.createElement('canvas');
    c.width = GLOW_SIZE; c.height = GLOW_SIZE;
    const g = c.getContext('2d');
    const rgb = hexToRgb(color);
    const r = GLOW_SIZE / 2;
    const grad = g.createRadialGradient(r, r, 0, r, r, r);
    grad.addColorStop(0, 'rgba(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ',0.62)');
    grad.addColorStop(0.32, 'rgba(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ',0.30)');
    grad.addColorStop(0.65, 'rgba(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ',0.09)');
    grad.addColorStop(1, 'rgba(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ',0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, GLOW_SIZE, GLOW_SIZE);
    glowCache[key] = c;
    return c;
  }

  function makeAmbient(theme) {
    const key = theme === 'dungeon' ? 'dungeon' : (theme === 'wild' ? 'wild' : 'town');
    if (ambientCache[key]) return ambientCache[key];
    const c = document.createElement('canvas');
    c.width = VIEW_W; c.height = VIEW_H;
    const g = c.getContext('2d');
    const grad = g.createLinearGradient(0, 0, VIEW_W, VIEW_H);
    if (key === 'town') {
      grad.addColorStop(0, 'rgba(255,205,140,0.34)');
      grad.addColorStop(0.5, 'rgba(180,140,100,0.10)');
      grad.addColorStop(1, 'rgba(48,60,78,0.30)');
    } else if (key === 'wild') {
      grad.addColorStop(0, 'rgba(255,196,120,0.36)');
      grad.addColorStop(0.55, 'rgba(160,120,80,0.12)');
      grad.addColorStop(1, 'rgba(52,38,26,0.34)');
    } else {
      grad.addColorStop(0, 'rgba(120,180,190,0.20)');
      grad.addColorStop(0.5, 'rgba(40,60,70,0.10)');
      grad.addColorStop(1, 'rgba(8,10,14,0.38)');
    }
    g.fillStyle = grad;
    g.fillRect(0, 0, VIEW_W, VIEW_H);
    ambientCache[key] = c;
    return c;
  }

  function qualityOf(opts) {
    if (opts && opts.quality) return opts.quality;
    if (global.ENV && global.ENV.quality) return global.ENV.quality();
    return 'medium';
  }

  const Lighting = {
    /* 像素阶梯接触阴影：按整数行填充，边缘保持硬像素，不做抗锯齿模糊 */
    groundShadow: function (ctx, cx, cy, rx, ry, alpha) {
      const r = Math.max(1, Math.round(ry));
      ctx.fillStyle = 'rgba(12,9,5,' + (alpha == null ? 0.34 : alpha) + ')';
      for (let dy = -r; dy <= r; dy++) {
        const t = dy / (r + 0.5);
        const w = Math.round(rx * Math.sqrt(Math.max(0, 1 - t * t)));
        if (w > 0) ctx.fillRect(Math.round(cx - w), Math.round(cy + dy), w * 2, 1);
      }
    },
    /* 光源列表在每帧开始时清空，由场景注册 */
    beginFrame: function () { lights.length = 0; },
    add: function (light) {
      if (!light || !(light.radius > 0)) return;
      lights.push(light);
    },
    render: function (ctx, opts) {
      opts = opts || {};
      const theme = opts.theme || 'town';
      const camX = opts.camX || 0, camY = opts.camY || 0;
      const time = opts.time || 0;
      const q = qualityOf(opts);

      // 环境光 / 方向光：低画质关闭
      if (q !== 'low') {
        ctx.save();
        ctx.globalCompositeOperation = 'soft-light';
        ctx.globalAlpha = q === 'high' ? 0.54 : 0.42;
        ctx.drawImage(makeAmbient(theme), 0, 0);
        ctx.restore();
      }

      // 点光源与柔光：低画质关闭
      if (q !== 'low' && lights.length) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const baseAlpha = q === 'high' ? 1.0 : 0.9;
        for (let i = 0; i < lights.length; i++) {
          const l = lights[i];
          const sx = l.x - camX * 16, sy = l.y - camY * 16;
          const r = l.radius;
          if (sx + r < 0 || sy + r < 0 || sx - r > VIEW_W || sy - r > VIEW_H) continue;
          let k = (l.intensity == null ? 0.35 : l.intensity) * baseAlpha;
          if (l.flicker) {
            const ph = (l.x * 0.13 + l.y * 0.29) % 6.283;
            k *= 1 + l.flicker * Math.sin(time * 5.2 + ph);
          }
          ctx.globalAlpha = Math.max(0, Math.min(1, k));
          ctx.drawImage(makeGlow(l.color || '#ffc070'), sx - r, sy - r, r * 2, r * 2);
        }
        ctx.restore();
      }
    }
  };

  global.Lighting = Lighting;
})(window);
