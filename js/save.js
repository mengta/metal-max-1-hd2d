/* save.js — 浏览器本地存档（localStorage），三槽隔离 + 旧单档自动迁移，含旧格式存档字段补齐 */
(function (global) {
  'use strict';

  // 槽位数常量化；槽位 key 前缀 mm1hd2d_save_v1_slot_<index>
  const SLOT_COUNT = 3;
  const LEGACY_KEY = 'mm1hd2d_save_v1'; // 旧单档 key，首次加载时自动迁入 0 号槽
  const SETTINGS_KEY = 'mm1hd2d_settings_v1'; // 音频 / 界面偏好（全局，独立于三槽存档）

  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  // 音频 / 界面偏好默认值；volume 为 0~1，muted 布尔；touch 为触屏方向键显隐（auto 自动检测 / on 强制显示 / off 强制隐藏）；
  // quality 为画质档位（low / medium / high），控制环境粒子 / 光照 / 后处理；旧档 / 缺失字段一律补齐，已有值保留
  const TOUCH_MODES = ['auto', 'on', 'off'];
  const QUALITY_MODES = ['low', 'medium', 'high'];
  const ASSET_SKINS = ['imported', 'classic'];
  const DEFAULT_SETTINGS = { muted: false, volume: 0.8, touch: 'auto', quality: 'medium', assetsSkin: 'imported' };

  function normalizeSettings(input) {
    const out = clone(DEFAULT_SETTINGS);
    if (input && typeof input === 'object') {
      out.muted = !!input.muted;
      let v = Number(input.volume);
      if (!(v >= 0)) v = DEFAULT_SETTINGS.volume;
      out.volume = Math.max(0, Math.min(1, v));
      out.touch = TOUCH_MODES.indexOf(input.touch) >= 0 ? input.touch : DEFAULT_SETTINGS.touch;
      out.quality = QUALITY_MODES.indexOf(input.quality) >= 0 ? input.quality : DEFAULT_SETTINGS.quality;
      out.assetsSkin = ASSET_SKINS.indexOf(input.assetsSkin) >= 0 ? input.assetsSkin : DEFAULT_SETTINGS.assetsSkin;
    }
    return out;
  }

  // 读取全局偏好（独立 localStorage 键）；读取失败时回落到默认值
  function getSettings() {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (!raw) return clone(DEFAULT_SETTINGS);
      return normalizeSettings(JSON.parse(raw));
    } catch (e) { return clone(DEFAULT_SETTINGS); }
  }

  // 写入全局偏好；合并现有值后持久化
  function saveSettings(patch) {
    const next = normalizeSettings(Object.assign(getSettings(), patch || {}));
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(next)); } catch (e) {}
    return next;
  }

  const DEFAULT_FLAGS = {
    bossDefeated: false,
    metElder: false,
    reportedCleared: false,
    storyComplete: false,
    postStarted: false,
    wardenDefeated: false,
    postComplete: false,
    warlordDefeated: false
  };

  // 生成一辆战车底盘实例；chassisId 缺失或非法时回落到侦察战车
  function makeTank(chassisId) {
    const DATA = global.GAME_DATA;
    const def = DATA.tankDefs[chassisId] || DATA.tankDefs.scout;
    const id = DATA.tankDefs[chassisId] ? chassisId : 'scout';
    const weapons = { main: 'cannon', sub: def.slots.sub ? 'mg' : null, se: null };
    const defaultPaint = (DATA.paints && DATA.paints[0]) ? DATA.paints[0].id : 'olive';
    const tank = {
      chassis: id,
      name: def.name,
      paint: defaultPaint,
      aboard: false,
      broken: false,
      hp: def.maxHp,
      maxHp: def.maxHp,
      armor: def.maxArmor,
      maxArmor: def.maxArmor,
      capacity: def.capacity,
      weapons: weapons,
      mods: { engine: 0, armor: 0, hp: 0, se: 0, fireCtl: 0, sensor: 0, seRack: 0 }
    };
    DATA.applyTankDerived(tank);
    // 初始满弹；主炮 / SE 备弹挂在战车实例上，副炮机枪不耗弹；ammoId 记录备弹对应的武器 id
    tank.ammo = DATA.tankAmmoFull(tank);
    tank.ammoId = { main: tank.weapons.main, se: tank.weapons.se };
    return tank;
  }

  function freshSideQuests() {
    const out = {};
    (global.GAME_DATA.sideQuests || []).forEach(function (sq) {
      out[sq.id] = { state: 'available', progress: 0, reached: false, claimed: false };
    });
    return out;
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
      formation: [0],           // 出战编队：战车索引数组；其余为后备车
      tank: t0,                 // 当前出战底盘（与 tanks[activeTank] 同一引用，便于战斗 / 世界代码直接读取）
      tankBag: {},              // 购入但尚未装车的战车武器 { weaponId: count }
      bountyClaims: {},         // 赏金首奖励领取标记 { enemyId: true }；与 bounties 击败记录分离
      map: 'town',
      x: map.spawn.x,
      y: map.spawn.y,
      flags: clone(DEFAULT_FLAGS),
      bounties: {},             // 赏金首击败记录 { enemyId: true }
      sideQuests: freshSideQuests(), // 支线委托状态（独立于主线 flags 与赏金记录）
      kills: 0,
      playSeconds: 0,
      settings: clone(DEFAULT_SETTINGS) // 音频偏好默认值；全局设置键为运行时权威来源
    };
  }

  function normalizeTank(t) {
    const DATA = global.GAME_DATA;
    if (!t || typeof t !== 'object') t = makeTank('scout');
    const def = DATA.tankDefs[t.chassis] || DATA.tankDefs.scout;
    if (!DATA.tankDefs[t.chassis]) t.chassis = 'scout';
    if (t.aboard === undefined) t.aboard = false;
    if (t.broken === undefined) t.broken = false;

    // 战车命名与涂装：缺失 / 非法回落底盘默认名与第一色板；名称截断到 12 字
    if (typeof t.name !== 'string' || !t.name.trim()) t.name = def.name;
    t.name = String(t.name).trim().slice(0, 12) || def.name;
    const paintOk = DATA.paints && DATA.paints.some(function (p) { return p.id === t.paint; });
    if (!paintOk) t.paint = (DATA.paints && DATA.paints[0]) ? DATA.paints[0].id : 'olive';

    // 改装等级补齐（旧档无 mods 字段 → 全部 0 级；新改装条目 sensor / seRack 缺省 0）
    const mods = DATA.tankMods(t);
    t.mods = mods;

    if (!t.weapons || typeof t.weapons !== 'object') t.weapons = { main: 'cannon', sub: null, se: null };
    if (t.weapons.main === undefined) t.weapons.main = null;
    if (t.weapons.sub === undefined) t.weapons.sub = null;
    if (t.weapons.se === undefined) t.weapons.se = null;
    // 底盘不支持的槽位强制清空
    if (!DATA.chassisSlotOk(t.chassis, 'main')) t.weapons.main = null;
    if (!DATA.chassisSlotOk(t.chassis, 'sub')) t.weapons.sub = null;
    if (!DATA.tankSlotOk(t, 'se')) t.weapons.se = null;
    // 武器 id 非法则清空
    if (t.weapons.main && !DATA.tankWeapons[t.weapons.main]) t.weapons.main = null;
    if (t.weapons.sub && !DATA.tankWeapons[t.weapons.sub]) t.weapons.sub = null;
    if (t.weapons.se && !DATA.tankWeapons[t.weapons.se]) t.weapons.se = null;

    // 备弹补齐：旧档无 ammo 字段 → 满弹；换装后记录武器 id 不一致 → 按新武器默认备弹补满；其余钳制到上限
    DATA.syncTankAmmo(t);

    // 派生上限（含改装加成）回填，并钳制当前 HP / 装甲
    DATA.applyTankDerived(t);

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

    // 消耗品背包：清理未知道具 id，计数非法则删除（旧档缺失 items 时由 freshState 之外的迁移补齐默认）
    if (!s.items || typeof s.items !== 'object') s.items = clone(global.GAME_DATA.startItems);
    Object.keys(s.items).forEach(function (id) {
      if (!global.GAME_DATA.items[id] || !(s.items[id] > 0)) delete s.items[id];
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

    // 出战编队：战车索引数组；旧档缺省只编入主战车；非法索引剔除，主战车必须保留，数量上限取 data.js 配置
    const maxFormation = (global.GAME_DATA.maxFormation > 0) ? global.GAME_DATA.maxFormation : 2;
    if (!Array.isArray(s.formation)) s.formation = [];
    s.formation = s.formation.filter(function (i) {
      return Number.isInteger(i) && i >= 0 && i < s.tanks.length;
    });
    if (s.formation.indexOf(s.activeTank) < 0) s.formation.unshift(s.activeTank);
    s.formation = s.formation.slice(0, maxFormation);

    // 剧情标志：旧档缺失的 flag 补默认值，已有值保留
    if (!s.flags || typeof s.flags !== 'object') s.flags = {};
    Object.keys(DEFAULT_FLAGS).forEach(function (k) {
      if (s.flags[k] === undefined) s.flags[k] = DEFAULT_FLAGS[k];
    });
    // 赏金首击败记录
    if (!s.bounties || typeof s.bounties !== 'object') s.bounties = {};
    Object.keys(s.bounties).forEach(function (id) {
      if (!global.GAME_DATA.enemies[id] || !global.GAME_DATA.enemies[id].bounty) delete s.bounties[id];
    });
    // 赏金领取标记：缺省补齐；非法 / 未讨伐目标的领取记录剔除
    if (!s.bountyClaims || typeof s.bountyClaims !== 'object') s.bountyClaims = {};
    Object.keys(s.bountyClaims).forEach(function (id) {
      if (!global.GAME_DATA.enemies[id] || !global.GAME_DATA.enemies[id].bounty || !s.bounties[id]) delete s.bountyClaims[id];
      else s.bountyClaims[id] = true;
    });

    // 支线委托状态：旧档缺失则补齐全部支线的默认记录；已有记录保留并补齐缺省字段
    if (!s.sideQuests || typeof s.sideQuests !== 'object') s.sideQuests = {};
    (global.GAME_DATA.sideQuests || []).forEach(function (sq) {
      let rec = s.sideQuests[sq.id];
      if (!rec || typeof rec !== 'object') rec = {};
      if (rec.state !== 'active' && rec.state !== 'done' && rec.state !== 'failed') rec.state = 'available';
      if (typeof rec.progress !== 'number' || !(rec.progress >= 0)) rec.progress = 0;
      if (rec.reached === undefined) rec.reached = false;
      if (rec.claimed === undefined) rec.claimed = false;
      s.sideQuests[sq.id] = rec;
    });
    // 清理未知支线 id
    Object.keys(s.sideQuests).forEach(function (id) {
      if (!global.GAME_DATA.sideQuests.some(function (q) { return q.id === id; })) delete s.sideQuests[id];
    });

    if (s.kills === undefined) s.kills = 0;
    if (s.playSeconds === undefined) s.playSeconds = 0;

    // 音频 / 界面偏好（旧档缺失则取全局默认；已有值保留并规范化）
    s.settings = normalizeSettings(s.settings);
    return s;
  }

  /* ---------- 三槽存档内部辅助 ---------- */

  // 规范化槽位索引：缺省 0；越界钳制到 [0, SLOT_COUNT-1]
  function slotIndexOf(slotIndex) {
    let i = (slotIndex === undefined || slotIndex === null) ? 0 : Math.floor(slotIndex);
    if (!(i >= 0)) i = 0;
    if (i >= SLOT_COUNT) i = SLOT_COUNT - 1;
    return i;
  }

  function slotKey(i) { return LEGACY_KEY + '_slot_' + i; }

  // 由业务状态派生摘要（等级 / 金币 / 地图名 / 进度标题 / 游玩时长）；updatedAt 由保存时写入 meta
  function deriveSummary(state) {
    const DATA = global.GAME_DATA;
    let mapName = null, stageTitle = null;
    if (state && state.map && global.MAPS && global.MAPS.get) {
      const m = global.MAPS.get(state.map);
      mapName = m ? m.name : null;
    }
    if (state && DATA && DATA.currentQuest) {
      const q = DATA.currentQuest(state);
      stageTitle = q ? q.title : "主线已阶段性完成";
    }
    return {
      occupied: true,
      level: state.hunter && typeof state.hunter.level === 'number' ? state.hunter.level : 0,
      money: state.hunter && typeof state.hunter.money === 'number' ? state.hunter.money : 0,
      mapName: mapName,
      stageTitle: stageTitle,
      playSeconds: typeof state.playSeconds === 'number' ? state.playSeconds : 0,
      updatedAt: null
    };
  }

  const EMPTY_SUMMARY = { occupied: false, level: 0, money: 0, mapName: null, stageTitle: null, playSeconds: 0, updatedAt: null };

  // 解析单槽原始文本：兼容 { meta, state } 包装与旧裸状态；返回业务 state（未 migrate）或 null
  function parseSlot(raw) {
    if (!raw) return null;
    let parsed;
    try { parsed = JSON.parse(raw); } catch (e) { return null; }
    if (!parsed || typeof parsed !== 'object') return null;
    if (parsed.state && parsed.meta) {
      // 新包装格式
      if (!parsed.state.hunter || !parsed.state.dog) return null;
      return parsed.state;
    }
    // 旧裸状态（legacy 单档或早期单槽写入）
    if (!parsed.hunter || !parsed.dog) return null;
    return parsed;
  }

  // 读取指定槽的业务状态；0 号槽优先把旧单档 KEY 迁入（仅迁入 0 号槽，不复制到 1 / 2 号槽）
  function load(slotIndex) {
    const i = slotIndexOf(slotIndex);

    if (i === 0) {
      let legacyRaw = null;
      try { legacyRaw = localStorage.getItem(LEGACY_KEY); } catch (e) { legacyRaw = null; }
      const legacyState = parseSlot(legacyRaw);
      if (legacyState) {
        migrate(legacyState);
        writeSlot(0, legacyState);
        // 迁移完成后清除旧 KEY：此后 0 号槽以槽位包装存档为准，避免陈旧旧档覆盖新进度
        try { localStorage.removeItem(LEGACY_KEY); } catch (e) {}
        return legacyState;
      }
    }

    let raw = null;
    try { raw = localStorage.getItem(slotKey(i)); } catch (e) { raw = null; }
    const state = parseSlot(raw);
    if (!state) return null;
    migrate(state);
    return state;
  }

  // 把业务状态写入指定槽（去掉临时别名 tank；外层包装 meta 摘要 + state 业务状态）
  function writeSlot(i, state) {
    const copy = JSON.parse(JSON.stringify(state));
    delete copy.tank;
    // 战斗运行时临时字段不落盘：SE 备弹次数、参战标记 / 战斗键 / 在战标记
    (copy.tanks || []).forEach(function (t) {
      if (!t) return;
      delete t.seUses; delete t.isTank; delete t._battleKey; delete t._inBattle;
    });
    const summary = deriveSummary(state);
    summary.updatedAt = Date.now();
    // meta 附带当前音频偏好快照，便于随存档查看；运行时偏好以全局设置键为准
    summary.settings = normalizeSettings(state.settings);
    const wrapper = { meta: summary, state: copy };
    localStorage.setItem(slotKey(i), JSON.stringify(wrapper));
  }

  function save(state, slotIndex) {
    try {
      const i = slotIndexOf(slotIndex);
      writeSlot(i, state);
      return true;
    } catch (e) { return false; }
  }

  function clear(slotIndex) {
    const i = slotIndexOf(slotIndex);
    try { localStorage.removeItem(slotKey(i)); } catch (e) {}
    // 0 号槽兼容旧单档：清除槽位时一并移除旧 KEY，保持旧 SAVE.clear() 语义
    if (i === 0) { try { localStorage.removeItem(LEGACY_KEY); } catch (e) {} }
  }

  function hasSave(slotIndex) {
    if (slotIndex === undefined || slotIndex === null) {
      // 无参：任一槽存在有效存档
      for (let i = 0; i < SLOT_COUNT; i++) { if (load(i) !== null) return true; }
      return false;
    }
    return load(slotIndexOf(slotIndex)) !== null;
  }

  // 返回指定槽摘要；空槽 occupied=false
  function slotSummary(slotIndex) {
    const i = slotIndexOf(slotIndex);
    const state = load(i);
    if (!state) return Object.assign({}, EMPTY_SUMMARY);
    const summary = deriveSummary(state);
    // updatedAt 优先取持久化 meta；裸旧档没有 meta 则为 null
    let updatedAt = null;
    try {
      const raw = localStorage.getItem(slotKey(i));
      const parsed = raw ? JSON.parse(raw) : null;
      if (parsed && parsed.meta && typeof parsed.meta.updatedAt === 'number') updatedAt = parsed.meta.updatedAt;
    } catch (e) { updatedAt = null; }
    summary.updatedAt = updatedAt;
    return summary;
  }

  function listSlots() {
    const out = [];
    for (let i = 0; i < SLOT_COUNT; i++) out.push(slotSummary(i));
    return out;
  }

  global.SAVE = {
    SLOT_COUNT: SLOT_COUNT,
    save: save, load: load, hasSave: hasSave, clear: clear,
    slotSummary: slotSummary, listSlots: listSlots,
    freshState: freshState, migrate: migrate, makeTank: makeTank,
    getSettings: getSettings, saveSettings: saveSettings
  };
})(window);
