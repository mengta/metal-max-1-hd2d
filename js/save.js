/* save.js — 浏览器本地存档（localStorage），含旧格式存档自动迁移补齐 */
(function (global) {
  'use strict';
  const KEY = 'mm1hd2d_save_v1';

  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  // 生成一辆战车底盘实例；chassisId 缺失或非法时回落到侦察战车
  function makeTank(chassisId) {
    const DATA = global.GAME_DATA;
    const def = DATA.tankDefs[chassisId] || DATA.tankDefs.scout;
    const id = DATA.tankDefs[chassisId] ? chassisId : 'scout';
    const weapons = { main: 'cannon', sub: def.slots.sub ? 'mg' : null };
    return {
      chassis: id,
      aboard: false,
      broken: false,
      hp: def.maxHp,
      maxHp: def.maxHp,
      armor: def.maxArmor,
      maxArmor: def.maxArmor,
      capacity: def.capacity,
      weapons: weapons
    };
  }

  function freshState() {
    const party = clone(global.GAME_DATA.party);
    const map = global.MAPS.get('town');
    party.hunter.equip = { weapon: null, armor: null };
    party.dog.equip = { weapon: null, armor: null };
    const t0 = makeTank('scout');
    return {
      hunter: party.hunter,
      dog: party.dog,
      items: clone(global.GAME_DATA.startItems),
      gear: clone(global.GAME_DATA.startGear),
      tanks: [t0],
      activeTank: 0,
      tank: t0,                 // 当前出战底盘（与 tanks[activeTank] 同一引用，便于战斗 / 世界代码直接读取）
      tankBag: {},              // 购入但尚未装车的战车武器 { weaponId: count }
      map: 'town',
      x: map.spawn.x,
      y: map.spawn.y,
      flags: { bossDefeated: false },
      kills: 0,
      playSeconds: 0
    };
  }

  function normalizeTank(t) {
    const DATA = global.GAME_DATA;
    if (!t || typeof t !== 'object') t = makeTank('scout');
    const def = DATA.tankDefs[t.chassis] || DATA.tankDefs.scout;
    if (!DATA.tankDefs[t.chassis]) t.chassis = 'scout';
    if (t.aboard === undefined) t.aboard = false;
    if (t.broken === undefined) t.broken = false;
    t.maxHp = def.maxHp;
    t.hp = (t.hp === null || t.hp === undefined) ? t.maxHp : Math.min(Math.max(0, t.hp), t.maxHp);
    t.maxArmor = def.maxArmor;
    t.armor = (t.armor === null || t.armor === undefined) ? t.maxArmor : Math.min(Math.max(0, t.armor), t.maxArmor);
    t.capacity = def.capacity;
    if (!t.weapons || typeof t.weapons !== 'object') t.weapons = { main: 'cannon', sub: null };
    if (t.weapons.main === undefined) t.weapons.main = null;
    if (t.weapons.sub === undefined) t.weapons.sub = null;
    // 底盘不支持的槽位强制清空
    if (!DATA.chassisSlotOk(t.chassis, 'main')) t.weapons.main = null;
    if (!DATA.chassisSlotOk(t.chassis, 'sub')) t.weapons.sub = null;
    // 武器 id 非法则清空
    if (t.weapons.main && !DATA.tankWeapons[t.weapons.main]) t.weapons.main = null;
    if (t.weapons.sub && !DATA.tankWeapons[t.weapons.sub]) t.weapons.sub = null;
    if (t.broken) t.aboard = false;
    return t;
  }

  // 旧存档迁移：缺失字段补默认值；已有值一律保留，不覆盖
  function migrate(s) {
    ['hunter', 'dog'].forEach(function (k) {
      if (!s[k]) return;
      if (!s[k].equip || typeof s[k].equip !== 'object') s[k].equip = { weapon: null, armor: null };
      if (s[k].equip.weapon === undefined) s[k].equip.weapon = null;
      if (s[k].equip.armor === undefined) s[k].equip.armor = null;
    });

    if (!s.gear || typeof s.gear !== 'object') s.gear = clone(global.GAME_DATA.startGear);
    // 清理无效库存条目，补齐计数
    Object.keys(s.gear).forEach(function (id) {
      if (!global.GAME_DATA.gear[id] || !(s.gear[id] > 0)) delete s.gear[id];
    });

    // 战车武器背包
    if (!s.tankBag || typeof s.tankBag !== 'object') s.tankBag = {};
    Object.keys(s.tankBag).forEach(function (id) {
      if (!global.GAME_DATA.tankWeapons[id] || !(s.tankBag[id] > 0)) delete s.tankBag[id];
    });

    // 旧档只有单个 s.tank；迁移为 tanks 数组
    if (!Array.isArray(s.tanks)) {
      const legacy = (s.tank && typeof s.tank === 'object') ? s.tank : null;
      s.tanks = [legacy ? legacy : makeTank('scout')];
    }
    if (!(s.activeTank >= 0) || s.activeTank >= s.tanks.length) s.activeTank = 0;
    s.tanks = s.tanks.map(normalizeTank);
    s.tank = s.tanks[s.activeTank];

    if (!s.flags || typeof s.flags !== 'object') s.flags = { bossDefeated: false };
    if (s.kills === undefined) s.kills = 0;
    if (s.playSeconds === undefined) s.playSeconds = 0;
  }

  function save(state) {
    try {
      // 存档时去掉临时别名 tank，以 tanks + activeTank 为准
      const copy = JSON.parse(JSON.stringify(state));
      delete copy.tank;
      localStorage.setItem(KEY, JSON.stringify(copy));
      return true;
    } catch (e) { return false; }
  }

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return null;
      const s = JSON.parse(raw);
      if (!s || !s.hunter || !s.dog) return null;
      migrate(s);
      return s;
    } catch (e) { return null; }
  }

  function hasSave() { return load() !== null; }

  function clear() {
    try { localStorage.removeItem(KEY); } catch (e) {}
  }

  global.SAVE = {
    save: save, load: load, hasSave: hasSave, clear: clear,
    freshState: freshState, migrate: migrate, makeTank: makeTank
  };
})(window);
