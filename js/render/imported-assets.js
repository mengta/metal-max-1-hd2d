/* imported-assets.js — 已核验 CC0 导入素材预加载（Kenney）
 *
 * 素材来源与许可：assets/index/assets.manifest.json / assets/sources/sources.md（全部 CC0 1.0）
 * 约束：只加载 16px 原生瓦片与经评估的素材；像素绘制严格最近邻（不缩放平滑）。
 * 可通过设置「素材：导入/原创」一键回退到程序绘制（assetsSkin: 'classic'）。
 */
(function (global) {
  'use strict';

  // 兼容根目录页面（index.html）与 test/ 子目录页面（smoke.html）
  const inTestDir = typeof location !== 'undefined' && /\/test\//.test(location.pathname);
  const BASE = inTestDir ? '../' : '';

  const SRC = {
    factory: 'assets/raw/kenney-tiny-factory/Tilemap/tilemap_packed.png',
    town: 'assets/raw/kenney-tiny-town/Tilemap/tilemap_packed.png',
    dungeon: 'assets/raw/kenney-tiny-dungeon/Tilemap/tilemap_packed.png',
    dirtTile: 'assets/raw/kenney-top-down-shooter/PNG/Tiles/tile_05.png'
  };

  const images = {};
  const listeners = [];
  let loaded = 0;
  const total = Object.keys(SRC).length;
  let ready = false;
  let roadPatternTile = null;

  function skinEnabled() {
    try {
      const s = global.SAVE && global.SAVE.getSettings ? global.SAVE.getSettings() : null;
      return !s || s.assetsSkin !== 'classic';
    } catch (e) { return true; }
  }

  function finishOne() {
    loaded++;
    if (loaded >= total && !ready) {
      ready = Object.keys(images).length >= 3; // 至少核心三张图集加载成功
      if (ready) {
        refresh();
        while (listeners.length) { try { listeners.shift()(); } catch (e) {} }
      }
    }
  }

  function refresh() {
    roadPatternTile = null;
    if (global.ENV && global.ENV.invalidateCache) global.ENV.invalidateCache();
  }

  function get(name) { return images[name] || null; }

  function tile(ctx, img, col, row, x, y, size) {
    if (!img) return false;
    size = size || 16;
    ctx.drawImage(img, col * 16, row * 16, 16, 16, Math.round(x), Math.round(y), size, size);
    return true;
  }

  /* 把 64×64 的 Kenney 土路瓦片按 4:1 最近邻降采样为 16×16，并调色贴近现有路面（#8d6e46） */
  function getRoadPatternTile() {
    if (roadPatternTile) return roadPatternTile;
    const img = images.dirtTile;
    if (!img) return null;
    const c = document.createElement('canvas');
    c.width = 16; c.height = 16;
    const g = c.getContext('2d');
    g.imageSmoothingEnabled = false;
    g.drawImage(img, 0, 0, 16, 16);
    // 统一到现有土路色阶：乘色 + 轻微暖调，避免生硬的高饱和橙
    g.globalCompositeOperation = 'multiply';
    g.fillStyle = '#b99a72';
    g.fillRect(0, 0, 16, 16);
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = 'rgba(60,44,26,.18)';
    g.fillRect(0, 0, 16, 16);
    roadPatternTile = c;
    return c;
  }

  if (typeof Image !== 'undefined') {
    Object.keys(SRC).forEach(function (key) {
      const img = new Image();
      img.onload = function () { images[key] = img; finishOne(); };
      img.onerror = function () { finishOne(); };
      img.src = BASE + SRC[key];
    });
  }

  global.IMPORTED_ASSETS = {
    SRC: SRC,
    get: get,
    tile: tile,
    isReady: function () { return ready; },
    enabled: skinEnabled,
    refresh: refresh,
    getRoadPatternTile: getRoadPatternTile,
    whenReady: function (fn) { if (ready) fn(); else listeners.push(fn); }
  };
})(window);
