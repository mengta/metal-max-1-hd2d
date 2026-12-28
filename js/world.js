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
    menuPage: 'main',       // main | status | equip | equipDetail | items
    menuIndex: 0,
    equipMemberIndex: 0,    // equip 页选中成员
    equipEntryIndex: 0,      // equipDetail 页选中条目
    garage: { open: false, page: 'main', index: 0, weaponIndex: 0, chassisIndex: 0 },
    shop: { open: false, page: 0, index: 0 },
    innCooldown: false
  };

  const SOLID = { '#': 1, 'R': 1, 'T': 1, 'W': 1 };

  const MAIN_MENU = ["状态", "装备", "道具", "存档", "返回"];
  const EQUIP_MEMBERS = ["猎人", "猎犬", "返回"];
  const GARAGE_MENU = ["修理战车", "更换武器", "底盘租赁", "离开车库"];
  const SHOP_PAGES = ["武器 / 防具", "战车武器"];

  function tileChar(x, y) { return global.MAPS.tileAt(World.map, x, y); }
  function isSolid(x, y) { return !!SOLID[tileChar(x, y)]; }

  function members() { return [World.state.hunter, World.state.dog]; }
  function gearDef(id) { return global.GAME_DATA.gear[id]; }

  function enter(state) {
    World.state = state;
    loadMap(state.map, state.x, state.y);
    World.dialog = null;
    World.menuOpen = false;
    World.garage.open = false;
    World.shop.open = false;
    World.active = true;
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

    // 工厂 Boss 触发
    if (tileChar(World.x, World.y) === 'B' && !st.flags.bossDefeated) {
      startBattle([ 'boss' ]);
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
    return Math.ceil(dHp * b.hp + dAr * b.armor);
  }

  function garageRepair() {
    const st = World.state, t = st.tank;
    if (t.hp >= t.maxHp && t.armor >= t.maxArmor) {
      showDialog([ "战车状态良好，无需修理。" ]);
      return;
    }
    const cost = repairCost();
    if (st.hunter.money < cost) {
      showDialog([ "金钱不足，无法支付修理费（需 " + cost + " G）。" ]);
      return;
    }
    st.hunter.money -= cost;
    t.hp = t.maxHp;
    t.armor = t.maxArmor;
    showDialog([ "修理完毕：HP 与装甲全部恢复（花费 " + cost + " G）。" ]);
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
      showDialog([ entry.def.name + " 已从" + (slot === 'main' ? '主炮' : '副炮') + "槽卸下，收入背包。" ]);
      if (global.Sound) Sound.mount();
      return;
    }
    const DATA = global.GAME_DATA;
    if (!DATA.chassisSlotOk(t.chassis, entry.def.slot)) {
      showDialog([ "当前底盘没有" + (entry.def.slot === 'main' ? '主炮' : '副炮') + "槽，无法安装。" ]);
      return;
    }
    if (entry.bag <= 0) {
      showDialog([ "背包中没有 " + entry.def.name + "，可在城镇商店购买。" ]);
      return;
    }
    const curId = t.weapons[entry.def.slot];
    const curWeight = curId ? DATA.tankWeapons[curId].weight : 0;
    const newLoad = DATA.tankLoad(t) - curWeight + entry.def.weight;
    if (newLoad > t.capacity) {
      showDialog([ "超重！当前载重 " + DATA.tankLoad(t) + "/" + t.capacity + "，换装后将达到 " + newLoad + "。" ]);
      return;
    }
    // 从背包取出；旧武器退回背包
    st.tankBag[entry.id] -= 1;
    if (st.tankBag[entry.id] <= 0) delete st.tankBag[entry.id];
    if (curId) st.tankBag[curId] = (st.tankBag[curId] || 0) + 1;
    t.weapons[entry.def.slot] = entry.id;
    showDialog([ entry.def.name + " 已安装到" + (entry.def.slot === 'main' ? '主炮' : '副炮') + "槽。" ]);
    if (global.Sound) Sound.mount();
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
    if (entry.active) { showDialog([ "当前正在使用 " + entry.def.name + "。" ]); return; }
    if (entry.rented) {
      st.activeTank = entry.index;
      st.tank = st.tanks[entry.index];
      st.tank.aboard = false; // 换底盘时下车，需要重新乘骑
      showDialog([ "切换到 " + entry.def.name + "。" ]);
      if (global.Sound) Sound.mount();
      return;
    }
    const cost = entry.def.rent;
    if (st.hunter.money < cost) {
      showDialog([ "租金不足，租用 " + entry.def.name + " 需要 " + cost + " G。" ]);
      return;
    }
    st.hunter.money -= cost;
    const nt = global.SAVE.makeTank(entry.id);
    st.tanks.push(nt);
    st.activeTank = st.tanks.length - 1;
    st.tank = nt;
    showDialog([ "租用 " + entry.def.name + "（租金 " + cost + " G）。HP " + nt.maxHp + " / 甲 " + nt.maxArmor + " / 载重 " + nt.capacity ]);
    if (global.Sound) Sound.mount();
  }

  /* ---------- 商店 ---------- */

  function shopEntries() {
    const DATA = global.GAME_DATA;
    if (World.shop.page === 0) {
      return DATA.shopStock.gear.map(function (id) { return { kind: 'gear', id: id, def: DATA.gear[id] }; });
    }
    return DATA.shopStock.tank.map(function (id) { return { kind: 'tank', id: id, def: DATA.tankWeapons[id] }; });
  }

  function openShop() {
    World.shop.open = true;
    World.shop.page = 0;
    World.shop.index = 0;
  }
  function closeShop() { World.shop.open = false; }

  function buyEntry(entry) {
    const st = World.state;
    const price = entry.def.price;
    if (st.hunter.money < price) {
      showDialog([ "金钱不足，购买 " + entry.def.name + " 需要 " + price + " G。" ]);
      return;
    }
    st.hunter.money -= price;
    if (entry.kind === 'gear') {
      st.gear[entry.id] = (st.gear[entry.id] || 0) + 1;
    } else {
      st.tankBag[entry.id] = (st.tankBag[entry.id] || 0) + 1;
    }
    showDialog([ "购入 " + entry.def.name + "（-" + price + " G）。" ]);
    if (global.Sound) Sound.heal();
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
      const ch = tileChar(World.x, World.y);
      if (ch === 'V') openGarage();
      else if (ch === 'S') openShop();
    }
    else if (key === 'Escape' || key === 'KeyM') {
      World.menuOpen = true; World.menuPage = 'main'; World.menuIndex = 0;
    }
  }

  function handleMenuKey(key) {
    // 车库子页 / 装备详情页
    if (World.menuPage === 'equipDetail') {
      const m = members()[World.equipMemberIndex];
      const entries = equipEntries(m);
      if (key === 'Escape') { World.menuPage = 'equip'; return; }
      if (key === 'ArrowUp' || key === 'KeyW') World.equipEntryIndex = (World.equipEntryIndex + entries.length - 1) % entries.length;
      else if (key === 'ArrowDown' || key === 'KeyS') World.equipEntryIndex = (World.equipEntryIndex + 1) % entries.length;
      else if (key === 'Enter' || key === ' ') { applyEquip(m, entries[World.equipEntryIndex]); }
      return;
    }
    if (World.menuPage === 'equip') {
      if (key === 'Escape') { World.menuPage = 'main'; return; }
      if (key === 'ArrowUp' || key === 'KeyW') World.menuIndex = (World.menuIndex + EQUIP_MEMBERS.length - 1) % EQUIP_MEMBERS.length;
      else if (key === 'ArrowDown' || key === 'KeyS') World.menuIndex = (World.menuIndex + 1) % EQUIP_MEMBERS.length;
      else if (key === 'Enter' || key === ' ') {
        const c = EQUIP_MEMBERS[World.menuIndex];
        if (c === '返回') { World.menuPage = 'main'; return; }
        World.equipMemberIndex = World.menuIndex === 0 ? 0 : 1;
        World.equipEntryIndex = 0;
        World.menuPage = 'equipDetail';
      }
      return;
    }

    if (World.menuPage === 'status' || World.menuPage === 'items') {
      if (key === 'Escape' || key === 'Enter' || key === ' ') World.menuPage = 'main';
      return;
    }

    if (key === 'ArrowUp' || key === 'KeyW') World.menuIndex = (World.menuIndex + MAIN_MENU.length - 1) % MAIN_MENU.length;
    else if (key === 'ArrowDown' || key === 'KeyS') World.menuIndex = (World.menuIndex + 1) % MAIN_MENU.length;
    else if (key === 'Escape') { World.menuOpen = false; return; }
    else if (key === 'Enter' || key === ' ') {
      const c = MAIN_MENU[World.menuIndex];
      if (c === '状态') World.menuPage = 'status';
      else if (c === '装备') { World.menuPage = 'equip'; World.menuIndex = 0; World.equipEntryIndex = 0; }
      else if (c === '道具') World.menuPage = 'items';
      else if (c === '存档') {
        global.SAVE.save(World.state);
        showDialog([ "进度已保存到本地。" ], function () { World.menuOpen = false; });
      } else World.menuOpen = false;
    }
  }

  function handleGarageKey(key) {
    const g = World.garage;
    if (g.page === 'weapon') {
      const list = garageWeaponList();
      if (key === 'Escape') { g.page = 'main'; return; }
      if (key === 'ArrowUp' || key === 'KeyW') g.weaponIndex = (g.weaponIndex + list.length - 1) % list.length;
      else if (key === 'ArrowDown' || key === 'KeyS') g.weaponIndex = (g.weaponIndex + 1) % list.length;
      else if (key === 'Enter' || key === ' ') garageSwapWeapon();
      return;
    }
    if (g.page === 'chassis') {
      const list = garageChassisList();
      if (key === 'Escape') { g.page = 'main'; return; }
      if (key === 'ArrowUp' || key === 'KeyW') g.chassisIndex = (g.chassisIndex + list.length - 1) % list.length;
      else if (key === 'ArrowDown' || key === 'KeyS') g.chassisIndex = (g.chassisIndex + 1) % list.length;
      else if (key === 'Enter' || key === ' ') garageChassisAction();
      return;
    }
    if (key === 'Escape') { closeGarage(); return; }
    if (key === 'ArrowUp' || key === 'KeyW') g.index = (g.index + GARAGE_MENU.length - 1) % GARAGE_MENU.length;
    else if (key === 'ArrowDown' || key === 'KeyS') g.index = (g.index + 1) % GARAGE_MENU.length;
    else if (key === 'Enter' || key === ' ') {
      const c = GARAGE_MENU[g.index];
      if (c === '修理战车') garageRepair();
      else if (c === '更换武器') { g.page = 'weapon'; g.weaponIndex = 0; }
      else if (c === '底盘租赁') { g.page = 'chassis'; g.chassisIndex = 0; }
      else closeGarage();
    }
  }

  function handleShopKey(key) {
    const sh = World.shop;
    const list = shopEntries();
    if (key === 'Escape') { closeShop(); return; }
    if (key === 'ArrowLeft' || key === 'KeyA') { sh.page = (sh.page + SHOP_PAGES.length - 1) % SHOP_PAGES.length; sh.index = 0; return; }
    if (key === 'ArrowRight' || key === 'KeyD') { sh.page = (sh.page + 1) % SHOP_PAGES.length; sh.index = 0; return; }
    if (key === 'ArrowUp' || key === 'KeyW') sh.index = (sh.index + list.length - 1) % list.length;
    else if (key === 'ArrowDown' || key === 'KeyS') sh.index = (sh.index + 1) % list.length;
    else if (key === 'Enter' || key === ' ') {
      const entry = list[sh.index];
      if (entry) buyEntry(entry);
    }
  }

  function click(x, y) {
    if (World.dialog) { advanceDialog(); return; }

    if (World.shop.open) {
      const sh = World.shop;
      const list = shopEntries();
      list.forEach(function (e, i) {
        const r = [112, 92 + i * 22, 160, 18];
        if (x >= r[0] && x <= r[0] + r[2] && y >= r[1] && y <= r[1] + r[3]) {
          sh.index = i; buyEntry(e);
        }
      });
      return;
    }

    if (World.garage.open) {
      const g = World.garage;
      if (g.page === 'weapon') {
        const list = garageWeaponList();
        list.forEach(function (e, i) {
          const r = [112, 92 + i * 24, 160, 20];
          if (x >= r[0] && x <= r[0] + r[2] && y >= r[1] && y <= r[1] + r[3]) {
            g.weaponIndex = i; garageSwapWeapon();
          }
        });
        return;
      }
      if (g.page === 'chassis') {
        const list = garageChassisList();
        list.forEach(function (e, i) {
          const r = [112, 92 + i * 24, 160, 20];
          if (x >= r[0] && x <= r[0] + r[2] && y >= r[1] && y <= r[1] + r[3]) {
            g.chassisIndex = i; garageChassisAction();
          }
        });
        return;
      }
      GARAGE_MENU.forEach(function (label, i) {
        const r = [112, 92 + i * 26, 160, 22];
        if (x >= r[0] && x <= r[0] + r[2] && y >= r[1] && y <= r[1] + r[3]) {
          g.index = i;
          if (label === '修理战车') garageRepair();
          else if (label === '更换武器') { g.page = 'weapon'; g.weaponIndex = 0; }
          else if (label === '底盘租赁') { g.page = 'chassis'; g.chassisIndex = 0; }
          else closeGarage();
        }
      });
      return;
    }

    if (!World.menuOpen) return;

    if (World.menuPage === 'equipDetail') {
      const m = members()[World.equipMemberIndex];
      const entries = equipEntries(m);
      entries.forEach(function (e, i) {
        const r = [112, 92 + i * 22, 160, 18];
        if (x >= r[0] && x <= r[0] + r[2] && y >= r[1] && y <= r[1] + r[3]) {
          World.equipEntryIndex = i; applyEquip(m, e);
        }
      });
      return;
    }
    if (World.menuPage === 'equip') {
      EQUIP_MEMBERS.forEach(function (label, i) {
        const r = [112, 92 + i * 26, 160, 22];
        if (x >= r[0] && x <= r[0] + r[2] && y >= r[1] && y <= r[1] + r[3]) {
          World.menuIndex = i;
          if (label === '返回') World.menuPage = 'main';
          else { World.equipMemberIndex = i === 0 ? 0 : 1; World.equipEntryIndex = 0; World.menuPage = 'equipDetail'; }
        }
      });
      return;
    }

    MAIN_MENU.forEach(function (label, i) {
      const r = [112, 80 + i * 26, 160, 22];
      if (x >= r[0] && x <= r[0] + r[2] && y >= r[1] && y <= r[1] + r[3]) {
        World.menuIndex = i;
        if (label === '状态') World.menuPage = 'status';
        else if (label === '装备') { World.menuPage = 'equip'; World.menuIndex = 0; World.equipEntryIndex = 0; }
        else if (label === '道具') World.menuPage = 'items';
        else if (label === '存档') {
          global.SAVE.save(World.state);
          showDialog([ "进度已保存到本地。" ], function () { World.menuOpen = false; });
        } else World.menuOpen = false;
      }
    });
  }

  /* ---------- 更新 ---------- */

  function update(dt) {
    if (!World.active) return;
    if (World.moveLock) {
      World.moveTimer -= dt;
      if (World.moveTimer <= 0) arrive();
    }
  }

  /* ---------- 渲染 ---------- */

  const TILE_STYLE = {
    town: {
      '.': '#b38a5a', 'o': '#a87f50', 'i': '#7fb7b8', '#': '#3d3423',
      'R': '#5e554a', 'T': '#6b5a3a', 'G': '#8a4b2e', 'V': '#5a7a7c', 'S': '#8a6b3a'
    },
    wild: {
      'g': '#5e6b57', 's': '#c98d4b', '.': '#6b5a3a', 'R': '#4a453c',
      'T': '#5a4630', 'D': '#3c4a52', '#': '#2b2620'
    },
    dungeon: {
      'F': '#2d3435', 'W': '#1b1f20', 'B': '#8a4b2e', 'X': '#7fb7b8', '#': '#171b1c'
    }
  };

  function hash(x, y) { return ((x * 73856093) ^ (y * 19349663)) >>> 0; }

  function render(ctx) {
    const st = World.state;
    const theme = World.map.theme;
    ctx.fillStyle = '#1b1f20';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);

    const cols = Math.ceil(VIEW_W / TILE), rows = Math.ceil(VIEW_H / TILE);
    const camX = Math.max(0, Math.min(World.x - Math.floor(cols / 2), World.map.rows[0].length - cols));
    const camY = Math.max(0, Math.min(World.y - Math.floor(rows / 2), World.map.rows.length - rows));
    World._cam = { x: camX, y: camY };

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
      }
    }

    // 玩家与猎犬：乘骑时主角位置替换为战车精灵
    const px = (World.x - camX) * TILE, py = (World.y - camY) * TILE;
    ctx.fillStyle = 'rgba(0,0,0,.35)';
    ctx.beginPath(); ctx.ellipse(px + 8, py + 14, 9, 3, 0, 0, Math.PI * 2); ctx.fill();
    if (st.tank.aboard && !st.tank.broken) {
      SPRITES.draw(ctx, SPRITES.get('tank'), px - 2, py - 2, 1, false);
    } else {
      SPRITES.draw(ctx, SPRITES.get('hunter'), px, py - 2, 1, false);
    }
    if (st.dog.hp > 0) {
      const dx = World.dir.x !== 0 ? -World.dir.x * TILE : -TILE;
      SPRITES.draw(ctx, SPRITES.get('dog'), px + dx, py + 4, 1, false);
    }

    // 地图名
    ctx.fillStyle = 'rgba(27,31,32,.8)';
    ctx.fillRect(8, 8, 120, 18);
    ctx.fillStyle = '#e8dcc4'; ctx.font = '10px sans-serif';
    ctx.fillText(World.map.name, 16, 21);

    renderHud(ctx);
    if (World.shop.open) renderShop(ctx);
    if (World.garage.open) renderGarage(ctx);
    if (World.menuOpen) renderMenu(ctx);
    if (World.dialog) renderDialog(ctx);
  }

  function renderHud(ctx) {
    const st = World.state, t = st.tank;
    ctx.fillStyle = 'rgba(27,31,32,.85)';
    ctx.fillRect(252, 8, 124, 52);
    ctx.strokeStyle = '#3d4647'; ctx.strokeRect(252, 8, 124, 52);
    ctx.fillStyle = '#e8dcc4'; ctx.font = '10px sans-serif';
    ctx.fillText(st.hunter.name + " Lv." + st.hunter.level, 260, 22);
    bar(ctx, 260, 26, 104, st.hunter.hp / st.hunter.maxHp, '#e89a4a');
    ctx.fillStyle = '#b3a88d';
    ctx.fillText("HP " + st.hunter.hp + "/" + st.hunter.maxHp, 260, 42);
    ctx.fillText("G " + st.hunter.money + (t.aboard ? " · 战车" : ""), 260, 56);
  }

  function bar(ctx, x, y, w, ratio, color) {
    ctx.fillStyle = '#1b1f20'; ctx.fillRect(x, y, w, 5);
    ctx.fillStyle = color; ctx.fillRect(x + 1, y + 1, (w - 2) * Math.max(0, Math.min(1, ratio)), 3);
  }

  function panel(ctx, x, y, w, h) {
    ctx.fillStyle = 'rgba(36,42,43,.96)';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = '#3d4647'; ctx.strokeRect(x, y, w, h);
  }

  function renderMenu(ctx) {
    panel(ctx, 96, 56, 192, 172);
    ctx.fillStyle = '#c98d4b'; ctx.font = '11px sans-serif';
    ctx.fillText("菜单", 112, 74);

    if (World.menuPage === 'main') {
      MAIN_MENU.forEach(function (label, i) {
        const r = [112, 80 + i * 26, 160, 22];
        const sel = i === World.menuIndex;
        ctx.fillStyle = sel ? '#c98d4b' : 'transparent';
        ctx.fillRect(r[0], r[1], r[2], r[3]);
        ctx.fillStyle = sel ? '#1b1f20' : '#e8dcc4';
        ctx.fillText(label, r[0] + 10, r[1] + 15);
      });
    } else if (World.menuPage === 'status') {
      const st = World.state;
      ctx.fillStyle = '#e8dcc4'; ctx.font = '10px sans-serif';
      drawMemberStatus(ctx, st.hunter, 112, 90);
      drawMemberStatus(ctx, st.dog, 112, 128);
      ctx.fillStyle = '#b3a88d'; ctx.fillText("Esc 返回", 112, 184);
    } else if (World.menuPage === 'equip') {
      ctx.fillStyle = '#e8dcc4'; ctx.font = '10px sans-serif';
      EQUIP_MEMBERS.forEach(function (label, i) {
        const r = [112, 92 + i * 26, 160, 22];
        const sel = i === World.menuIndex;
        ctx.fillStyle = sel ? '#c98d4b' : 'transparent';
        ctx.fillRect(r[0], r[1], r[2], r[3]);
        ctx.fillStyle = sel ? '#1b1f20' : '#e8dcc4';
        ctx.fillText(label, r[0] + 10, r[1] + 15);
      });
      ctx.fillStyle = '#b3a88d'; ctx.fillText("Esc 返回", 112, 184);
    } else if (World.menuPage === 'equipDetail') {
      const m = members()[World.equipMemberIndex];
      const entries = equipEntries(m);
      ctx.fillStyle = '#c98d4b'; ctx.font = '10px sans-serif';
      ctx.fillText(m.name + " 的装备", 112, 88);
      ctx.fillStyle = '#e8dcc4'; ctx.font = '10px sans-serif';
      entries.forEach(function (e, i) {
        const r = [112, 96 + i * 20, 160, 18];
        const sel = i === World.equipEntryIndex;
        ctx.fillStyle = sel ? 'rgba(201,141,75,.35)' : 'transparent';
        ctx.fillRect(r[0], r[1], r[2], r[3]);
        ctx.fillStyle = sel ? '#1b1f20' : '#e8dcc4';
        ctx.fillText(e.label, r[0] + 10, r[1] + 13);
      });
      ctx.fillStyle = '#b3a88d'; ctx.fillText("Enter 装备 / 卸下 · Esc 返回", 112, 184);
    } else if (World.menuPage === 'items') {
      const st = World.state;
      ctx.fillStyle = '#e8dcc4'; ctx.font = '10px sans-serif';
      const keys = Object.keys(st.items);
      if (!keys.length) ctx.fillText("行囊空空如也。", 112, 100);
      keys.forEach(function (k, i) {
        const def = global.GAME_DATA.items[k];
        ctx.fillText(def.name + " ×" + st.items[k] + "  —  " + def.desc, 112, 96 + i * 20);
      });
      ctx.fillStyle = '#b3a88d'; ctx.fillText("Esc 返回", 112, 184);
    }
  }

  function drawMemberStatus(ctx, m, x, y) {
    const DATA = global.GAME_DATA;
    const atk = DATA.memberAtk(m), def = DATA.memberDef(m);
    ctx.fillStyle = '#e8dcc4';
    ctx.fillText(m.name + "  Lv." + m.level, x, y);
    ctx.fillStyle = '#b3a88d';
    ctx.fillText("HP " + m.hp + "/" + m.maxHp + "  攻击 " + atk + "  防御 " + def, x, y + 16);
    ctx.fillText("EXP " + m.xp + "/" + m.nextXp, x, y + 30);
  }

  function renderGarage(ctx) {
    const g = World.garage, st = World.state, t = st.tank;
    const def = global.GAME_DATA.tankDefs[t.chassis];
    panel(ctx, 72, 48, 240, 160);
    ctx.fillStyle = '#c98d4b'; ctx.font = '11px sans-serif';
    ctx.fillText("战车车库", 88, 68);

    ctx.fillStyle = '#e8dcc4'; ctx.font = '10px sans-serif';
    ctx.fillText(def.name + " · 载重 " + global.GAME_DATA.tankLoad(t) + "/" + t.capacity, 88, 86);
    bar(ctx, 88, 92, 96, t.hp / t.maxHp, '#e89a4a');
    ctx.fillStyle = '#b3a88d';
    ctx.fillText("HP " + t.hp + "/" + t.maxHp, 190, 98);
    bar(ctx, 88, 102, 96, t.armor / t.maxArmor, '#7fb7b8');
    ctx.fillText("装甲 " + t.armor + "/" + t.maxArmor, 190, 108);

    if (g.page === 'weapon') {
      const list = garageWeaponList();
      list.forEach(function (e, i) {
        const r = [88, 118 + i * 20, 208, 18];
        const sel = i === g.weaponIndex;
        ctx.fillStyle = sel ? 'rgba(201,141,75,.35)' : 'transparent';
        ctx.fillRect(r[0], r[1], r[2], r[3]);
        ctx.fillStyle = sel ? '#1b1f20' : '#e8dcc4';
        const slotName = e.def.slot === 'main' ? '主炮' : '副炮';
        const tag = e.equipped ? ' ●' : (e.bag > 0 ? ' 袋×' + e.bag : '');
        ctx.fillText(slotName + " " + e.def.name + " 攻" + e.def.atk + " 重" + e.def.weight + tag, r[0] + 8, r[1] + 13);
      });
      ctx.fillStyle = '#b3a88d'; ctx.fillText("Enter 换装 / 卸下 · Esc 返回", 88, 196);
      return;
    }

    if (g.page === 'chassis') {
      const list = garageChassisList();
      list.forEach(function (e, i) {
        const r = [88, 118 + i * 22, 208, 18];
        const sel = i === g.chassisIndex;
        ctx.fillStyle = sel ? 'rgba(201,141,75,.35)' : 'transparent';
        ctx.fillRect(r[0], r[1], r[2], r[3]);
        ctx.fillStyle = sel ? '#1b1f20' : '#e8dcc4';
        const status = e.active ? ' 使用中' : (e.rented ? ' 已租用' : ' 租金 ' + e.def.rent + ' G');
        ctx.fillText(e.def.name + " HP" + e.def.maxHp + " 甲" + e.def.maxArmor + " 载" + e.def.capacity + status, r[0] + 8, r[1] + 13);
      });
      ctx.fillStyle = '#b3a88d'; ctx.fillText("Enter 租用 / 切换 · Esc 返回", 88, 196);
      return;
    }

    GARAGE_MENU.forEach(function (label, i) {
      const r = [88, 120 + i * 24, 208, 20];
      const sel = i === g.index;
      ctx.fillStyle = sel ? '#c98d4b' : 'transparent';
      ctx.fillRect(r[0], r[1], r[2], r[3]);
      ctx.fillStyle = sel ? '#1b1f20' : '#e8dcc4';
      ctx.fillText(label, r[0] + 10, r[1] + 14);
    });
    ctx.fillStyle = '#b3a88d';
    ctx.fillText("修理费：" + repairCost() + " G", 88, 196);
  }

  function shopStatText(entry) {
    if (entry.kind === 'gear') {
      const d = entry.def;
      return (d.atk ? " 攻" + d.atk : "") + (d.def ? " 防" + d.def : "");
    }
    return " 攻" + entry.def.atk + " 重" + entry.def.weight;
  }

  function renderShop(ctx) {
    const sh = World.shop, st = World.state;
    const list = shopEntries();
    panel(ctx, 72, 48, 240, 160);
    ctx.fillStyle = '#c98d4b'; ctx.font = '11px sans-serif';
    ctx.fillText("装备商店", 88, 68);
    ctx.fillStyle = '#b3a88d'; ctx.font = '10px sans-serif';
    ctx.fillText("G " + st.hunter.money, 230, 68);

    SHOP_PAGES.forEach(function (label, i) {
      const sel = i === sh.page;
      ctx.fillStyle = sel ? '#c98d4b' : 'transparent';
      ctx.fillRect(88 + i * 104, 78, 96, 16);
      ctx.fillStyle = sel ? '#1b1f20' : '#b3a88d';
      ctx.fillText(label, 94 + i * 104, 90);
    });

    list.forEach(function (e, i) {
      const r = [88, 104 + i * 18, 208, 16];
      const sel = i === sh.index;
      ctx.fillStyle = sel ? 'rgba(201,141,75,.35)' : 'transparent';
      ctx.fillRect(r[0], r[1], r[2], r[3]);
      ctx.fillStyle = sel ? '#1b1f20' : '#e8dcc4';
      ctx.fillText(e.def.name + shopStatText(e) + "  " + e.def.price + " G", r[0] + 8, r[1] + 12);
    });
    ctx.fillStyle = '#b3a88d';
    ctx.fillText("Enter 购买 · ←/→ 切换分类 · Esc 离开", 88, 196);
  }

  function renderDialog(ctx) {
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
})(window);
