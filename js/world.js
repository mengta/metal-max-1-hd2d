/* world.js — 城镇 / 荒野 / 工厂地图移动、碰撞、切换、遇敌、对话、装备菜单、车库与乘骑 */
(function (global) {
  'use strict';
  const TILE = 16;
  const VIEW_W = 384, VIEW_H = 216;

  const World = {
    active: false,
    state: null,
    map: null,
    x: 0, y: 0,
    dir: { x: 0, y: 1 },
    moveLock: false,
    moveTimer: 0,
    dialog: null,          // { lines, idx, cb }
    menuOpen: false,
    menuPage: 'main',       // main | status | equip | equipDetail | items | saveSlot
    menuIndex: 0,
    menuItemIndex: 0,       // 道具页选中条目
    equipMemberIndex: 0,    // equip 页选中成员
    equipEntryIndex: 0,      // equipDetail 页选中条目
    slotMenuIndex: 0,       // 存档槽位页选中条目
    settingsIndex: 0,        // 声音 / 音量设置页选中条目
    currentSlot: 0,         // 运行时当前存档槽索引（不强制写入存档）
    garage: { open: false, page: 'main', index: 0, weaponIndex: 0, chassisIndex: 0, modIndex: 0 },
    shop: { open: false, mode: 'buy', page: 0, index: 0 }, // mode: buy 购买 | sell 出售
    innCooldown: false,
    mountFx: null,           // 乘骑 / 下车短过渡：{ t, dur, mode }
    _time: 0,
    _cam: { x: 0, y: 0 }
  };

  const SOLID = { '#': 1, 'R': 1, 'T': 1, 'W': 1 };

  const MAIN_MENU = ["状态", "装备", "道具", "任务", "声音", "存档", "返回"];
  const EQUIP_MEMBERS = ["猎人", "猎犬", "返回"];
  const GARAGE_MENU = ["修理战车", "补给弹药", "更换武器", "战车改装", "底盘租赁", "离开车库"];
  const SHOP_PAGES = ["武器 / 防具", "战车武器", "消耗品"];
  const SHOP_MODES = ["购买", "出售"];
  // 音量档位：低 / 标准 / 高，对应 0~1 增益
  const VOLUME_STEPS = [0.4, 0.7, 1.0];
  const VOLUME_LABELS = ["低", "标准", "高"];
  const QUALITY_MODES = ["low", "medium", "high"];
  const QUALITY_LABELS = { low: "低", medium: "中", high: "高" };

  function qualityLevel() {
    try { return global.SAVE.getSettings().quality || 'medium'; } catch (err) { return 'medium'; }
  }

  function assetSkin() {
    try { return global.SAVE.getSettings().assetsSkin || 'imported'; } catch (err) { return 'imported'; }
  }

  function uiSound(name) { if (global.Sound && global.Sound[name]) global.Sound[name](); }

  function volumeLevel() {
    const v = global.Sound ? global.Sound.volume : 0.7;
    return v < 0.55 ? 0 : (v < 0.9 ? 1 : 2);
  }

  function tileChar(x, y) { return global.MAPS.tileAt(World.map, x, y); }
  function isSolid(x, y) { return !!SOLID[tileChar(x, y)]; }

  function members() { return [World.state.hunter, World.state.dog]; }
  function gearDef(id) { return global.GAME_DATA.gear[id]; }
  function truncateText(str, n) {
    str = String(str == null ? '' : str);
    return str.length > n ? str.slice(0, n - 1) + '…' : str;
  }

  /* ---------- 剧情 NPC 对话与任务结算 ---------- */

  function npcAt(x, y) {
    const ch = tileChar(x, y);
    return global.GAME_DATA.npcs.find(function (n) { return n.tile === ch; }) || null;
  }

  function grantReward(st, reward) {
    if (!reward) return;
    if (reward.gold) st.hunter.money += reward.gold;
    if (reward.items) {
      Object.keys(reward.items).forEach(function (id) {
        if (global.GAME_DATA.items[id]) st.items[id] = (st.items[id] || 0) + reward.items[id];
      });
    }
    if (reward.gear) {
      Object.keys(reward.gear).forEach(function (id) {
        if (global.GAME_DATA.gear[id]) st.gear[id] = (st.gear[id] || 0) + reward.gear[id];
      });
    }
  }

  // 赏金首奖励领取：必须已讨伐（bounties[id]）且未领取（bountyClaims[id]）；领取标记持久化，防止重复领奖
  function claimBounty(id) {
    const st = World.state, DATA = global.GAME_DATA;
    const def = DATA.enemies[id];
    if (!def || !def.bounty) return { ok: false, repeated: false, message: "无效的赏金目标。" };
    if (!(st.bounties && st.bounties[id])) return { ok: false, repeated: false, message: "尚未讨伐该赏金首。" };
    if (!st.bountyClaims || typeof st.bountyClaims !== 'object') st.bountyClaims = {};
    if (st.bountyClaims[id]) return { ok: false, repeated: true, message: "该赏金首的奖励已经领取过了。" };
    const reward = DATA.settleFixedReward(def);
    grantReward(st, reward);
    st.bountyClaims[id] = true;
    return { ok: true, repeated: false, reward: reward, message: "领取赏金：" + def.name + " 的报酬已入账。" };
  }

  /* ---------- 支线委托 ---------- */

  function sideRec(st, sq) {
    if (!st.sideQuests) st.sideQuests = {};
    let rec = st.sideQuests[sq.id];
    if (!rec || typeof rec !== 'object') rec = { state: 'available', progress: 0, reached: false, claimed: false };
    st.sideQuests[sq.id] = rec;
    return rec;
  }

  // 战斗胜利后由 world 回调：击杀类支线按敌人 id 累加进度
  function trackSideKill(st, enemyId) {
    (global.GAME_DATA.sideQuests || []).forEach(function (sq) {
      if (sq.type !== 'kill' || sq.enemyId !== enemyId) return;
      const rec = sideRec(st, sq);
      if (rec.state !== 'active') return;
      rec.progress = Math.min((rec.progress || 0) + 1, sq.needKills);
    });
  }

  function talkSideQuest(sq, npc) {
    const st = World.state, DATA = global.GAME_DATA;
    const rec = sideRec(st, sq);
    let lines;
    if (rec.state === 'available') {
      // 委托链前置：requires 指定的支线未完成时只显示锁定提示，不接取
      if (sq.requires) {
        const pre = st.sideQuests && st.sideQuests[sq.requires];
        if (!pre || pre.state !== 'done') {
          lines = npc.dialog.locked || npc.dialog.fresh;
          showDialog(lines);
          return;
        }
      }
      // 接取委托
      rec.state = 'active';
      rec.progress = 0;
      lines = npc.dialog.fresh;
    } else if (rec.state === 'done') {
      lines = npc.dialog.done;
    } else if (DATA.sideReady(st, sq)) {
      // 条件达成 → 结算奖励，标记完成（仅结算一次）
      rec.state = 'done';
      rec.claimed = true;
      grantReward(st, sq.reward);
      lines = npc.dialog.done;
    } else {
      rec.progress = Math.min(DATA.sideProgress(st, sq), sq.needKills);
      lines = npc.dialog.active;
    }
    showDialog(lines);
    if (global.Sound) Sound.heal();
  }

  function talkElder() {
    const st = World.state, DATA = global.GAME_DATA;
    const npc = DATA.npcs.find(function (n) { return n.id === 'elder'; });
    const stage = DATA.questStage(st);
    let lines;
    if (stage === 0) {
      st.flags.metElder = true;
      grantReward(st, DATA.quests[0].reward);
      lines = npc.dialog[0];
    } else if (stage === 1) {
      const q2 = DATA.quests[1];
      if (st.kills >= q2.needKills) {
        st.flags.reportedCleared = true;
        grantReward(st, q2.reward);
        lines = npc.dialog['1_done'];
      } else {
        lines = npc.dialog[1];
      }
    } else if (stage === 2) {
      lines = npc.dialog[2];
    } else if (stage === 3) {
      st.flags.storyComplete = true;
      grantReward(st, DATA.quests[3].reward);
      lines = npc.dialog[3];
    } else {
      lines = npc.dialog[4];
    }
    showDialog(lines);
    if (global.Sound) Sound.heal();
  }

  function talkMechanic() {
    const st = World.state, DATA = global.GAME_DATA;
    const npc = DATA.npcs.find(function (n) { return n.id === 'mechanic'; });
    const stage = Math.min(DATA.questStage(st), 4);
    showDialog(npc.dialog[stage]);
  }

  // 后日谈斥候：阶段由 DATA.postStage 推导；不改动主线 questStage gating
  function talkScout() {
    const st = World.state, DATA = global.GAME_DATA;
    const npc = DATA.npcs.find(function (n) { return n.id === 'scout'; });
    const stage = DATA.postStage(st);
    let lines;
    if (stage === -1) {
      lines = npc.dialog.early;
    } else if (stage === 0) {
      st.flags.postStarted = true;
      grantReward(st, DATA.postQuests[0].reward);
      lines = npc.dialog[0];
    } else if (stage === 1) {
      lines = npc.dialog[1];
    } else if (stage === 2) {
      st.flags.postComplete = true;
      grantReward(st, DATA.postQuests[2].reward);
      lines = npc.dialog[2];
    } else {
      lines = npc.dialog[3];
    }
    showDialog(lines);
    if (global.Sound) Sound.heal();
  }

  function talkNpc(npc) {
    const DATA = global.GAME_DATA;
    if (npc.id === 'elder') { talkElder(); return; }
    if (npc.id === 'mechanic') { talkMechanic(); return; }
    if (npc.id === 'scout') { talkScout(); return; }
    const sq = (DATA.sideQuests || []).find(function (q) { return q.talkNpc === npc.id; });
    if (sq) talkSideQuest(sq, npc);
  }

  function enter(state) {
    World.state = state;
    World.currentSlot = (typeof state.currentSlot === 'number') ? state.currentSlot : 0;
    loadMap(state.map, state.x, state.y);
    World._time = 0;
    World.mountFx = null;
    World.dialog = null;
    World.menuOpen = false;
    World.garage.open = false;
    World.shop.open = false;
    World.active = true;
  }

  // 保存到指定槽位；记录运行时当前槽索引
  function saveToSlot(slotIndex) {
    const idx = (slotIndex === undefined) ? 0 : slotIndex;
    World.state.currentSlot = idx;
    World.currentSlot = idx;
    const ok = global.SAVE.save(World.state, idx);
    if (ok) uiSound('save'); else uiSound('error');
  }

  function loadMap(id, x, y) {
    World.map = global.MAPS.get(id);
    World.state.map = id;
    World.x = x; World.y = y;
    World.moveLock = false;
    World.innCooldown = false;
  }

  function gotoMap(id, tx, ty) {
    const target = global.MAPS.get(id);
    loadMap(id, tx != null ? tx : target.spawn.x, ty != null ? ty : target.spawn.y);
  }

  function showDialog(lines, cb) {
    World.dialog = { lines: lines.slice(), idx: 0, cb: cb || null };
  }

  function advanceDialog() {
    if (!World.dialog) return;
    World.dialog.idx += 1;
    if (World.dialog.idx >= World.dialog.lines.length) {
      const cb = World.dialog.cb;
      World.dialog = null;
      if (cb) cb();
    }
  }

  /* ---------- 移动 ---------- */

  function tryMove(dx, dy) {
    if (World.moveLock || World.dialog || World.menuOpen || World.garage.open) return;
    World.dir = { x: dx, y: dy };
    const nx = World.x + dx, ny = World.y + dy;
    if (isSolid(nx, ny)) return;
    World.moveLock = true;
    World.moveTimer = 0.14;
    // 先记录，到达后结算
    World._pending = { nx: nx, ny: ny };
  }

  function arrive() {
    const p = World._pending;
    World.x = p.nx; World.y = p.ny;
    World._pending = null;
    World.moveLock = false;
    onTileArrive();
  }

  function onTileArrive() {
    const st = World.state;

    // 地图切换
    const trans = World.map.transitions.find(function (t) { return t.x === World.x && t.y === World.y; });
    if (trans) {
      gotoMap(trans.to, trans.tx, trans.ty);
      return;
    }

    // 工厂 Boss 触发：需先完成荒野清剿回报（flag），击败后不再重复触发
    if (tileChar(World.x, World.y) === 'B' && !st.flags.bossDefeated) {
      if (!st.flags.reportedCleared) {
        showDialog([ "工厂深处的机甲气息很强，先回小镇听完老猎人的指示再来。" ]);
      } else {
        startBattle([ 'boss' ]);
      }
      return;
    }

    // 客栈恢复
    if (tileChar(World.x, World.y) === 'i' && !World.innCooldown) {
      World.innCooldown = true;
      st.hunter.hp = st.hunter.maxHp;
      st.dog.hp = st.dog.maxHp;
      showDialog([ "在客栈休整完毕，HP 全部恢复。" ]);
      return;
    }

    // 抵达类支线：走到指定地图坐标后置位 reached（仅进行中的支线，记录独立于主线与赏金）
    const DATA = global.GAME_DATA;
    (DATA.sideQuests || []).forEach(function (sq) {
      if (sq.type !== 'reach') return;
      const rec = sideRec(st, sq);
      if (rec.state !== 'active') return;
      if (st.map === sq.map && World.x === sq.x && World.y === sq.y) rec.reached = true;
    });

    // 后日谈 Boss 触发：地图位置（掩体 Z）+ flags（主线完成、后日谈已接取）+ 未击败守卫；条件不足只提示不开战
    if (tileChar(World.x, World.y) === 'Z' && st.map === 'bunker') {
      if (!(st.flags.storyComplete && st.flags.postStarted)) {
        showDialog([ "掩体内厅的机械轰鸣不断，信号尚未调查清楚，先回小镇找斥候了解情况。" ]);
      } else if (!st.flags.wardenDefeated) {
        startBattle([ 'warden' ]);
      }
      return;
    }

    // 废矿督军机甲触发：地图位置（坑道 Z）+ 后日谈完成 flag + 前置支线 side8_depth 达成；条件不足只提示不开战
    if (tileChar(World.x, World.y) === 'Z' && st.map === 'mine') {
      const depthRec = st.sideQuests && st.sideQuests['side8_depth'];
      const depthOk = !!(depthRec && depthRec.state === 'done');
      if (!(st.flags.postComplete && depthOk)) {
        showDialog([ "坑道最深处的金属机体伏在阴影里，条件尚未齐备前先不要贸然惊动它。" ]);
      } else if (!st.flags.warlordDefeated) {
        startBattle([ 'warlord' ]);
      }
      return;
    }

    // 随机遇敌
    if (World.map.encounters && Math.random() < global.GAME_DATA.encounterRate) {
      const table = global.GAME_DATA.zones[World.map.encounters];
      const id = table[Math.floor(Math.random() * table.length)];
      startBattle([ id ]);
    }
  }

  function startBattle(enemyIds) {
    World.active = false;
    global.Battle.start(World.state, enemyIds, afterBattle);
  }

  function afterBattle(result) {
    const st = World.state;
    if (result.outcome === 'lose') {
      st.hunter.money = Math.floor(st.hunter.money * 0.8);
      st.hunter.hp = Math.ceil(st.hunter.maxHp / 2);
      st.dog.hp = Math.ceil(st.dog.maxHp / 2);
      gotoMap('town', 9, 10);
      World.active = true;
      showDialog([ "你在小镇的客栈醒来，装备遗失了些财物……" ]);
      return;
    }
    // 胜利后累计击杀类支线进度（只写支线记录，不影响主线 kills 判定与赏金记录）
    if (result.outcome === 'win' && result.enemyIds) {
      result.enemyIds.forEach(function (id) { trackSideKill(st, id); });
    }
    // 后日谈守卫机甲击败记录（独立 flags，不改动主线 bossDefeated 与赏金判定以外的字段）
    if (result.outcome === 'win' && result.enemyIds && result.enemyIds.indexOf('warden') >= 0) {
      st.flags.wardenDefeated = true;
    }
    // 废矿督军机甲击败记录（独立 flag；不改动主线与后日谈既有 gating 字段）
    if (result.outcome === 'win' && result.enemyIds && result.enemyIds.indexOf('warlord') >= 0) {
      st.flags.warlordDefeated = true;
    }
    if (result.outcome === 'win' && result.boss) {
      showDialog([ "自律重炮机甲沉默下来，废土的这一段暂时安全了。", "赏金与战利品已收入行囊。" ]);
    } else if (result.outcome === 'win' && (result.upsH.length || result.upsD.length)) {
      showDialog([ "战斗经验让队伍变得更强了！" ]);
    }
    World.active = true;
  }

  /* ---------- 乘骑 / 下车 ---------- */

  function toggleMount() {
    const st = World.state, t = st.tank;
    if (t.broken) {
      showDialog([ "战车已损坏，需要在车库修理后才能乘骑。" ]);
      return;
    }
    t.aboard = !t.aboard;
    // 乘骑 / 下车过渡反馈：短促扬尘 + 落地环 + 局部补光（不改变任何状态数值）
    World.mountFx = { t: 0.24, dur: 0.24, mode: t.aboard ? 'mount' : 'dismount' };
    if (global.Particles) {
      const wx = World.x * TILE + 8, wy = World.y * TILE + 12;
      global.Particles.configure(World.map.theme, st.map, World.map);
      global.Particles.burst(wx, wy, 12, {
        colors: ['#d8c39a', '#b89a6a', '#efe0bc'],
        speed: 28, life: 0.42, size: 2, spread: 12, gravity: -4
      });
    }
    if (global.Sound) Sound.mount();
  }

  /* ---------- 装备菜单 ---------- */

  function equipEntries(m) {
    const st = World.state, list = [];
    const wId = m.equip.weapon, aId = m.equip.armor;
    list.push({ type: 'slot', kind: 'weapon', label: wId ? gearDef(wId).name : "（空）武器槽" });
    list.push({ type: 'slot', kind: 'armor', label: aId ? gearDef(aId).name : "（空）防具槽" });
    Object.keys(st.gear).forEach(function (id) {
      if (!st.gear[id]) return;
      const def = gearDef(id);
      list.push({ type: 'bag', id: id, label: def.name + " ×" + st.gear[id] });
    });
    return list;
  }

  function applyEquip(m, entry) {
    const st = World.state;
    if (entry.type === 'slot') {
      const cur = m.equip[entry.kind];
      if (cur) {
        st.gear[cur] = (st.gear[cur] || 0) + 1;
        m.equip[entry.kind] = null;
        uiSound('unequip');
      } else {
        uiSound('error');
      }
      return;
    }
    const def = gearDef(entry.id);
    const slot = def.kind; // weapon | armor
    const old = m.equip[slot];
    if (old) st.gear[old] = (st.gear[old] || 0) + 1;
    st.gear[entry.id] -= 1;
    if (st.gear[entry.id] <= 0) delete st.gear[entry.id];
    m.equip[slot] = entry.id;
    uiSound('equip');
  }

  /* ---------- 战斗外道具使用 ---------- */

  function outsideTarget(def) {
    const st = World.state;
    if (def.target === 'tank') return st.tank;
    const walkers = [st.hunter, st.dog].filter(function (m) { return m.hp > 0; });
    if (def.effect === 'cure') return walkers[0] || null;
    return walkers.slice().sort(function (a, b) { return a.hp / a.maxHp - b.hp / b.maxHp; })[0] || null;
  }

  function useItemOutside(itemId) {
    const st = World.state, DATA = global.GAME_DATA;
    const def = DATA.items[itemId];
    if (!def || !(st.items[itemId] > 0)) return;
    const target = outsideTarget(def);
    const unitKey = target === st.hunter ? 'hunter' : (target === st.dog ? 'dog' : 'tank');
    const res = DATA.applyConsumable(st, itemId, target,
      { status: null, unitKey: unitKey, asTank: def.target === 'tank' });
    if (!res.ok) { showDialog([ res.message ]); uiSound('error'); return; }
    st.items[itemId] -= 1;
    if (st.items[itemId] <= 0) delete st.items[itemId];
    showDialog([ res.message ]);
    if (global.Sound) Sound.heal();
  }

  /* ---------- 车库 ---------- */

  function openGarage() {
    World.garage.open = true;
    World.garage.page = 'main';
    World.garage.index = 0;
    World.garage.weaponIndex = 0;
    World.garage.chassisIndex = 0;
  }

  function closeGarage() { World.garage.open = false; }

  function repairCost() {
    const t = World.state.tank;
    const dHp = (t.maxHp - t.hp) / t.maxHp, dAr = (t.maxArmor - t.armor) / t.maxArmor;
    const b = global.GAME_DATA.repairBase;
    // 残骸（broken）整车回收修理另收固定加价；费用按缺失 HP / 装甲比例与损坏程度计价
    return Math.ceil(dHp * b.hp + dAr * b.armor) + (t.broken ? b.brokenFee : 0);
  }

  // 车库弹药补给：按固定费用补满主炮 / SE 备弹；副炮机枪不耗弹；费用不足时拒绝补给且不扣钱
  function garageResupply() {
    const st = World.state, t = st.tank;
    const DATA = global.GAME_DATA;
    const fee = DATA.ammoRefillCost;
    const full = DATA.tankAmmoFull(t);
    const depleted = (t.ammo.main < full.main) || (t.ammo.se < full.se);
    if (!depleted) {
      showDialog([ "弹药充足，无需补给。" ]);
      uiSound('error');
      return;
    }
    if (st.hunter.money < fee) {
      showDialog([ "金钱不足，无法补给弹药（需 " + fee + " G）。" ]);
      uiSound('error');
      return;
    }
    st.hunter.money -= fee;
    t.ammo.main = full.main;
    t.ammo.se = full.se;
    showDialog([ "弹药补给完毕：主炮 / SE 备弹已补满（花费 " + fee + " G）。" ]);
    if (global.Sound) Sound.heal();
  }

  function garageRepair() {
    const st = World.state, t = st.tank;
    const intact = t.hp >= t.maxHp && t.armor >= t.maxArmor && !t.broken;
    if (intact) {
      showDialog([ "战车状态良好，无需修理。" ]);
      uiSound('error');
      return;
    }
    const cost = repairCost();
    if (st.hunter.money < cost) {
      showDialog([ "金钱不足，无法支付修理费（需 " + cost + " G）。" ]);
      uiSound('error');
      return;
    }
    st.hunter.money -= cost;
    t.hp = t.maxHp;
    t.armor = t.maxArmor;
    // 修理完成后解除损坏标记；损坏战车方可重新乘骑 / 编入编队
    t.broken = false;
    t.aboard = false;
    showDialog([ "修理完毕：HP、装甲全部恢复，战车损坏解除（花费 " + cost + " G）。" ]);
    if (global.Sound) Sound.heal();
  }

  function garageWeaponList() {
    const st = World.state, t = st.tank;
    return Object.keys(global.GAME_DATA.tankWeapons).map(function (id) {
      const def = global.GAME_DATA.tankWeapons[id];
      const equipped = t.weapons[def.slot] === id;
      return { id: id, def: def, equipped: equipped, bag: st.tankBag[id] || 0 };
    });
  }

  function garageSwapWeapon() {
    const st = World.state, t = st.tank;
    const list = garageWeaponList();
    const entry = list[World.garage.weaponIndex];
    if (!entry) return;
    if (entry.equipped) {
      // 卸下：武器回到坦克武器背包
      const slot = entry.def.slot;
      t.weapons[slot] = null;
      st.tankBag[entry.id] = (st.tankBag[entry.id] || 0) + 1;
      const slotNameOff = slot === 'main' ? '主炮' : (slot === 'se' ? 'SE 特殊武器' : '副炮');
      showDialog([ entry.def.name + " 已从" + slotNameOff + "槽卸下，收入背包。" ]);
      uiSound('unequip');
      return;
    }
    const DATA = global.GAME_DATA;
    if (!DATA.tankSlotOk(t, entry.def.slot)) {
      const slotName = entry.def.slot === 'main' ? '主炮' : (entry.def.slot === 'se' ? 'SE 特殊武器' : '副炮');
      showDialog([ "当前底盘没有" + slotName + "槽，无法安装。" ]);
      uiSound('error');
      return;
    }
    if (entry.bag <= 0) {
      showDialog([ "背包中没有 " + entry.def.name + "，可在城镇商店购买。" ]);
      uiSound('error');
      return;
    }
    const capacity = DATA.tankCapacity(t);
    const curId = t.weapons[entry.def.slot];
    const curWeight = curId ? DATA.tankWeapons[curId].weight : 0;
    const newLoad = DATA.tankLoad(t) - curWeight + entry.def.weight;
    if (newLoad > capacity) {
      showDialog([ "超重！当前载重 " + DATA.tankLoad(t) + "/" + capacity + "，换装后将达到 " + newLoad + "。" ]);
      uiSound('error');
      return;
    }
    // 从背包取出；旧武器退回背包
    st.tankBag[entry.id] -= 1;
    if (st.tankBag[entry.id] <= 0) delete st.tankBag[entry.id];
    if (curId) st.tankBag[curId] = (st.tankBag[curId] || 0) + 1;
    t.weapons[entry.def.slot] = entry.id;
    // 换装主炮 / SE 武器后，该槽备弹初始化为新武器的默认备弹；副炮机枪不参与备弹
    if (entry.def.slot === 'main' || entry.def.slot === 'se') {
      t.ammo[entry.def.slot] = DATA.weaponAmmoMax(entry.id);
      t.ammoId[entry.def.slot] = entry.id;
    }
    const slotNameOn = entry.def.slot === 'main' ? '主炮' : (entry.def.slot === 'se' ? 'SE 特殊武器' : '副炮');
    showDialog([ entry.def.name + " 已安装到" + slotNameOn + "槽。" ]);
    uiSound('equip');
  }

  /* ---------- 底盘租赁 ---------- */

  function garageChassisList() {
    const st = World.state;
    return Object.keys(global.GAME_DATA.tankDefs).map(function (id) {
      const def = global.GAME_DATA.tankDefs[id];
      const index = st.tanks.findIndex(function (t) { return t.chassis === id; });
      return { id: id, def: def, rented: index >= 0, index: index, active: st.activeTank === index };
    });
  }

  function garageChassisAction() {
    const st = World.state;
    const list = garageChassisList();
    const entry = list[World.garage.chassisIndex];
    if (!entry) return;
    if (entry.active) { showDialog([ "当前正在使用 " + entry.def.name + "。" ]); uiSound('error'); return; }
    if (entry.rented && st.tanks[entry.index] && st.tanks[entry.index].broken) {
      showDialog([ "该战车已是残骸，需先在车库修理回收，才能切换为出战底盘。" ]);
      uiSound('error');
      return;
    }
    if (entry.rented) {
      st.activeTank = entry.index;
      st.tank = st.tanks[entry.index];
      st.tank.aboard = false; // 换底盘时下车，需要重新乘骑
      // 主战车索引同步出战编队首位；旧主战车若不在编队其余位置则保留为后备
      if (!Array.isArray(st.formation)) st.formation = [st.activeTank];
      const fPos = st.formation.indexOf(entry.index);
      if (fPos < 0) st.formation.unshift(entry.index);
      else if (fPos !== 0) { st.formation.splice(fPos, 1); st.formation.unshift(entry.index); }
      showDialog([ "切换到 " + entry.def.name + "。" ]);
      if (global.Sound) Sound.mount();
      return;
    }
    const cost = entry.def.rent;
    if (st.hunter.money < cost) {
      showDialog([ "租金不足，租用 " + entry.def.name + " 需要 " + cost + " G。" ]);
      uiSound('error');
      return;
    }
    st.hunter.money -= cost;
    const nt = global.SAVE.makeTank(entry.id);
    st.tanks.push(nt);
    st.activeTank = st.tanks.length - 1;
    st.tank = nt;
    // 新租车辆默认作为后备车，不自动编入出战编队；由玩家在编队中手动切换加入
    showDialog([ "租用 " + entry.def.name + "（租金 " + cost + " G）。HP " + nt.maxHp + " / 甲 " + nt.maxArmor + " / 载重 " + nt.capacity ]);
    if (global.Sound) Sound.mount();
  }

  /* ---------- 战车改装 ---------- */

  function garageModList() {
    const DATA = global.GAME_DATA, t = World.state.tank;
    return Object.keys(DATA.tankUpgrades).map(function (key) {
      const def = DATA.tankUpgrades[key];
      const level = DATA.tankMods(t)[key];
      return { key: key, def: def, level: level, maxed: level >= def.max, cost: DATA.upgradeCost(t, key) };
    });
  }

  function garageUpgrade() {
    const st = World.state, DATA = global.GAME_DATA, t = st.tank;
    const list = garageModList();
    const entry = list[World.garage.modIndex];
    if (!entry) return;
    if (entry.maxed) {
      showDialog([ entry.def.name + " 已达最高等级。" ]);
      uiSound('error');
      return;
    }
    const cost = entry.cost;
    if (st.hunter.money < cost) {
      showDialog([ "金钱不足，" + entry.def.name + " 需 " + cost + " G。" ]);
      uiSound('error');
      return;
    }
    st.hunter.money -= cost;
    t.mods[entry.key] = (t.mods[entry.key] || 0) + 1;
    DATA.applyTankDerived(t);
    let bonusText = "";
    if (entry.def.per && Object.keys(entry.def.per).length) {
      bonusText = "（每级 +" + Object.keys(entry.def.per).map(function (k) { return entry.def.per[k]; }).join(" / ") + "）";
    }
    showDialog([ entry.def.name + " 提升至 " + t.mods[entry.key] + " 级" + bonusText + "（-" + cost + " G）。" ]);
    if (global.Sound) Sound.mount();
  }

  /* ---------- 商店 ---------- */

  // 购买分类商品：0 武器防具 gear / 1 战车武器 tankBag / 2 消耗品 items
  function shopEntries() {
    const DATA = global.GAME_DATA;
    if (World.shop.page === 0) {
      return DATA.shopStock.gear.map(function (id) { return { kind: 'gear', id: id, def: DATA.gear[id] }; });
    }
    if (World.shop.page === 1) {
      return DATA.shopStock.tank.map(function (id) { return { kind: 'tank', id: id, def: DATA.tankWeapons[id] }; });
    }
    return DATA.shopStock.consumable.map(function (id) { return { kind: 'item', id: id, def: DATA.items[id] }; });
  }

  // 车队 roster：返回 [{ tank, index, active, chassis }]，按出战索引排序；后备车独立保留 HP / 装甲 / 武器 / 改装
  function garageRoster() {
    const st = World.state;
    return st.tanks.map(function (t, i) {
      return { tank: t, index: i, active: st.activeTank === i, chassis: t.chassis };
    });
  }

  // 出战编队：返回 [{ tank, index, inFormation, broken }]；编队内战车参战，其余为后备车
  function garageFormation() {
    const st = World.state;
    const formation = Array.isArray(st.formation) ? st.formation : [st.activeTank];
    return st.tanks.map(function (t, i) {
      return { tank: t, index: i, inFormation: formation.indexOf(i) >= 0, broken: t.broken };
    });
  }

  // 切换某战车是否编入出战编队；主战车必须保留；损坏战车不可编入；数量上限取 data.js 配置
  function toggleFormation(index) {
    const st = World.state;
    if (!Array.isArray(st.formation)) st.formation = [st.activeTank];
    const t = st.tanks[index];
    if (!t) return false;
    if (t.broken) {
      showDialog([ "战车已损坏，需先在车库修理，才能编入出战编队。" ]);
      uiSound('error');
      return false;
    }
    const pos = st.formation.indexOf(index);
    if (pos >= 0) {
      if (index === st.activeTank) {
        showDialog([ "当前主战车必须保留在出战编队中。" ]);
        uiSound('error');
        return false;
      }
      st.formation.splice(pos, 1);
      return true;
    }
    const maxFormation = global.GAME_DATA.maxFormation;
    if (st.formation.length >= maxFormation) {
      showDialog([ "出战编队最多 " + maxFormation + " 辆战车，其余车辆为后备。" ]);
      uiSound('error');
      return false;
    }
    st.formation.push(index);
    return true;
  }

  // 战车命名（当前主战车）；空名拒绝，长度截断到 12 字
  function renameTank(name) {
    const t = World.state.tank;
    const clean = String(name == null ? '' : name).trim().slice(0, 12);
    if (!clean) { uiSound('error'); return false; }
    t.name = clean;
    return true;
  }

  // 战车涂装（当前主战车）；非法色板 id 拒绝
  function setPaint(paintId) {
    const t = World.state.tank;
    const ok = global.GAME_DATA.paints.some(function (p) { return p.id === paintId; });
    if (!ok) { uiSound('error'); return false; }
    t.paint = paintId;
    return true;
  }

  // 判断某件装备是否已装备到队员身上（身上穿着的不可出售）
  function gearEquipped(id) {
    const st = World.state;
    return st.hunter.equip.weapon === id || st.hunter.equip.armor === id ||
      st.dog.equip.weapon === id || st.dog.equip.armor === id;
  }

  // 出售列表：背包消耗品 + 未装备角色装备 + 背包战车武器（已装车武器不在 tankBag 中，天然不可售）
  function sellEntries() {
    const st = World.state, DATA = global.GAME_DATA, list = [];
    Object.keys(st.items).forEach(function (id) {
      const def = DATA.items[id];
      if (def && st.items[id] > 0) list.push({ kind: 'item', id: id, def: def, price: DATA.sellPriceOf('item', id) });
    });
    Object.keys(st.gear).forEach(function (id) {
      const def = DATA.gear[id];
      if (def && st.gear[id] > 0 && !gearEquipped(id)) {
        list.push({ kind: 'gear', id: id, def: def, price: DATA.sellPriceOf('gear', id) });
      }
    });
    Object.keys(st.tankBag).forEach(function (id) {
      const def = DATA.tankWeapons[id];
      if (def && st.tankBag[id] > 0) {
        list.push({ kind: 'tank', id: id, def: def, price: DATA.sellPriceOf('tank', id) });
      }
    });
    return list;
  }

  function openShop() {
    World.shop.open = true;
    World.shop.mode = 'buy';
    World.shop.page = 0;
    World.shop.index = 0;
  }
  function closeShop() { World.shop.open = false; }

  function buyEntry(entry) {
    const st = World.state;
    const price = entry.def.price;
    if (!(price > 0)) { showDialog([ "该商品暂无售价。" ]); uiSound('error'); return; }
    if (st.hunter.money < price) {
      showDialog([ "金钱不足，购买 " + entry.def.name + " 需要 " + price + " G。" ]);
      uiSound('error');
      return;
    }
    st.hunter.money -= price;
    if (entry.kind === 'gear') {
      st.gear[entry.id] = (st.gear[entry.id] || 0) + 1;
    } else if (entry.kind === 'item') {
      st.items[entry.id] = (st.items[entry.id] || 0) + 1;
    } else {
      st.tankBag[entry.id] = (st.tankBag[entry.id] || 0) + 1;
    }
    showDialog([ "购入 " + entry.def.name + "（-" + price + " G）。" ]);
    uiSound('buy');
  }

  function sellEntry(entry) {
    const st = World.state, DATA = global.GAME_DATA;
    if (!entry) { showDialog([ "没有可出售的物品。" ]); uiSound('error'); return; }
    // 二次保护：正在身上装备的武器 / 防具禁止出售
    if (entry.kind === 'gear' && gearEquipped(entry.id)) {
      showDialog([ entry.def.name + " 正在装备中，请先卸下再出售。" ]);
      uiSound('error');
      return;
    }
    const bag = entry.kind === 'item' ? st.items : (entry.kind === 'gear' ? st.gear : st.tankBag);
    const count = bag[entry.id] || 0;
    if (!(count > 0)) { showDialog([ "库存不足，无法出售 " + entry.def.name + "。" ]); uiSound('error'); return; }
    const gold = entry.price;
    bag[entry.id] -= 1;
    if (bag[entry.id] <= 0) delete bag[entry.id];
    st.hunter.money += gold;
    // 出售只改背包库存与金币；不触碰 flags、bounties、kills 与战车 mods
    showDialog([ "售出 " + entry.def.name + "（+" + gold + " G）。" ]);
    uiSound('sell');
  }

  /* ---------- 输入 ---------- */

  function handleKey(key) {
    if (World.dialog) {
      if (key === 'Enter' || key === ' ' || key === 'Escape') advanceDialog();
      return;
    }

    if (World.shop.open) { handleShopKey(key); return; }

    if (World.garage.open) { handleGarageKey(key); return; }

    if (World.menuOpen) { handleMenuKey(key); return; }

    if (key === 'ArrowUp' || key === 'KeyW') tryMove(0, -1);
    else if (key === 'ArrowDown' || key === 'KeyS') tryMove(0, 1);
    else if (key === 'ArrowLeft' || key === 'KeyA') tryMove(-1, 0);
    else if (key === 'ArrowRight' || key === 'KeyD') tryMove(1, 0);
    else if (key === 'KeyE' || key === 'KeyF') toggleMount();
    else if (key === 'Enter' || key === ' ') {
      const npc = npcAt(World.x, World.y);
      if (npc) talkNpc(npc);
      else {
        const ch = tileChar(World.x, World.y);
        if (ch === 'V') openGarage();
        else if (ch === 'S') openShop();
      }
    }
    else if (key === 'Escape' || key === 'KeyM') {
      World.menuOpen = true; World.menuPage = 'main'; World.menuIndex = 0;
    }
  }

  function settingsEntries() {
    const muted = global.Sound ? global.Sound.muted : false;
    const volLabel = VOLUME_LABELS[volumeLevel()];
    return [
      muted ? "声音：关（回车开启）" : "声音：开（回车关闭）",
      "音量：" + volLabel + "（回车切换档位）",
      "画质：" + QUALITY_LABELS[qualityLevel()] + "（回车切换档位）",
      "素材：" + (assetSkin() === 'classic' ? "原创" : "导入") + "（回车切换）",
      "返回"
    ];
  }

  function handleMenuKey(key) {
    // 车库子页 / 装备详情页
    if (World.menuPage === 'equipDetail') {
      const m = members()[World.equipMemberIndex];
      const entries = equipEntries(m);
      if (key === 'Escape') { uiSound('cancel'); World.menuPage = 'equip'; return; }
      if (key === 'ArrowUp' || key === 'KeyW') { World.equipEntryIndex = (World.equipEntryIndex + entries.length - 1) % entries.length; uiSound('cursor'); }
      else if (key === 'ArrowDown' || key === 'KeyS') { World.equipEntryIndex = (World.equipEntryIndex + 1) % entries.length; uiSound('cursor'); }
      else if (key === 'Enter' || key === ' ') { applyEquip(m, entries[World.equipEntryIndex]); }
      return;
    }
    if (World.menuPage === 'equip') {
      if (key === 'Escape') { uiSound('cancel'); World.menuPage = 'main'; return; }
      if (key === 'ArrowUp' || key === 'KeyW') { World.menuIndex = (World.menuIndex + EQUIP_MEMBERS.length - 1) % EQUIP_MEMBERS.length; uiSound('cursor'); }
      else if (key === 'ArrowDown' || key === 'KeyS') { World.menuIndex = (World.menuIndex + 1) % EQUIP_MEMBERS.length; uiSound('cursor'); }
      else if (key === 'Enter' || key === ' ') {
        const c = EQUIP_MEMBERS[World.menuIndex];
        if (c === '返回') { uiSound('cancel'); World.menuPage = 'main'; return; }
        uiSound('confirm');
        World.equipMemberIndex = World.menuIndex === 0 ? 0 : 1;
        World.equipEntryIndex = 0;
        World.menuPage = 'equipDetail';
      }
      return;
    }

    if (World.menuPage === 'items') {
      const keys = Object.keys(World.state.items);
      if (key === 'Escape') { uiSound('cancel'); World.menuPage = 'main'; return; }
      if (!keys.length) { if (key === 'Enter' || key === ' ') { uiSound('cancel'); World.menuPage = 'main'; } return; }
      if (World.menuItemIndex >= keys.length) World.menuItemIndex = 0;
      if (key === 'ArrowUp' || key === 'KeyW') { World.menuItemIndex = (World.menuItemIndex + keys.length - 1) % keys.length; uiSound('cursor'); }
      else if (key === 'ArrowDown' || key === 'KeyS') { World.menuItemIndex = (World.menuItemIndex + 1) % keys.length; uiSound('cursor'); }
      else if (key === 'Enter' || key === ' ') { uiSound('confirm'); useItemOutside(keys[World.menuItemIndex]); }
      return;
    }

    if (World.menuPage === 'status' || World.menuPage === 'quest') {
      if (key === 'Escape') { uiSound('cancel'); World.menuPage = 'main'; }
      else if (key === 'Enter' || key === ' ') { uiSound('confirm'); World.menuPage = 'main'; }
      return;
    }

    if (World.menuPage === 'settings') {
      const entries = settingsEntries();
      if (key === 'Escape') { uiSound('cancel'); World.menuPage = 'main'; return; }
      if (key === 'ArrowUp' || key === 'KeyW') { World.settingsIndex = (World.settingsIndex + entries.length - 1) % entries.length; uiSound('cursor'); }
      else if (key === 'ArrowDown' || key === 'KeyS') { World.settingsIndex = (World.settingsIndex + 1) % entries.length; uiSound('cursor'); }
      else if (key === 'Enter' || key === ' ') {
        if (World.settingsIndex === 0) {
          global.Sound.toggleMuted();
          uiSound('confirm');
        } else if (World.settingsIndex === 1) {
          const next = (volumeLevel() + 1) % VOLUME_STEPS.length;
          global.Sound.setVolume(VOLUME_STEPS[next]);
          uiSound('confirm');
        } else if (World.settingsIndex === 2) {
          const cur = QUALITY_MODES.indexOf(qualityLevel());
          const next = QUALITY_MODES[(cur + 1) % QUALITY_MODES.length];
          global.SAVE.saveSettings({ quality: next });
          uiSound('confirm');
        } else if (World.settingsIndex === 3) {
          const next = assetSkin() === 'classic' ? 'imported' : 'classic';
          global.SAVE.saveSettings({ assetsSkin: next });
          if (global.IMPORTED_ASSETS && global.IMPORTED_ASSETS.refresh) global.IMPORTED_ASSETS.refresh();
          uiSound('confirm');
        } else { uiSound('cancel'); World.menuPage = 'main'; }
      }
      return;
    }

    if (World.menuPage === 'saveSlot') {
      const summaries = global.SAVE.listSlots();
      if (key === 'Escape') { uiSound('cancel'); World.menuPage = 'main'; return; }
      if (key === 'ArrowUp' || key === 'KeyW') { World.slotMenuIndex = (World.slotMenuIndex + summaries.length - 1) % summaries.length; uiSound('cursor'); }
      else if (key === 'ArrowDown' || key === 'KeyS') { World.slotMenuIndex = (World.slotMenuIndex + 1) % summaries.length; uiSound('cursor'); }
      else if (key === 'Enter' || key === ' ') {
        const idx = World.slotMenuIndex;
        const occupied = summaries[idx].occupied;
        saveToSlot(idx);
        showDialog([ occupied ? ("进度已覆盖保存到槽位 " + (idx + 1) + "。") : ("进度已保存到槽位 " + (idx + 1) + "。") ],
          function () { World.menuOpen = false; });
      }
      return;
    }

    if (key === 'ArrowUp' || key === 'KeyW') { World.menuIndex = (World.menuIndex + MAIN_MENU.length - 1) % MAIN_MENU.length; uiSound('cursor'); }
    else if (key === 'ArrowDown' || key === 'KeyS') { World.menuIndex = (World.menuIndex + 1) % MAIN_MENU.length; uiSound('cursor'); }
    else if (key === 'Escape') { uiSound('cancel'); World.menuOpen = false; return; }
    else if (key === 'Enter' || key === ' ') {
      const c = MAIN_MENU[World.menuIndex];
      uiSound('confirm');
      if (c === '状态') World.menuPage = 'status';
      else if (c === '装备') { World.menuPage = 'equip'; World.menuIndex = 0; World.equipEntryIndex = 0; }
      else if (c === '道具') { World.menuPage = 'items'; World.menuItemIndex = 0; }
      else if (c === '任务') World.menuPage = 'quest';
      else if (c === '声音') { World.menuPage = 'settings'; World.settingsIndex = 0; }
      else if (c === '存档') { World.menuPage = 'saveSlot'; World.slotMenuIndex = World.currentSlot; }
      else World.menuOpen = false;
    }
  }

  function handleGarageKey(key) {
    const g = World.garage;
    if (g.page === 'weapon') {
      const list = garageWeaponList();
      if (key === 'Escape') { uiSound('cancel'); g.page = 'main'; return; }
      if (key === 'ArrowUp' || key === 'KeyW') { g.weaponIndex = (g.weaponIndex + list.length - 1) % list.length; uiSound('cursor'); }
      else if (key === 'ArrowDown' || key === 'KeyS') { g.weaponIndex = (g.weaponIndex + 1) % list.length; uiSound('cursor'); }
      else if (key === 'Enter' || key === ' ') { uiSound('confirm'); garageSwapWeapon(); }
      return;
    }
    if (g.page === 'chassis') {
      const list = garageChassisList();
      if (key === 'Escape') { uiSound('cancel'); g.page = 'main'; return; }
      if (key === 'ArrowUp' || key === 'KeyW') { g.chassisIndex = (g.chassisIndex + list.length - 1) % list.length; uiSound('cursor'); }
      else if (key === 'ArrowDown' || key === 'KeyS') { g.chassisIndex = (g.chassisIndex + 1) % list.length; uiSound('cursor'); }
      else if (key === 'Enter' || key === ' ') { uiSound('confirm'); garageChassisAction(); }
      return;
    }
    if (g.page === 'mod') {
      const list = garageModList();
      if (key === 'Escape') { uiSound('cancel'); g.page = 'main'; return; }
      if (key === 'ArrowUp' || key === 'KeyW') { g.modIndex = (g.modIndex + list.length - 1) % list.length; uiSound('cursor'); }
      else if (key === 'ArrowDown' || key === 'KeyS') { g.modIndex = (g.modIndex + 1) % list.length; uiSound('cursor'); }
      else if (key === 'Enter' || key === ' ') { uiSound('confirm'); garageUpgrade(); }
      return;
    }
    if (key === 'Escape') { uiSound('cancel'); closeGarage(); return; }
    if (key === 'ArrowUp' || key === 'KeyW') { g.index = (g.index + GARAGE_MENU.length - 1) % GARAGE_MENU.length; uiSound('cursor'); }
    else if (key === 'ArrowDown' || key === 'KeyS') { g.index = (g.index + 1) % GARAGE_MENU.length; uiSound('cursor'); }
    else if (key === 'Enter' || key === ' ') {
      const c = GARAGE_MENU[g.index];
      uiSound('confirm');
      if (c === '修理战车') garageRepair();
      else if (c === '补给弹药') garageResupply();
      else if (c === '更换武器') { g.page = 'weapon'; g.weaponIndex = 0; }
      else if (c === '战车改装') { g.page = 'mod'; g.modIndex = 0; }
      else if (c === '底盘租赁') { g.page = 'chassis'; g.chassisIndex = 0; }
      else closeGarage();
    }
  }

  function handleShopKey(key) {
    const sh = World.shop;
    if (key === 'Escape') { uiSound('cancel'); closeShop(); return; }
    // Tab / C 切换购买与出售模式
    if (key === 'Tab' || key === 'KeyC') {
      sh.mode = sh.mode === 'buy' ? 'sell' : 'buy';
      sh.index = 0;
      uiSound('confirm');
      return;
    }
    const list = sh.mode === 'buy' ? shopEntries() : sellEntries();
    if (sh.mode === 'buy') {
      if (key === 'ArrowLeft' || key === 'KeyA') { sh.page = (sh.page + SHOP_PAGES.length - 1) % SHOP_PAGES.length; sh.index = 0; uiSound('cursor'); return; }
      if (key === 'ArrowRight' || key === 'KeyD') { sh.page = (sh.page + 1) % SHOP_PAGES.length; sh.index = 0; uiSound('cursor'); return; }
    }
    if (!list.length) { sh.index = 0; return; }
    if (key === 'ArrowUp' || key === 'KeyW') { sh.index = (sh.index + list.length - 1) % list.length; uiSound('cursor'); }
    else if (key === 'ArrowDown' || key === 'KeyS') { sh.index = (sh.index + 1) % list.length; uiSound('cursor'); }
    else if (key === 'Enter' || key === ' ') {
      const entry = list[sh.index];
      uiSound('confirm');
      if (sh.mode === 'buy') buyEntry(entry); else sellEntry(entry);
    }
  }

  function click(x, y) {
    const pad = (global.Input && global.Input.TAP_PAD) || 0;
    const inRect = (global.Input && global.Input.inRect) || function (r, px, py) {
      return px >= r[0] && px <= r[0] + r[2] && py >= r[1] && py <= r[1] + r[3];
    };
    if (World.dialog) { advanceDialog(); return; }

    if (World.shop.open) {
      const sh = World.shop;
      // 顶部 购买/出售 与 分类 标签
      for (let i = 0; i < SHOP_MODES.length; i++) {
        const r = shopModeTabRect(i);
        if (inRect(r, x, y, pad)) {
          const mode = i === 0 ? 'buy' : 'sell';
          if (sh.mode !== mode) { sh.mode = mode; sh.index = 0; uiSound('confirm'); }
          return;
        }
      }
      if (sh.mode === 'buy') {
        for (let i = 0; i < SHOP_PAGES.length; i++) {
          const r = shopPageTabRect(i);
          if (inRect(r, x, y, pad)) {
            if (sh.page !== i) { sh.page = i; sh.index = 0; uiSound('cursor'); }
            return;
          }
        }
      }
      const list = sh.mode === 'buy' ? shopEntries() : sellEntries();
      const start = listWindowStart(sh.index, list.length, SHOP_LIST_VISIBLE);
      for (let k = 0; k < SHOP_LIST_VISIBLE && start + k < list.length; k++) {
        const i = start + k;
        const r = shopRowRect(k);
        if (inRect(r, x, y, pad)) {
          sh.index = i;
          uiSound('confirm');
          if (sh.mode === 'buy') buyEntry(list[i]); else sellEntry(list[i]);
          return;
        }
      }
      return;
    }

    if (World.garage.open) {
      const g = World.garage;
      const sub = g.page === 'weapon' ? { list: garageWeaponList(), key: 'weaponIndex', act: garageSwapWeapon }
        : (g.page === 'chassis' ? { list: garageChassisList(), key: 'chassisIndex', act: garageChassisAction }
        : (g.page === 'mod' ? { list: garageModList(), key: 'modIndex', act: garageUpgrade } : null));
      if (sub) {
        const start = listWindowStart(g[sub.key], sub.list.length, GARAGE_LIST_VISIBLE);
        for (let k = 0; k < GARAGE_LIST_VISIBLE && start + k < sub.list.length; k++) {
          const i = start + k;
          const r = garageRowRect(k);
          if (inRect(r, x, y, pad)) {
            g[sub.key] = i;
            sub.act();
            return;
          }
        }
        return;
      }
      GARAGE_MENU.forEach(function (label, i) {
        const r = garageRowRect(i);
        if (inRect(r, x, y, pad)) {
          g.index = i;
          if (label === '修理战车') garageRepair();
          else if (label === '补给弹药') garageResupply();
          else if (label === '更换武器') { g.page = 'weapon'; g.weaponIndex = 0; }
          else if (label === '战车改装') { g.page = 'mod'; g.modIndex = 0; }
          else if (label === '底盘租赁') { g.page = 'chassis'; g.chassisIndex = 0; }
          else closeGarage();
          return;
        }
      });
      return;
    }

    if (!World.menuOpen) return;

    if (World.menuPage === 'items') {
      const keys = Object.keys(World.state.items);
      const start = listWindowStart(World.menuItemIndex, keys.length, MENU_ITEM_VISIBLE);
      for (let k = 0; k < MENU_ITEM_VISIBLE && start + k < keys.length; k++) {
        const i = start + k;
        const r = menuItemRect(k);
        if (inRect(r, x, y, pad)) {
          World.menuItemIndex = i;
          uiSound('confirm');
          useItemOutside(keys[i]);
          return;
        }
      }
      return;
    }

    if (World.menuPage === 'settings') {
      const entries = settingsEntries();
      entries.forEach(function (label, i) {
        const r = menuSettingsRect(i);
        if (inRect(r, x, y, pad)) {
          World.settingsIndex = i;
          if (i === 0) { global.Sound.toggleMuted(); uiSound('confirm'); }
          else if (i === 1) {
            const next = (volumeLevel() + 1) % VOLUME_STEPS.length;
            global.Sound.setVolume(VOLUME_STEPS[next]);
            uiSound('confirm');
          } else if (i === 2) {
            const cur = QUALITY_MODES.indexOf(qualityLevel());
            const next = QUALITY_MODES[(cur + 1) % QUALITY_MODES.length];
            global.SAVE.saveSettings({ quality: next });
            uiSound('confirm');
          } else if (i === 3) {
            const next = assetSkin() === 'classic' ? 'imported' : 'classic';
            global.SAVE.saveSettings({ assetsSkin: next });
            if (global.IMPORTED_ASSETS && global.IMPORTED_ASSETS.refresh) global.IMPORTED_ASSETS.refresh();
            uiSound('confirm');
          } else { uiSound('cancel'); World.menuPage = 'main'; }
        }
      });
      return;
    }

    if (World.menuPage === 'saveSlot') {
      const summaries = global.SAVE.listSlots();
      summaries.forEach(function (s, i) {
        const r = menuSlotRect(i);
        if (inRect(r, x, y, pad)) {
          World.slotMenuIndex = i;
          saveToSlot(i);
          showDialog([ s.occupied ? ("进度已覆盖保存到槽位 " + (i + 1) + "。") : ("进度已保存到槽位 " + (i + 1) + "。") ],
            function () { World.menuOpen = false; });
        }
      });
      return;
    }

    if (World.menuPage === 'equipDetail') {
      const m = members()[World.equipMemberIndex];
      const entries = equipEntries(m);
      const start = listWindowStart(World.equipEntryIndex, entries.length, MENU_LIST_VISIBLE);
      for (let k = 0; k < MENU_LIST_VISIBLE && start + k < entries.length; k++) {
        const i = start + k;
        const r = menuListRect(k);
        if (inRect(r, x, y, pad)) {
          World.equipEntryIndex = i;
          applyEquip(m, entries[i]);
          return;
        }
      }
      return;
    }
    if (World.menuPage === 'equip') {
      EQUIP_MEMBERS.forEach(function (label, i) {
        const r = menuEquipRect(i);
        if (inRect(r, x, y, pad)) {
          World.menuIndex = i;
          if (label === '返回') World.menuPage = 'main';
          else { World.equipMemberIndex = i === 0 ? 0 : 1; World.equipEntryIndex = 0; World.menuPage = 'equipDetail'; }
          return;
        }
      });
      return;
    }
    if (World.menuPage === 'status' || World.menuPage === 'quest') return;

    MAIN_MENU.forEach(function (label, i) {
      const r = menuMainRect(i);
      if (inRect(r, x, y, pad)) {
        World.menuIndex = i;
        uiSound('confirm');
        if (label === '状态') World.menuPage = 'status';
        else if (label === '装备') { World.menuPage = 'equip'; World.menuIndex = 0; World.equipEntryIndex = 0; }
        else if (label === '道具') { World.menuPage = 'items'; World.menuItemIndex = 0; }
        else if (label === '任务') World.menuPage = 'quest';
        else if (label === '声音') { World.menuPage = 'settings'; World.settingsIndex = 0; }
        else if (label === '存档') { World.menuPage = 'saveSlot'; World.slotMenuIndex = World.currentSlot; }
        else World.menuOpen = false;
      }
    });
  }

  /* ---------- 更新 ---------- */

  function update(dt) {
    if (!World.active) return;
    World._time += dt;
    if (World.mountFx) {
      World.mountFx.t -= dt;
      if (World.mountFx.t <= 0) World.mountFx = null;
    }
    if (World.moveLock) {
      World.moveTimer -= dt;
      if (World.moveTimer <= 0) arrive();
    }
    if (global.Particles && World.map && World.state) {
      global.Particles.configure(World.map.theme, World.state.map, World.map);
      global.Particles.update(dt);
    }
  }

  /* ---------- 渲染 ---------- */

  const TILE_STYLE = {
    town: {
      '.': '#b38a5a', 'o': '#a87f50', 'i': '#7fb7b8', '#': '#3d3423',
      'R': '#5e554a', 'T': '#6b5a3a', 'G': '#8a4b2e', 'V': '#5a7a7c', 'S': '#8a6b3a',
      'E': '#8a6b3a', 'K': '#5e6b57', 'P': '#6b5a8a', 'Q': '#8a6b57', 'C': '#8a6b57',
      'A': '#6b5a8a', 'M': '#5e6b57', 'H': '#5e6b57', 'J': '#8a6b3a'
    },
    wild: {
      'g': '#5e6b57', 's': '#c98d4b', '.': '#6b5a3a', 'R': '#4a453c',
      'T': '#5a4630', 'D': '#3c4a52', '#': '#2b2620',
      'N': '#6b5a8a', 'L': '#8a6b57', 'X': '#7fb7b8', 'Z': '#8a4b2e'
    },
    dungeon: {
      'F': '#2d3435', 'W': '#1b1f20', 'B': '#8a4b2e', 'X': '#7fb7b8', '#': '#171b1c', 'Z': '#8a4b2e'
    }
  };

  function hash(x, y) { return ((x * 73856093) ^ (y * 19349663)) >>> 0; }

  /* 旧瓦片渲染：仅用于尚未升级到环境缓存的 dungeon 主题（第四轮替换） */
  function renderLegacyTiles(ctx, theme, camX, camY) {
    const cols = Math.ceil(VIEW_W / TILE), rows = Math.ceil(VIEW_H / TILE);
    const style = TILE_STYLE[theme];
    for (let ry = 0; ry < rows; ry++) {
      for (let rx = 0; rx < cols; rx++) {
        const mx = camX + rx, my = camY + ry;
        const ch = global.MAPS.tileAt(World.map, mx, my);
        ctx.fillStyle = style[ch] || '#2d3435';
        ctx.fillRect(rx * TILE, ry * TILE, TILE, TILE);
        const h = hash(mx, my);
        if (ch === 'g' || ch === 'F') {
          ctx.fillStyle = 'rgba(255,255,255,.06)';
          ctx.fillRect((h % 12) + rx * TILE, (h % 10) + ry * TILE, 2, 2);
        }
        if (ch === 'R' || ch === 'T') {
          ctx.fillStyle = 'rgba(0,0,0,.25)';
          ctx.fillRect(rx * TILE + 3, ry * TILE + 8, 10, 5);
        }
        if (ch === 'B') {
          ctx.strokeStyle = '#e89a4a';
          ctx.strokeRect(rx * TILE + 2, ry * TILE + 2, TILE - 4, TILE - 4);
        }
        if (ch === 'V') {
          ctx.fillStyle = 'rgba(255,255,255,.18)';
          ctx.fillRect(rx * TILE + 4, ry * TILE + 4, 8, 8);
          ctx.fillStyle = '#1b1f20';
          ctx.fillText('V', rx * TILE + 6, ry * TILE + 12);
        }
        if (ch === 'S') {
          ctx.fillStyle = 'rgba(255,255,255,.18)';
          ctx.fillRect(rx * TILE + 4, ry * TILE + 4, 8, 8);
          ctx.fillStyle = '#1b1f20';
          ctx.fillText('S', rx * TILE + 6, ry * TILE + 12);
        }
        if (ch === 'E' || ch === 'K' || ch === 'P' || ch === 'Q' || ch === 'N' || ch === 'L' || ch === 'C' || ch === 'A' || ch === 'M' || ch === 'H' || ch === 'J') {
          ctx.fillStyle = 'rgba(232,154,74,.35)';
          ctx.fillRect(rx * TILE + 3, ry * TILE + 3, 10, 10);
          ctx.fillStyle = '#1b1f20';
          ctx.fillText(ch, rx * TILE + 5, ry * TILE + 12);
        }
      }
    }
  }

  function render(ctx) {
    if (ctx.setTransform) ctx.setTransform(1, 0, 0, 1, 0, 0);
    const st = World.state;
    const theme = World.map.theme;
    const mapId = st.map || 'town';
    ctx.fillStyle = '#1b1f20';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);

    const cols = Math.ceil(VIEW_W / TILE), rows = Math.ceil(VIEW_H / TILE);
    const camX = Math.max(0, Math.min(World.x - Math.floor(cols / 2), World.map.rows[0].length - cols));
    const camY = Math.max(0, Math.min(World.y - Math.floor(rows / 2), World.map.rows.length - rows));
    World._cam = { x: camX, y: camY };

    // 1-4 背景 / 远景 / 地面 / 地面纹理（确定性缓存）
    const env = global.ENV ? global.ENV.getGround(mapId, World.map, theme) : null;
    if (env) {
      global.ENV.drawBackdrop(ctx, theme, camX, camY, World.map, env.cols, env.rows);
      ctx.drawImage(env.canvas, -camX * TILE, -camY * TILE);
    } else {
      renderLegacyTiles(ctx, theme, camX, camY);
    }

    // 5-6 实体投影与实体（1px 描边精灵；基准图在描边画布内偏移 (1,1)）
    const px = (World.x - camX) * TILE, py = (World.y - camY) * TILE;
    const aboard = st.tank.aboard && !st.tank.broken;
    const shadow = (global.Lighting && global.Lighting.groundShadow)
      ? function (cx, cy, rx, ry, a) { global.Lighting.groundShadow(ctx, cx, cy, rx, ry, a); }
      : function (cx, cy, rx, ry, a) {
          ctx.fillStyle = 'rgba(12,9,5,' + a + ')';
          ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
        };
    const moving = World.moveLock;
    const stepBob = moving ? ((Math.floor(World._time * 20) & 1) ? -1 : 0) : 0;
    const fx = World.mountFx;
    const fxK = fx ? Math.max(0, fx.t / fx.dur) : 0;
    const hop = fx ? -Math.round(2 * fxK) : 0;
    if (aboard) {
      shadow(px + 8, py + 13, 13, 4, 0.18);
      shadow(px + 8, py + 13, 10, 3, 0.34);
      SPRITES.draw(ctx, global.SPRITES.forTank(st.tank.chassis), px - 5, py - 4 + hop + stepBob, 1, false);
    } else {
      shadow(px + 6, py + 13, 10, 3, 0.16);
      shadow(px + 6, py + 13, 7.5, 2.4, 0.34);
    // 步行两帧：移动时交替抬腿（替代整体 1px 抖动）；静止时用立正帧
    const walkFrame = moving && (Math.floor(World._time * 8) & 1) ? 'hunter_step' : 'hunter';
      SPRITES.draw(ctx, SPRITES.get(walkFrame), px - 1, py - 3 + hop, 1, false);
    }
    if (st.dog.hp > 0) {
      const dx = World.dir.x !== 0 ? -World.dir.x * TILE : -TILE;
      const dpx = px + dx, dpy = py + 4;
      const dbob = moving ? ((Math.floor(World._time * 20 + 0.5) & 1) ? -1 : 0) : 0;
      shadow(dpx + 6, dpy + 9, 7, 2.4, 0.28);
      SPRITES.draw(ctx, SPRITES.get('dog'), dpx - 1, dpy - 1 + dbob, 1, false);
    }
    // 乘骑 / 下车：像素尘环扩散（0.24s 后消失）
    if (fx) {
      const rx = 10 + (1 - fxK) * 9, ry = 4 + (1 - fxK) * 4;
      ctx.fillStyle = 'rgba(236,214,168,' + (0.55 * fxK).toFixed(3) + ')';
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        ctx.fillRect(Math.round(px + 8 + Math.cos(a) * rx) - 1, Math.round(py + 12 + Math.sin(a) * ry), 2, 2);
      }
    }

    // 8 光照层（统一光源注册 + 环境光叠加 + 战车头灯 / 乘骑补光）
    if (global.Lighting) {
      global.Lighting.beginFrame();
      if (env && env.lights) {
        for (let i = 0; i < env.lights.length; i++) global.Lighting.add(env.lights[i]);
      }
      if (aboard) {
        global.Lighting.add({ x: World.x * TILE + 30, y: World.y * TILE + 10, radius: 26, color: '#ffd489', intensity: 0.15, flicker: 0.02 });
      }
      // 地牢主题：玩家周身微弱环光，保证暗处角色可读
      if (theme === 'dungeon') {
        global.Lighting.add({ x: World.x * TILE + 8, y: World.y * TILE + 8, radius: 48, color: '#a8d8d0', intensity: 0.26, flicker: 0.02 });
      }
      if (fx) {
        global.Lighting.add({ x: World.x * TILE + 8, y: World.y * TILE + 12, radius: 38, color: '#ffe2a8', intensity: 0.26 * fxK });
      }
      global.Lighting.render(ctx, { theme: theme, camX: camX, camY: camY, time: World._time });
    }
    // 9 粒子层
    if (global.Particles) {
      global.Particles.configure(theme, mapId, World.map);
      global.Particles.draw(ctx, theme, camX, camY, World._time);
    }
    // 10 后处理层（在 UI 之前，避免影响文字清晰度）
    if (global.PostFX) global.PostFX.apply(ctx, { theme: theme, time: World._time });

    // 11 UI：地图名 + 当前任务（压缩为单行，避免遮挡上排瓦片/NPC）
    const activeQuest = global.GAME_DATA.currentQuest(st);
    const titleText = activeQuest ? (World.map.name + " · " + activeQuest.title) : World.map.name;
    const titleW = Math.min(220, 16 + titleText.length * 10);
    if (global.UI) {
      global.UI.panel(ctx, 6, 2, titleW, 16, { fill: 'rgba(27,31,32,.78)', rivets: false, border: 'rgba(94,107,87,.5)' });
      global.UI.text(ctx, titleText, 13, 13, { size: 10, color: '#e8dcc4' });
    } else {
      ctx.fillStyle = 'rgba(27,31,32,.78)';
      ctx.fillRect(6, 2, titleW, 15);
      ctx.fillStyle = '#e8dcc4'; ctx.font = '10px sans-serif';
      ctx.fillText(titleText, 12, 13);
    }

    // 弹窗打开时隐藏 HUD，避免与面板边缘叠压；关闭后恢复
    if (!World.shop.open && !World.garage.open && !World.menuOpen && !World.dialog) renderHud(ctx);
    if (World.shop.open) renderShop(ctx);
    if (World.garage.open) renderGarage(ctx);
    if (World.menuOpen) renderMenu(ctx);
    if (World.dialog) renderDialog(ctx);
  }

  function renderHud(ctx) {
    const st = World.state, t = st.tank;
    // 贴右下角：避开左上城镇建筑/NPC 与右上荒野地标（废墟 / 残骸）
    if (global.UI) {
      global.UI.panel(ctx, 262, 170, 116, 40, { fill: 'rgba(27,31,32,.84)', rivets: false });
      global.UI.text(ctx, st.hunter.name + " Lv." + st.hunter.level, 268, 182, { size: 10, color: '#e8dcc4' });
      global.UI.bar(ctx, 268, 184, 104, 5, st.hunter.hp / st.hunter.maxHp, '#e89a4a');
      global.UI.text(ctx, "HP " + st.hunter.hp + "/" + st.hunter.maxHp, 268, 197, { size: 9, color: '#b3a88d' });
      global.UI.text(ctx, "G " + st.hunter.money + (t.aboard ? " · 战车" : ""), 268, 207, { size: 9, color: '#b3a88d' });
      return;
    }
    ctx.fillStyle = 'rgba(27,31,32,.82)';
    ctx.fillRect(262, 170, 116, 40);
    ctx.strokeStyle = 'rgba(61,70,71,.9)'; ctx.lineWidth = 1; ctx.strokeRect(262.5, 170.5, 115, 39);
    ctx.fillStyle = '#e8dcc4'; ctx.font = '10px sans-serif';
    ctx.fillText(st.hunter.name + " Lv." + st.hunter.level, 268, 182);
    bar(ctx, 268, 184, 104, st.hunter.hp / st.hunter.maxHp, '#e89a4a');
    ctx.fillStyle = '#b3a88d';
    ctx.fillText("HP " + st.hunter.hp + "/" + st.hunter.maxHp, 268, 197);
    ctx.fillText("G " + st.hunter.money + (t.aboard ? " · 战车" : ""), 268, 208);
  }

  function bar(ctx, x, y, w, ratio, color) {
    ctx.fillStyle = '#1b1f20'; ctx.fillRect(x, y, w, 5);
    ctx.fillStyle = color; ctx.fillRect(x + 1, y + 1, (w - 2) * Math.max(0, Math.min(1, ratio)), 3);
  }

  function panel(ctx, x, y, w, h) {
    if (global.UI) { global.UI.panel(ctx, x, y, w, h, {}); return; }
    ctx.fillStyle = 'rgba(36,42,43,.96)';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = '#3d4647'; ctx.strokeRect(x, y, w, h);
  }

  function menuRow(ctx, r, sel, label, disabled) {
    if (global.UI) {
      global.UI.button(ctx, r, label, { selected: sel, disabled: disabled, size: r[3] >= 20 ? 10 : 9 });
      return;
    }
    ctx.fillStyle = sel ? '#c98d4b' : (disabled ? 'rgba(45,52,53,.5)' : '#2d3435');
    ctx.fillRect(r[0], r[1], r[2], r[3]);
    ctx.strokeStyle = '#3d4647';
    ctx.strokeRect(r[0], r[1], r[2], r[3]);
    ctx.fillStyle = sel ? '#1b1f20' : (disabled ? '#7d7563' : '#e8dcc4');
    ctx.font = '10px sans-serif';
    ctx.fillText(label, r[0] + 10, r[1] + 14);
  }

  /* ---------- 统一 UI 布局（渲染与点击共用，避免错位） ---------- */

  const UI_BOX = { x: 92, y: 10, w: 200, h: 196 };

  function listWindowStart(sel, total, visible) {
    if (total <= visible) return 0;
    let start = sel - Math.floor(visible / 2);
    if (start < 0) start = 0;
    if (start > total - visible) start = total - visible;
    return start;
  }
  function menuMainRect(i) { return [108, 40 + i * 22, 168, 21]; }
  function menuSettingsRect(i) { return [108, 48 + i * 26, 168, 22]; }
  function menuSlotRect(i) { return [108, 58 + i * 26, 168, 22]; }
  function menuEquipRect(i) { return [108, 54 + i * 30, 168, 24]; }
  function menuListRect(k) { return [104, 54 + k * 17, 176, 16]; }
  function menuItemRect(k) { return [104, 54 + k * 20, 176, 18]; }
  const MENU_LIST_VISIBLE = 8;
  const MENU_ITEM_VISIBLE = 7;

  function uiHeaderHint(ctx, text) {
    if (global.UI) global.UI.text(ctx, text, 280, 24, { size: 9, align: 'right', color: '#b3a88d' });
  }

  function renderMenu(ctx) {
    if (global.UI) {
      global.UI.dim(ctx, 0.45);
      global.UI.panel(ctx, UI_BOX.x, UI_BOX.y, UI_BOX.w, UI_BOX.h, { title: '菜单' });
      uiHeaderHint(ctx, 'Esc 返回');
    } else {
      ctx.fillStyle = 'rgba(36,42,43,.96)'; ctx.fillRect(UI_BOX.x, UI_BOX.y, UI_BOX.w, UI_BOX.h);
      ctx.strokeStyle = '#3d4647'; ctx.strokeRect(UI_BOX.x, UI_BOX.y, UI_BOX.w, UI_BOX.h);
    }
    const TX = 108, TW = 168;

    if (World.menuPage === 'main') {
      MAIN_MENU.forEach(function (label, i) {
        menuRow(ctx, menuMainRect(i), i === World.menuIndex, label, false);
      });
      if (global.UI) global.UI.text(ctx, "↑↓ 选择 · Enter 确认", 192, 199, { size: 9, align: 'center', color: '#b3a88d' });
    } else if (World.menuPage === 'status') {
      const st = World.state;
      drawMemberStatus(ctx, st.hunter, TX, 52);
      drawMemberStatus(ctx, st.dog, TX, 104);
      const t = st.tank, def = global.GAME_DATA.tankDefs[t.chassis];
      if (global.UI) {
        global.UI.text(ctx, "战车 " + (def ? def.name : ''), TX, 156, { size: 9, color: '#7fb7b8' });
        global.UI.bar(ctx, TX, 162, 80, 6, t.hp / t.maxHp, '#e89a4a');
        global.UI.bar(ctx, TX + 88, 162, 80, 6, t.armor / t.maxArmor, '#7fb7b8');
        global.UI.text(ctx, "HP " + t.hp + "/" + t.maxHp + "  甲 " + t.armor + "/" + t.maxArmor, TX, 180, { size: 9, color: '#b3a88d' });
        global.UI.text(ctx, "Esc 返回", 192, 199, { size: 9, align: 'center', color: '#b3a88d' });
      }
    } else if (World.menuPage === 'settings') {
      const entries = settingsEntries();
      entries.forEach(function (label, i) {
        menuRow(ctx, menuSettingsRect(i), i === World.settingsIndex, label, false);
      });
      if (global.UI) global.UI.text(ctx, "Enter 切换 · Esc 返回", 192, 186, { size: 9, align: 'center', color: '#b3a88d' });
    } else if (World.menuPage === 'saveSlot') {
      const summaries = global.SAVE.listSlots();
      if (global.UI) global.UI.text(ctx, "选择存档槽位（★ 当前槽）", TX, 44, { size: 9, color: '#e8b25c' });
      summaries.forEach(function (s, i) {
        const sel = i === World.slotMenuIndex;
        const isCur = i === World.currentSlot;
        let line;
        if (s.occupied) {
          line = (isCur ? '★ ' : '   ') + "槽" + (i + 1) + " Lv." + s.level + " G" + s.money +
            " " + truncateText(s.mapName || '', 8) + " " + truncateText(s.stageTitle || '', 9);
        } else {
          line = (isCur ? '★ ' : '   ') + "槽" + (i + 1) + " 空槽位（新进度）";
        }
        const r = menuSlotRect(i);
        if (global.UI) {
          global.UI.button(ctx, r, global.UI.truncate(ctx, truncateText(line, 30), 154, '9px sans-serif'), { selected: sel, size: 9 });
        }
      });
      if (global.UI) global.UI.text(ctx, "Enter 保存到选中槽 · Esc 返回", 192, 186, { size: 9, align: 'center', color: '#b3a88d' });
    } else if (World.menuPage === 'equip') {
      if (global.UI) global.UI.text(ctx, "选择要查看 / 更换装备的成员", TX, 44, { size: 9, color: '#e8b25c' });
      EQUIP_MEMBERS.forEach(function (label, i) {
        menuRow(ctx, menuEquipRect(i), i === World.menuIndex, label, false);
      });
      if (global.UI) global.UI.text(ctx, "Enter 选择 · Esc 返回", 192, 186, { size: 9, align: 'center', color: '#b3a88d' });
    } else if (World.menuPage === 'equipDetail') {
      const m = members()[World.equipMemberIndex];
      const entries = equipEntries(m);
      if (global.UI) {
        global.UI.text(ctx, m.name + " 的装备", TX, 44, { size: 9, color: '#e8b25c' });
        if (entries.length > MENU_LIST_VISIBLE) {
          global.UI.text(ctx, (World.equipEntryIndex + 1) + "/" + entries.length, 280, 44, { size: 9, align: 'right', color: '#b3a88d' });
        }
      }
      const start = listWindowStart(World.equipEntryIndex, entries.length, MENU_LIST_VISIBLE);
      for (let k = 0; k < MENU_LIST_VISIBLE && start + k < entries.length; k++) {
        const i = start + k, e = entries[i];
        const r = menuListRect(k);
        if (global.UI) {
          global.UI.button(ctx, r, global.UI.truncate(ctx, e.label, 160, '9px sans-serif'), { selected: i === World.equipEntryIndex, size: 9 });
        }
      }
      if (global.UI) global.UI.text(ctx, "Enter 装备 / 卸下 · Esc 返回", 192, 199, { size: 9, align: 'center', color: '#b3a88d' });
    } else if (World.menuPage === 'items') {
      const st = World.state, DATA = global.GAME_DATA;
      const keys = Object.keys(st.items);
      if (World.menuItemIndex >= keys.length) World.menuItemIndex = 0;
      if (!keys.length && global.UI) global.UI.text(ctx, "行囊空空如也。", 192, 100, { align: 'center', color: '#b3a88d' });
      const start = listWindowStart(World.menuItemIndex, keys.length, MENU_ITEM_VISIBLE);
      for (let k = 0; k < MENU_ITEM_VISIBLE && start + k < keys.length; k++) {
        const i = start + k, key = keys[i], def = DATA.items[key];
        const r = menuItemRect(k);
        const label = "[" + DATA.rarityName('item', key) + "] " + def.name + " ×" + st.items[key];
        if (global.UI) {
          global.UI.button(ctx, r, global.UI.truncate(ctx, label, 160, '9px sans-serif'), {
            selected: i === World.menuItemIndex,
            color: DATA.rarityColor('item', key),
            size: 9
          });
        }
      }
      if (global.UI) {
        if (keys.length > MENU_ITEM_VISIBLE) global.UI.text(ctx, (World.menuItemIndex + 1) + "/" + keys.length, 280, 44, { size: 9, align: 'right', color: '#b3a88d' });
        global.UI.text(ctx, "Enter 使用 · Esc 返回", 192, 199, { size: 9, align: 'center', color: '#b3a88d' });
      }
    } else if (World.menuPage === 'quest') {
      const st = World.state, DATA = global.GAME_DATA;
      ctx.save();
      ctx.beginPath(); ctx.rect(100, 34, 184, 170); ctx.clip();
      let y = 46;
      const put = function (txt, x, yy, color, bold) {
        if (global.UI) global.UI.text(ctx, txt, x, yy, { size: 9, color: color || '#e8dcc4', bold: !!bold });
      };
      put("【主线】", 104, y, '#e8b25c', true); y += 11;
      const q = DATA.currentQuest(st);
      if (q) {
        put(UI.truncate(ctx, q.title, 168, '9px sans-serif'), 104, y); y += 11;
        const dl = UI.wrapText(ctx, q.desc, 170, '9px sans-serif').slice(0, 2);
        dl.forEach(function (seg) { put(seg, 104, y, '#b3a88d'); y += 10; });
        if (q.needKills) { put("讨伐进度：" + Math.min(st.kills, q.needKills) + " / " + q.needKills, 104, y, '#b3a88d'); y += 10; }
      } else { put("主线已阶段性完成", 104, y); y += 11; }
      y += 3;
      const pq = DATA.currentPostQuest(st), postStage = DATA.postStage(st);
      put("【后日谈】", 104, y, '#e8b25c', true); y += 11;
      if (pq) {
        put(UI.truncate(ctx, pq.title, 168, '9px sans-serif'), 104, y); y += 11;
        const pl = UI.wrapText(ctx, pq.desc, 170, '9px sans-serif').slice(0, 2);
        pl.forEach(function (seg) { put(seg, 104, y, '#b3a88d'); y += 10; });
      } else if (postStage >= 0) { put("后日谈已完成", 104, y); y += 11; }
      else { put("（暂未解锁）", 104, y, '#b3a88d'); y += 11; }
      y += 3;
      put("【支线】", 104, y, '#e8b25c', true); y += 11;
      const side = DATA.sideQuests || [];
      for (let i = 0; i < side.length; i++) {
        const sq = side[i];
        const rec = st.sideQuests && st.sideQuests[sq.id];
        const stt = rec ? rec.state : 'available';
        let label = sq.title;
        if (stt === 'active') label += " " + Math.min(DATA.sideProgress(st, sq), sq.needKills || sq.needCount) + "/" + (sq.needKills || sq.needCount);
        else if (stt === 'done') label += " ✓";
        const col = i % 2, row = Math.floor(i / 2);
        put(UI.truncate(ctx, label, 82, '9px sans-serif'), 104 + col * 88, y + row * 10, stt === 'done' ? '#7fb7b8' : '#e8dcc4');
      }
      y += Math.ceil(side.length / 2) * 10;
      const bountyKeys = Object.keys(st.bounties || {});
      const bTxt = bountyKeys.length ? ("已讨伐赏金首：" + bountyKeys.map(function (id) { return DATA.enemies[id].name; }).join("、")) : "暂无已讨伐的赏金首。";
      put(UI.truncate(ctx, bTxt, 170, '9px sans-serif'), 104, Math.min(y + 2, 192), '#b3a88d');
      ctx.restore();
    }
  }

  function drawMemberStatus(ctx, m, x, y) {
    const DATA = global.GAME_DATA;
    const atk = DATA.memberAtk(m), def = DATA.memberDef(m);
    if (global.UI) {
      global.UI.text(ctx, m.name + "  Lv." + m.level, x, y, { size: 10, bold: true });
      global.UI.bar(ctx, x, y + 5, 112, 5, m.hp / m.maxHp, '#e89a4a');
      global.UI.text(ctx, "HP " + m.hp + "/" + m.maxHp + "  攻 " + atk + "  防 " + def, x, y + 22, { size: 9, color: '#b3a88d' });
      global.UI.text(ctx, "EXP " + m.xp + "/" + m.nextXp, x, y + 34, { size: 9, color: '#b3a88d' });
      return;
    }
    ctx.fillStyle = '#e8dcc4';
    ctx.fillText(m.name + "  Lv." + m.level, x, y);
    ctx.fillStyle = '#b3a88d';
    ctx.fillText("HP " + m.hp + "/" + m.maxHp + "  攻击 " + atk + "  防御 " + def, x, y + 16);
    ctx.fillText("EXP " + m.xp + "/" + m.nextXp, x, y + 30);
  }

  function shopStatText(entry) {
    if (entry.kind === 'gear') {
      const d = entry.def;
      return (d.atk ? " 攻" + d.atk : "") + (d.def ? " 防" + d.def : "");
    }
    if (entry.kind === 'item') {
      const d = entry.def;
      if (d.effect === 'heal') return " 恢复" + d.heal + " HP";
      if (d.effect === 'cure') return " 解异常";
      if (d.effect === 'repair') return " 修车 HP" + d.tankHp;
      if (d.effect === 'repairArmor') return " 补甲" + d.armor;
      return "";
    }
    return " 攻" + entry.def.atk + " 重" + entry.def.weight;
  }

  const GARAGE_LIST_VISIBLE = 6;
  const GARAGE_ROW_H = 14, GARAGE_ROW_GAP = 2, GARAGE_LIST_Y = 86;
  function garageRowRect(k) { return [60, GARAGE_LIST_Y + k * (GARAGE_ROW_H + GARAGE_ROW_GAP), 264, GARAGE_ROW_H]; }

  function renderGarage(ctx) {
    const g = World.garage, st = World.state, t = st.tank;
    const DATA = global.GAME_DATA;
    const def = DATA.tankDefs[t.chassis];
    if (global.UI) {
      global.UI.dim(ctx, 0.45);
      global.UI.panel(ctx, 44, 8, 296, 194, { title: '战车车库' });
      if (g.page === 'weapon' || g.page === 'chassis' || g.page === 'mod') {
        const total = g.page === 'weapon' ? garageWeaponList().length : (g.page === 'chassis' ? garageChassisList().length : garageModList().length);
        if (total > GARAGE_LIST_VISIBLE) {
          const sel = g.page === 'weapon' ? g.weaponIndex : (g.page === 'chassis' ? g.chassisIndex : g.modIndex);
          global.UI.text(ctx, (sel + 1) + "/" + total, 328, 22, { size: 9, align: 'right', color: '#b3a88d' });
        }
      }
    } else {
      panel(ctx, 72, 48, 240, 160);
    }

    // 战车预览（右上角，2× 描边精灵 + 地面投影；按当前底盘取型号精灵）
    const sp = global.SPRITES.forTank(t.chassis);
    if (sp && global.UI) {
      if (global.Lighting && global.Lighting.groundShadow) global.Lighting.groundShadow(ctx, 278, 66, 28, 5, 0.30);
      global.SPRITES.draw(ctx, sp, 254, 32, 2, false);
    }

    if (global.UI) {
      global.UI.text(ctx, def.name + " · 载重 " + DATA.tankLoad(t) + "/" + t.capacity, 60, 44, { size: 10 });
      global.UI.bar(ctx, 60, 50, 112, 7, t.hp / t.maxHp, '#e89a4a');
      global.UI.text(ctx, "HP " + t.hp + "/" + t.maxHp, 178, 57, { size: 9, color: '#b3a88d' });
      global.UI.bar(ctx, 60, 64, 112, 7, t.armor / t.maxArmor, '#7fb7b8');
      global.UI.text(ctx, "装甲 " + t.armor + "/" + t.maxArmor, 178, 71, { size: 9, color: '#b3a88d' });
      ctx.fillStyle = 'rgba(94,107,87,.45)'; ctx.fillRect(60, 82, 264, 1);
    } else {
      ctx.fillStyle = '#e8dcc4'; ctx.font = '10px sans-serif';
      ctx.fillText(def.name + " · 载重 " + DATA.tankLoad(t) + "/" + t.capacity, 88, 86);
      bar(ctx, 88, 92, 96, t.hp / t.maxHp, '#e89a4a');
      ctx.fillStyle = '#b3a88d';
      ctx.fillText("HP " + t.hp + "/" + t.maxHp, 190, 98);
      bar(ctx, 88, 102, 96, t.armor / t.maxArmor, '#7fb7b8');
      ctx.fillText("装甲 " + t.armor + "/" + t.maxArmor, 190, 108);
    }

    if (g.page === 'weapon') {
      const list = garageWeaponList();
      const start = listWindowStart(g.weaponIndex, list.length, GARAGE_LIST_VISIBLE);
      for (let k = 0; k < GARAGE_LIST_VISIBLE && start + k < list.length; k++) {
        const i = start + k, e = list[i];
        const slotName = e.def.slot === 'main' ? '主炮' : (e.def.slot === 'se' ? 'SE' : '副炮');
        const tag = e.equipped ? ' ●' : (e.bag > 0 ? ' 袋×' + e.bag : '');
        const label = slotName + " " + e.def.name + " 攻" + e.def.atk + " 重" + e.def.weight + tag;
        if (global.UI) {
          global.UI.button(ctx, garageRowRect(k), global.UI.truncate(ctx, label, 246, '9px sans-serif'), { selected: i === g.weaponIndex, size: 9 });
        }
      }
      if (global.UI) global.UI.text(ctx, "Enter 换装 / 卸下 · Esc 返回", 192, 193, { size: 9, align: 'center', color: '#b3a88d' });
      return;
    }

    if (g.page === 'chassis') {
      const list = garageChassisList();
      const start = listWindowStart(g.chassisIndex, list.length, GARAGE_LIST_VISIBLE);
      for (let k = 0; k < GARAGE_LIST_VISIBLE && start + k < list.length; k++) {
        const i = start + k, e = list[i];
        const status = e.active ? ' 使用中' : (e.rented ? ' 已租用' : ' 租金 ' + e.def.rent + ' G');
        const label = e.def.name + " HP" + e.def.maxHp + " 甲" + e.def.maxArmor + " 载" + e.def.capacity + status;
        if (global.UI) {
          global.UI.button(ctx, garageRowRect(k), global.UI.truncate(ctx, label, 246, '9px sans-serif'), { selected: i === g.chassisIndex, size: 9 });
        }
      }
      if (global.UI) global.UI.text(ctx, "Enter 租用 / 切换 · Esc 返回", 192, 193, { size: 9, align: 'center', color: '#b3a88d' });
      return;
    }

    if (g.page === 'mod') {
      const list = garageModList();
      const start = listWindowStart(g.modIndex, list.length, GARAGE_LIST_VISIBLE);
      for (let k = 0; k < GARAGE_LIST_VISIBLE && start + k < list.length; k++) {
        const i = start + k, e = list[i];
        const costText = e.maxed ? " 满级" : " " + e.cost + " G";
        const label = e.def.name + " Lv." + e.level + "/" + e.def.max + costText;
        if (global.UI) {
          global.UI.button(ctx, garageRowRect(k), global.UI.truncate(ctx, label, 246, '9px sans-serif'), { selected: i === g.modIndex, size: 9 });
        }
      }
      if (global.UI) global.UI.text(ctx, "Enter 升级 · Esc 返回", 192, 193, { size: 9, align: 'center', color: '#b3a88d' });
      return;
    }

    GARAGE_MENU.forEach(function (label, i) {
      menuRow(ctx, garageRowRect(i), i === g.index, label, false);
    });
    if (global.UI) {
      global.UI.text(ctx, "修理费：" + repairCost() + " G", 192, 193, { size: 9, align: 'center', color: '#b3a88d' });
    }
  }

  const SHOP_LIST_VISIBLE = 5;
  const SHOP_ROW_H = 19, SHOP_ROW_GAP = 2, SHOP_LIST_Y = 66;
  function shopRowRect(k) { return [50, SHOP_LIST_Y + k * (SHOP_ROW_H + SHOP_ROW_GAP), 284, SHOP_ROW_H]; }
  const SHOP_TAB_Y = 36, SHOP_TAB_H = 16;
  function shopModeTabRect(i) { return [50 + i * 56, SHOP_TAB_Y, 52, SHOP_TAB_H]; }
  function shopPageTabRect(i) { return [170 + i * 56, SHOP_TAB_Y, 54, SHOP_TAB_H]; }

  function renderShop(ctx) {
    const sh = World.shop, st = World.state, DATA = global.GAME_DATA;
    const list = sh.mode === 'buy' ? shopEntries() : sellEntries();
    if (global.UI) {
      global.UI.dim(ctx, 0.45);
      global.UI.panel(ctx, 36, 12, 312, 192, { title: sh.mode === 'buy' ? "商店 · 购买" : "商店 · 出售" });
      global.UI.text(ctx, "G " + st.hunter.money, 332, 26, { size: 10, align: 'right', color: '#e8b25c' });
    } else {
      panel(ctx, 72, 48, 240, 160);
      ctx.fillStyle = '#c98d4b'; ctx.font = '11px sans-serif';
      ctx.fillText(sh.mode === 'buy' ? "商店 · 购买" : "商店 · 出售", 88, 68);
      ctx.fillStyle = '#b3a88d'; ctx.font = '10px sans-serif';
      ctx.fillText("G " + st.hunter.money, 230, 68);
    }

    // 购买 / 出售模式标签 + 商品分类标签
    SHOP_MODES.forEach(function (label, i) {
      const mode = i === 0 ? 'buy' : 'sell';
      const sel = mode === sh.mode;
      const r = shopModeTabRect(i);
      if (global.UI) global.UI.button(ctx, r, label, { selected: sel, center: true, size: 9 });
    });
    if (sh.mode === 'buy') {
      SHOP_PAGES.forEach(function (label, i) {
        const sel = i === sh.page;
        const r = shopPageTabRect(i);
        if (global.UI) global.UI.button(ctx, r, label, { selected: sel, center: true, size: 8 });
      });
    }
    if (global.UI) { ctx.fillStyle = 'rgba(94,107,87,.45)'; ctx.fillRect(50, 58, 284, 1); }

    if (!list.length) {
      if (global.UI) global.UI.text(ctx, sh.mode === 'buy' ? "暂无在售商品。" : "背包中没有可出售的物品。", 192, 108, { align: 'center', color: '#b3a88d' });
      else { ctx.fillStyle = '#b3a88d'; ctx.font = '10px sans-serif'; ctx.fillText(sh.mode === 'buy' ? "暂无在售商品。" : "背包中没有可出售的物品。", 88, 120); }
    }
    const start = listWindowStart(sh.index, list.length, SHOP_LIST_VISIBLE);
    for (let k = 0; k < SHOP_LIST_VISIBLE && start + k < list.length; k++) {
      const i = start + k, e = list[i];
      const r = shopRowRect(k);
      const sel = i === sh.index;
      const priceText = (sh.mode === 'buy' ? e.def.price : e.price) + " G";
      const leftRaw = "[" + DATA.rarityName(e.kind, e.id) + "] " + e.def.name + shopStatText(e);
      if (global.UI) {
        global.UI.button(ctx, r, '', { selected: sel });
        const left = global.UI.truncate(ctx, leftRaw, 284 - 70, '9px sans-serif');
        global.UI.text(ctx, left, r[0] + 9, r[1] + 13, {
          size: 9, color: sel ? '#1b1f20' : DATA.rarityColor(e.kind, e.id), shadow: !sel
        });
        global.UI.text(ctx, priceText, r[0] + r[2] - 8, r[1] + 13, {
          size: 9, align: 'right', color: sel ? '#1b1f20' : '#e8dcc4', shadow: !sel
        });
      } else {
        ctx.fillStyle = sel ? '#c98d4b' : '#2d3435';
        ctx.fillRect(r[0], r[1], r[2], r[3]);
        ctx.fillStyle = sel ? '#1b1f20' : DATA.rarityColor(e.kind, e.id);
        ctx.font = '10px sans-serif';
        ctx.fillText(leftRaw + "  " + priceText, r[0] + 8, r[1] + 12);
      }
    }
    if (global.UI) {
      if (list.length > SHOP_LIST_VISIBLE) {
        global.UI.text(ctx, (sh.index + 1) + "/" + list.length, 332, 62, { size: 8, align: 'right', color: '#b3a88d' });
      }
      global.UI.text(ctx,
        sh.mode === 'buy' ? "Enter 购买 · ←/→ 分类 · Tab 出售 · Esc 离开" : "Enter 出售 · Tab 购买 · Esc 离开",
        192, 197, { size: 9, align: 'center', color: '#b3a88d' });
    } else {
      ctx.fillStyle = '#b3a88d';
      ctx.fillText(sh.mode === 'buy' ? "Enter 购买 · ←/→ 分类 · Tab 出售 · Esc 离开" : "Enter 出售 · Tab 购买 · Esc 离开", 88, 196);
    }
  }

  function renderDialog(ctx) {
    if (global.UI) {
      global.UI.dim(ctx, 0.16);
      global.UI.panel(ctx, 20, 140, 344, 66, {});
      const line = World.dialog.lines[World.dialog.idx];
      const lines = global.UI.wrapText(ctx, line, 316, '10px sans-serif').slice(0, 2);
      lines.forEach(function (seg, i) {
        global.UI.text(ctx, seg, 32, 162 + i * 16, { size: 10, color: '#e8dcc4' });
      });
      global.UI.text(ctx, "▼", 346, 196, { size: 10, color: '#e8b25c', align: 'right' });
      return;
    }
    panel(ctx, 24, 150, 336, 52);
    ctx.fillStyle = '#e8dcc4'; ctx.font = '10px sans-serif';
    const line = World.dialog.lines[World.dialog.idx];
    ctx.fillText(line, 36, 172);
    ctx.fillStyle = '#b3a88d';
    ctx.fillText("▼", 336, 190);
  }

  global.World = World;
  World.enter = enter;
  World.update = update;
  World.render = render;
  World.handleKey = handleKey;
  World.click = click;
  World.gotoMap = gotoMap;
  World.startBattle = startBattle;
  World.shopEntries = shopEntries;
  World.sellEntries = sellEntries;
  World.buyEntry = buyEntry;
  World.sellEntry = sellEntry;
  World.gearEquipped = gearEquipped;
  World.useItemOutside = useItemOutside;
  World.claimBounty = claimBounty;
  World.garageRoster = garageRoster;
  World.garageChassisList = garageChassisList;
  World.garageChassisAction = garageChassisAction;
  World.repairCost = repairCost;
  World.garageRepair = garageRepair;
  World.garageResupply = garageResupply;
  World.garageFormation = garageFormation;
  World.toggleFormation = toggleFormation;
  World.renameTank = renameTank;
  World.setPaint = setPaint;
  World.trackSideKill = trackSideKill;
  World.sideRec = sideRec;
  World.onTileArrive = onTileArrive;
})(window);
