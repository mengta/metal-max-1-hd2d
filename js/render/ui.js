/* ui.js — 统一像素 UI 组件：切角面板、按钮行、像素条、文字阴影与模态暗幕
 *
 * 所有世界菜单 / 商店 / 车库 / 战斗面板 / 标题界面共用同一套视觉语言：
 *   - 2px 切角深色面板 + 1px 内描边 + 顶部高光 + 四角铆钉
 *   - 选中态沙金实底 + 左侧标记；禁用态降低对比度
 *   - 文字 1px 深色投影，整数坐标绘制，保持像素清晰
 */
(function (global) {
  'use strict';

  const W = 384, H = 216;

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  function panel(ctx, x, y, w, h, opts) {
    opts = opts || {};
    x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h);
    const cut = 2;
    ctx.save();
    // 外描边（切角）
    ctx.fillStyle = opts.outer || '#0f1313';
    ctx.beginPath();
    ctx.moveTo(x + cut, y);
    ctx.lineTo(x + w - cut, y);
    ctx.lineTo(x + w, y + cut);
    ctx.lineTo(x + w, y + h - cut);
    ctx.lineTo(x + w - cut, y + h);
    ctx.lineTo(x + cut, y + h);
    ctx.lineTo(x, y + h - cut);
    ctx.lineTo(x, y + cut);
    ctx.closePath();
    ctx.fill();
    // 内填充
    ctx.fillStyle = opts.fill || 'rgba(27,31,32,.95)';
    ctx.beginPath();
    ctx.moveTo(x + cut, y + 1);
    ctx.lineTo(x + w - cut, y + 1);
    ctx.lineTo(x + w - 1, y + cut);
    ctx.lineTo(x + w - 1, y + h - cut);
    ctx.lineTo(x + w - cut, y + h - 1);
    ctx.lineTo(x + cut, y + h - 1);
    ctx.lineTo(x + 1, y + h - cut);
    ctx.lineTo(x + 1, y + cut);
    ctx.closePath();
    ctx.fill();
    // 顶部高光 / 底部压暗 / 内描边
    ctx.fillStyle = opts.highlight || 'rgba(232,220,196,.10)';
    ctx.fillRect(x + cut, y + 1, w - cut * 2, 1);
    ctx.fillStyle = 'rgba(0,0,0,.28)';
    ctx.fillRect(x + cut, y + h - 2, w - cut * 2, 1);
    ctx.strokeStyle = opts.border || 'rgba(94,107,87,.55)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x + cut, y + 1.5);
    ctx.lineTo(x + w - cut, y + 1.5);
    ctx.lineTo(x + w - 1.5, y + cut);
    ctx.lineTo(x + w - 1.5, y + h - cut);
    ctx.lineTo(x + w - cut, y + h - 1.5);
    ctx.lineTo(x + cut, y + h - 1.5);
    ctx.lineTo(x + 1.5, y + h - cut);
    ctx.lineTo(x + 1.5, y + cut);
    ctx.closePath();
    ctx.stroke();
    // 四角铆钉
    if (opts.rivets !== false) {
      ctx.fillStyle = opts.accent || 'rgba(179,168,141,.55)';
      ctx.fillRect(x + 3, y + 3, 1, 1);
      ctx.fillRect(x + w - 4, y + 3, 1, 1);
      ctx.fillRect(x + 3, y + h - 4, 1, 1);
      ctx.fillRect(x + w - 4, y + h - 4, 1, 1);
    }
    // 可选标题栏（左侧装饰竖线 + 标题文字 + 分隔线）
    if (opts.title) {
      ctx.fillStyle = '#c98d4b';
      ctx.fillRect(x + 1, y + 5, 2, 10);
      text(ctx, opts.title, x + 8, y + 14, { size: 11, bold: true, color: '#e8b25c' });
      ctx.fillStyle = 'rgba(94,107,87,.45)';
      ctx.fillRect(x + 8, y + 19, w - 16, 1);
    }
    ctx.restore();
  }

  function dim(ctx, alpha) {
    ctx.save();
    ctx.fillStyle = 'rgba(8,10,10,' + (alpha == null ? 0.45 : alpha) + ')';
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  function text(ctx, str, x, y, opts) {
    opts = opts || {};
    str = String(str == null ? '' : str);
    ctx.save();
    const size = opts.size || 10;
    ctx.font = (opts.bold ? 'bold ' : '') + size + 'px sans-serif';
    ctx.textAlign = opts.align || 'left';
    if (opts.alpha != null) ctx.globalAlpha = opts.alpha;
    x = Math.round(x); y = Math.round(y);
    if (opts.shadow !== false) {
      ctx.fillStyle = opts.shadowColor || 'rgba(8,7,5,.9)';
      ctx.fillText(str, x + (opts.shadowX == null ? 1 : opts.shadowX), y + (opts.shadowY == null ? 1 : opts.shadowY));
    }
    ctx.fillStyle = opts.color || '#e8dcc4';
    ctx.fillText(str, x, y);
    ctx.restore();
  }

  function truncate(ctx, str, maxWidth, font) {
    str = String(str == null ? '' : str);
    ctx.save();
    ctx.font = font || '10px sans-serif';
    if (ctx.measureText(str).width <= maxWidth) { ctx.restore(); return str; }
    let lo = 0, hi = str.length;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (ctx.measureText(str.slice(0, mid) + '…').width <= maxWidth) lo = mid;
      else hi = mid - 1;
    }
    ctx.restore();
    return str.slice(0, lo) + '…';
  }

  function wrapText(ctx, str, maxWidth, font) {
    str = String(str == null ? '' : str);
    const lines = [];
    ctx.save();
    ctx.font = font || '10px sans-serif';
    let cur = '';
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      if (ch === '\n') { lines.push(cur); cur = ''; continue; }
      const test = cur + ch;
      if (cur && ctx.measureText(test).width > maxWidth) {
        lines.push(cur);
        cur = ch;
      } else {
        cur = test;
      }
    }
    if (cur) lines.push(cur);
    ctx.restore();
    return lines.length ? lines : [''];
  }

  function button(ctx, rect, label, opts) {
    opts = opts || {};
    const x = Math.round(rect[0]), y = Math.round(rect[1]);
    const w = Math.round(rect[2]), h = Math.round(rect[3]);
    const sel = !!opts.selected;
    const disabled = !!opts.disabled;
    ctx.save();
    // 外框
    ctx.fillStyle = '#101414';
    ctx.fillRect(x, y, w, h);
    // 内填充
    ctx.fillStyle = sel ? '#c98d4b' : (disabled ? 'rgba(37,43,44,.72)' : '#2a3233');
    ctx.fillRect(x + 1, y + 1, w - 2, h - 2);
    // 顶部高光 / 底部暗边
    ctx.fillStyle = sel ? 'rgba(255,226,170,.45)' : 'rgba(232,220,196,.09)';
    ctx.fillRect(x + 1, y + 1, w - 2, 1);
    ctx.fillStyle = sel ? 'rgba(74,40,16,.35)' : 'rgba(0,0,0,.35)';
    ctx.fillRect(x + 1, y + h - 2, w - 2, 1);
    // 选中左侧标记
    if (sel) {
      ctx.fillStyle = '#fff1c9';
      ctx.fillRect(x + 4, y + Math.floor(h / 2) - 2, 2, 4);
    }
    const size = opts.size || (h >= 20 ? 10 : 9);
    const tx = opts.center ? x + w / 2 : x + (sel ? 9 : 8);
    text(ctx, label, tx, y + Math.floor(h / 2) + 4, {
      size: size,
      bold: !!opts.bold,
      align: opts.center ? 'center' : 'left',
      color: disabled ? '#7b7361' : (sel ? '#1b1f20' : (opts.color || '#e8dcc4')),
      shadow: !sel
    });
    ctx.restore();
  }

  function bar(ctx, x, y, w, h, ratio, color) {
    x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h);
    ctx.save();
    ctx.fillStyle = '#101414';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#2c3334';
    ctx.fillRect(x + 1, y + 1, w - 2, h - 2);
    const fw = Math.round((w - 2) * clamp(ratio || 0, 0, 1));
    if (fw > 0) {
      ctx.fillStyle = color || '#e89a4a';
      ctx.fillRect(x + 1, y + 1, fw, h - 2);
      ctx.fillStyle = 'rgba(255,255,255,.22)';
      ctx.fillRect(x + 1, y + 1, fw, 1);
    }
    ctx.restore();
  }

  global.UI = {
    panel: panel,
    dim: dim,
    text: text,
    truncate: truncate,
    wrapText: wrapText,
    button: button,
    bar: bar
  };
})(window);
