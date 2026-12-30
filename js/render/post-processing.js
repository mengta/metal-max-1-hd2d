/* post-processing.js — 后处理层：暗角 / 轻度热浪气氛（按画质档开关）
 *
 * 只做整帧低开销合成：暗角为缓存贴图；热浪为少量半透明渐变带，
 * 不对精灵做模糊、不做逐像素处理，确保像素边缘保持清晰。
 */
(function (global) {
  'use strict';

  const VIEW_W = 384, VIEW_H = 216;
  const vignetteCache = {};
  const gradeCache = {};

  function makeGrade(theme) {
    const key = theme === 'wild' ? 'wild' : (theme === 'dungeon' ? 'dungeon' : 'town');
    if (gradeCache[key]) return gradeCache[key];
    const c = document.createElement('canvas');
    c.width = VIEW_W; c.height = VIEW_H;
    const g = c.getContext('2d');
    const grad = g.createLinearGradient(0, 0, VIEW_W, VIEW_H);
    if (key === 'dungeon') {
      grad.addColorStop(0, 'rgba(86,156,160,0.20)');
      grad.addColorStop(0.55, 'rgba(30,44,48,0.10)');
      grad.addColorStop(1, 'rgba(4,10,12,0.34)');
    } else if (key === 'wild') {
      grad.addColorStop(0, 'rgba(255,190,112,0.20)');
      grad.addColorStop(0.55, 'rgba(150,110,70,0.08)');
      grad.addColorStop(1, 'rgba(48,34,22,0.24)');
    } else {
      grad.addColorStop(0, 'rgba(255,198,132,0.18)');
      grad.addColorStop(0.55, 'rgba(150,120,86,0.08)');
      grad.addColorStop(1, 'rgba(36,52,66,0.22)');
    }
    g.fillStyle = grad;
    g.fillRect(0, 0, VIEW_W, VIEW_H);
    gradeCache[key] = c;
    return c;
  }

  function makeVignette(theme) {
    const key = theme === 'wild' ? 'wild' : (theme === 'dungeon' ? 'dungeon' : 'town');
    if (vignetteCache[key]) return vignetteCache[key];
    const c = document.createElement('canvas');
    c.width = VIEW_W; c.height = VIEW_H;
    const g = c.getContext('2d');
    const cx = VIEW_W / 2, cy = VIEW_H / 2;
    const grad = g.createRadialGradient(cx, cy, 70, cx, cy, 236);
    if (key === 'dungeon') {
      grad.addColorStop(0, 'rgba(4,6,8,0)');
      grad.addColorStop(0.62, 'rgba(4,6,8,0.18)');
      grad.addColorStop(1, 'rgba(4,6,8,0.56)');
    } else if (key === 'wild') {
      grad.addColorStop(0, 'rgba(30,18,8,0)');
      grad.addColorStop(0.62, 'rgba(30,18,8,0.12)');
      grad.addColorStop(1, 'rgba(22,12,5,0.46)');
    } else {
      grad.addColorStop(0, 'rgba(24,16,8,0)');
      grad.addColorStop(0.64, 'rgba(24,16,8,0.10)');
      grad.addColorStop(1, 'rgba(20,12,6,0.40)');
    }
    g.fillStyle = grad;
    g.fillRect(0, 0, VIEW_W, VIEW_H);
    vignetteCache[key] = c;
    return c;
  }

  function qualityOf(opts) {
    if (opts && opts.quality) return opts.quality;
    if (global.ENV && global.ENV.quality) return global.ENV.quality();
    return 'medium';
  }

  const PostFX = {
    apply: function (ctx, opts) {
      opts = opts || {};
      const q = qualityOf(opts);
      if (q === 'low') return; // 低画质关闭后处理
      const theme = opts.theme || 'town';
      const time = opts.time || 0;

      // 轻度热浪：仅荒野，用极低透明度暖色波带暗示空气扰动
      if (theme === 'wild' && q !== 'low') {
        const bands = q === 'high' ? 4 : 2;
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        for (let i = 0; i < bands; i++) {
          const yy = 14 + i * 15 + Math.sin(time * 0.9 + i * 1.7) * 1.5;
          const alpha = (q === 'high' ? 0.055 : 0.032) * (0.7 + 0.3 * Math.sin(time * 1.3 + i));
          ctx.fillStyle = 'rgba(255,214,150,' + alpha.toFixed(3) + ')';
          ctx.fillRect(0, Math.round(yy), VIEW_W, 4);
        }
        ctx.restore();
      }

      // 主题统一调色（低强度 soft-light，不制造过曝 Bloom）
      ctx.save();
      ctx.globalCompositeOperation = 'soft-light';
      ctx.globalAlpha = q === 'high' ? 0.75 : 0.55;
      ctx.drawImage(makeGrade(theme), 0, 0);
      ctx.restore();

      // 暗角
      ctx.save();
      ctx.globalAlpha = q === 'high' ? 1 : 0.85;
      ctx.drawImage(makeVignette(theme), 0, 0);
      ctx.restore();
    }
  };

  global.PostFX = PostFX;
})(window);
