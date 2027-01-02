// world.js — 大地图 / 城镇 / 战斗切换、碰撞、NPC、商店、车库与存档
(function (global) {
  'use strict';

  const TILE = 16;
  const SAVE_KEY = 'metal-max-hd2d-save-v1';

  const World = {
    state: null,
    map: null,
    cam: { x: 0, y: 0 },
    mode: 'world',           // world | dialog | shop | garage | inn | gameover | victory
    dialog: null,
    panel: null,
    toast: null,
    battle: null,
    pendingBattle: null,
    lastEncounter: 0,
    encounterSteps: 0,
    steps: 0,
    tick: 0,
    flash: 0,                // 地图切换淡入计时（纯视觉，不影响移动/战斗判定）
    panelIndex: 0,
    shopTab: 'buy',
    garageIndex: 0,
    messageLog: [],

    newGame() {
      const DATA = global.GAME_DATA;
      const hunter = DATA.makeHunter();
      const dog = DATA.makeDog();
      const tanks = [DATA.makeTank('buggy')];
      const state = {
        version: 1,
        map: 'town',
        px: 192, py: 132,
        facing: 'down',
        steps: 0,
        hunter, dog,
        tanks,
        activeTank: 0,
        formation: [0],
        coins: hunter.money,
        items: { potion: 3, rescue: 1, bomb: 1 },
        gear: { rustyGun: 1, leather: 1, oldHelmet: 1, engine1: 1, armor1: 1, cFire: 1 },
        equipped: {
          weapon: 'rustyGun', armor: 'leather', helmet: 'oldHelmet',
          engine: 'engine1', armorPart: 'armor1', fireControl: 'cFire'
        },
        flags: { intro: false, shopHint: false, bossDefeated: false, truckTaken: false, bountyClaimed: false, garageHint: false, barHint: false, factoryCleared: false, finalCleared: false },
        bounties: {},
        // 多地图：每张地图独立保存玩家位置；visited 记录已进入过的地图（初始城镇视为已访问）
        mapPositions: { town: { x: 192, y: 132, facing: 'down' } },
        visitedMaps: { town: true },
        // 支线 / NPC 状态（可序列化）：questStage、npcFlags、lootTaken、bossKilled
        questStage: { intro: 0, truck: 0, factory: 0, final: 0 },
        npcFlags: {},
        lootTaken: {},
        bossKilled: {},
        // 战斗 / 商店 / 车库等临时 UI 状态不写入存档
        kills: 0,
        playTime: 0,
        menuOpen: false,
        menuIndex: 0,
        selectedSaveSlot: 0,
        saveSlots: [null, null, null]
      };
      this.state = state;
      this.map = global.MAPS.get(state.map);
      this.cam.x = clamp(state.px - W() / 2, 0, this.map.w * TILE - W());
      this.cam.y = clamp(state.py - H() / 2, 0, this.map.h * TILE - H());
      this.mode = 'world';
      this.dialog = null; this.panel = null; this.toast = null; this.battle = null;
      this.encounterSteps = 0;
      this.lastEncounter = 0;
      this.flash = 0.45;
      this.log('欢迎来到废土。先找镇里的商人看看。');
      return state;
    },

    save() {
      if (!this.state) return;
      const s = this.state;
      s.mapPositions[s.map] = { x: s.px, y: s.py, facing: s.facing };
      s.visitedMaps[s.map] = true;
      // 只持久化游戏数据；战斗运行时、UI 焦点与计时器不进入存档
      const data = {
        version: 1,
        map: s.map, px: s.px, py: s.py, facing: s.facing,
        steps: s.steps, hunter: s.hunter, dog: s.dog, tanks: s.tanks,
        activeTank: s.activeTank, formation: s.formation,
        coins: s.coins, items: s.items, gear: s.gear, equipped: s.equipped,
        flags: s.flags, bounties: s.bounties,
        mapPositions: s.mapPositions, visitedMaps: s.visitedMaps,
        questStage: s.questStage, npcFlags: s.npcFlags,
        lootTaken: s.lootTaken, bossKilled: s.bossKilled,
        kills: s.kills, playTime: s.playTime
      };
      try {
        const slots = this.listSaves();
        const slot = this.state.selectedSaveSlot || 0;
        slots[slot] = { savedAt: Date.now(), map: s.map, level: s.hunter.level, gold: s.hunter.money, data };
        localStorage.setItem(SAVE_KEY, JSON.stringify(slots));
        return slot;
      } catch (e) { return -1; }
    },
    load(slot) {
      try {
        const slots = this.listSaves();
        const meta = slots[slot];
        if (!meta || !meta.data) return false;
        const d = meta.data;
        this.state = Object.assign(this.newGame(), d);
        this.state.selectedSaveSlot = slot;
        this.map = global.MAPS.get(this.state.map);
        this.cam.x = clamp(this.state.px - W() / 2, 0, this.map.w * TILE - W());
        this.cam.y = clamp(this.state.py - H() / 2, 0, this.map.h * TILE - H());
        this.mode = 'world'; this.dialog = null; this.panel = null; this.toast = null;
        this.flash = 0.45;
        this.encounterSteps = 0;
        this.log('存档已读取。');
        return true;
      } catch (e) { return false; }
    },
    listSaves() {
      try {
        const raw = localStorage.getItem(SAVE_KEY);
        if (!raw) return [null, null, null];
        const arr = JSON.parse(raw);
        return Array.isArray(arr) && arr.length === 3 ? arr : [null, null, null];
      } catch (e) { return [null, null, null]; }
    },
    deleteSave(slot) {
      const slots = this.listSaves();
      slots[slot] = null;
      localStorage.setItem(SAVE_KEY, JSON.stringify(slots));
    },
    hasSave() {
      return this.listSaves().some(Boolean);
    },

    log(text) {
      this.messageLog.push(text);
      if (this.messageLog.length > 4) this.messageLog.shift();
      this.toast = { text, t: 2.4 };
    },

    /* ================= 主更新 ================= */
    update(dt) {
      this.tick += dt;
      if (this.flash > 0) this.flash = Math.max(0, this.flash - dt);
      if (this.toast) { this.toast.t -= dt; if (this.toast.t <= 0) this.toast = null; }
      if (this.mode === 'battle') {
        this.battle.update(dt);
        return;
      }
      if (this.mode === 'world') this.updateWorld(dt);
      if (this.dialog) {
        this.dialog.t += dt;
        if (this.dialog.t > 0.35 && global.Input.pressed('Enter', ' ', 'KeyE')) {
          this.advanceDialog();
        }
      }
      if ((this.mode === 'shop' || this.mode === 'garage' || this.mode === 'inn' || this.mode === 'save') && global.Input.pressed('Escape', 'KeyB')) {
        this.closePanel();
      }
      if (this.mode === 'menu') this.updateMenu(dt);
    },

    updateWorld(dt) {
      const s = this.state;
      if (!s) return;
      s.playTime += dt;
      const v = 58 * dt;
      let dx = 0, dy = 0;
      if (global.Input.down('ArrowLeft', 'KeyA')) { dx -= 1; s.facing = 'left'; }
      if (global.Input.down('ArrowRight', 'KeyD')) { dx += 1; s.facing = 'right'; }
      if (global.Input.down('ArrowUp', 'KeyW')) { dy -= 1; s.facing = 'up'; }
      if (global.Input.down('ArrowDown', 'KeyS')) { dy += 1; s.facing = 'down'; }
      if (dx && dy) { dx *= .707; dy *= .707; }
      if (dx || dy) {
        const nx = s.px + dx * v, ny = s.py + dy * v;
        if (!this.collides(nx, s.py)) s.px = nx;
        if (!this.collides(s.px, ny)) s.py = ny;
        s.steps += Math.abs(dx) + Math.abs(dy);
        this.encounterSteps += Math.abs(dx) + Math.abs(dy);
        this.cam.x = clamp(s.px - W() / 2, 0, this.map.w * TILE - W());
        this.cam.y = clamp(s.py - H() / 2, 0, this.map.h * TILE - H());
        this.checkEncounter();
      }
      // 附近 NPC / 交互对象提示
      this.near = this.findInteraction();
      if (global.Input.pressed('Enter', ' ', 'KeyE')) this.interact();
      if (global.Input.pressed('KeyI', 'Tab')) this.openMenu();
      if (global.Input.pressed('KeyM')) this.openSaveMenu();
    },

    collides(x, y) {
      const r = 5;
      const pts = [
        [x - r, y + 2], [x + r, y + 2], [x - r, y - 6], [x + r, y - 6]
      ];
      for (const [px, py] of pts) {
        if (this.map.solidAt(Math.floor(px / TILE), Math.floor(py / TILE))) return true;
      }
      // 建筑 / 装饰物 AABB 碰撞
      const objs = this.map.structures || [];
      for (const o of objs) {
        if (o.solid === false) continue;
        const w = o.w || 48, h = o.h || 40;
        if (x + 5 > o.x - w / 2 && x - 5 < o.x + w / 2 &&
            y + 2 > o.y - h && y - 8 < o.y) return true;
      }
      for (const n of this.map.npcs || []) {
        if (Math.abs(x - n.x) < 10 && Math.abs(y - n.y) < 10) return true;
      }
      return false;
    },

    findInteraction() {
      const s = this.state;
      for (const n of (this.map.npcs || [])) {
        if (Math.abs(s.px - n.x) < 24 && Math.abs(s.py - n.y) < 22) return { type: 'npc', npc: n };
      }
      for (const o of (this.map.structures || [])) {
        if (o.type === 'entrance' || o.type === 'shop' || o.type === 'inn' || o.type === 'garage' || o.type === 'bounty') {
          if (Math.abs(s.px - o.x) < 30 && Math.abs(s.py - o.y) < 34) return { type: o.type, obj: o };
        }
      }
      return null;
    },

    interact() {
      const near = this.near || this.findInteraction();
      if (!near) return;
      if (near.type === 'npc') this.talkTo(near.npc);
      else if (near.type === 'shop') this.openShop();
      else if (near.type === 'inn') this.openInn();
      else if (near.type === 'garage') this.openGarage();
      else if (near.type === 'bounty') this.openBounty();
      else if (near.type === 'entrance') this.tryEnter(near.obj);
    },

    /* ================= 地图切换 ================= */
    tryEnter(obj) {
      const target = obj.to;
      if (!target) return;
      // 同一地图内的门洞：直接把玩家放到目标坐标，不重置地图
      if (target.map === this.state.map) {
        this.state.px = target.x;
        this.state.py = target.y;
        this.cam.x = clamp(target.x - W() / 2, 0, this.map.w * TILE - W());
        this.cam.y = clamp(target.y - H() / 2, 0, this.map.h * TILE - H());
        this.flash = 0.35;
        return;
      }
      // 跨地图：先保存旧地图位置，再切换并恢复目标地图位置
      this.state.mapPositions[this.state.map] = { x: this.state.px, y: this.state.py, facing: this.state.facing };
      this.state.map = target.map;
      this.map = global.MAPS.get(target.map);
      this.state.visitedMaps[target.map] = true;
      const saved = this.state.mapPositions[target.map];
      if (saved) {
        this.state.px = saved.x; this.state.py = saved.y; this.state.facing = saved.facing || 'down';
      } else {
        this.state.px = target.x; this.state.py = target.y;
      }
      this.cam.x = clamp(this.state.px - W() / 2, 0, this.map.w * TILE - W());
      this.cam.y = clamp(this.state.py - H() / 2, 0, this.map.h * TILE - H());
      this.flash = 0.45;
      this.encounterSteps = 0;
      this.log('进入 ' + this.map.name + '。');
    },

    /* ================= 随机遇敌 ================= */
    checkEncounter() {
      const map = this.map;
      if (!map.encounters) return;
      if (this.encounterSteps < 5) return;
      // 城镇与安全区不遇敌
      if (map.theme === 'town') return;
      const rate = map.encounterRate || .08;
      if (Math.random() < rate) {
        this.encounterSteps = 0;
        const pool = map.encounters;
        const count = 1 + (Math.random() < .35 ? 1 : 0);
        const ids = [];
        for (let i = 0; i < count; i++) ids.push(pool[Math.floor(Math.random() * pool.length)]);
        this.startBattle(ids);
      }
    },

    startBattle(ids) {
      this.mode = 'battle';
      this.battle = global.Battle;
      this.battle.start(this.state, ids, (result) => this.endBattle(result));
    },

    endBattle(result) {
      if (!result) {
        this.mode = 'world'; this.battle = null; return;
      }
      if (result.outcome === 'lose') {
        this.mode = 'gameover';
        this.panel = { title: '小队倒下', lines: ['你在废土上失去了意识……'], buttons: [{ label: '回到城镇', action: () => this.respawn() }] };
        return;
      }
      if (result.outcome === 'flee') {
        this.mode = 'world'; this.battle = null; this.encounterSteps = 0;
        return;
      }
      // 升级
      let levelText = '';
      if (result.upsH > 0) { this.state.hunter.level += result.upsH; levelText += ' 猎人升级！'; }
      if (result.upsD > 0) { this.state.dog.level += result.upsD; levelText += ' 猎犬升级！'; }
      // 掉落入包提示
      let lootText = '';
      if (result.loot) {
        const parts = [];
        Object.keys(result.loot.items).forEach(id => parts.push(global.GAME_DATA.items[id].name + '×' + result.loot.items[id]));
        Object.keys(result.loot.gear).forEach(id => parts.push(global.GAME_DATA.gear[id].name + '×' + result.loot.gear[id]));
        if (result.loot.gold > 0) parts.push(result.loot.gold + 'G');
        if (parts.length) lootText = '获得：' + parts.join('、');
      }
      this.mode = 'world';
      this.battle = null;
      this.encounterSteps = 0;
      this.log('战斗胜利' + (levelText ? '！' + levelText : '。') + (lootText ? ' ' + lootText : ''));
      // 若击败的是主线 Boss，给一个明确的剧情面板（奖励仍在城镇领取）
      if (result.boss) {
        this.showDialog('赏金首讨伐', [
          '你击败了赏金首，悬赏金已记录。',
          '回到城镇的赏金告示板或酒馆，找委托人领取报酬。'
        ]);
      }
    },

    respawn() {
      const s = this.state;
      s.hunter.hp = Math.max(1, Math.floor(s.hunter.maxHp / 2));
      s.dog.hp = Math.max(1, Math.floor(s.dog.maxHp / 2));
      s.tanks.forEach(t => { if (t.broken) { t.broken = false; t.hp = Math.floor(t.maxHp / 2); t.armor = Math.floor(t.maxArmor / 2); } });
      s.map = 'town'; this.map = global.MAPS.get('town');
      s.px = 192; s.py = 132;
      this.mode = 'world'; this.panel = null;
      this.cam.x = clamp(s.px - W() / 2, 0, this.map.w * TILE - W());
      this.cam.y = clamp(s.py - H() / 2, 0, this.map.h * TILE - H());
      this.flash = 0.45;
      this.log('你在城镇醒来，伤势已被简单处理。');
    },

    /* ================= 对话 ================= */
    talkTo(npc) {
      const lines = this.npcLines(npc);
      this.dialog = { npc, lines, index: 0, t: 0, speaker: npc.name };
      if (global.Sound) Sound.talk();
    },
    advanceDialog() {
      if (!this.dialog) return;
      const d = this.dialog;
      d.index++;
      if (d.index >= d.lines.length) {
        const npc = d.npc;
        this.dialog = null;
        this.onNpcEnd(npc);
      } else {
        d.t = 0;
        if (global.Sound) Sound.talk();
      }
    },
    onNpcEnd(npc) {
      if (!npc) return;
      const s = this.state;
      if (npc.id === 'elder') {
        if (!s.flags.intro) {
          s.flags.intro = true;
          s.questStage.intro = 1;
          this.showDialog('长老', ['欢迎来到锈水镇。外面的荒野不太平，先去东南的废弃工厂看看吧。', '记得在商店买些伤药，战车坏了就去车库修理。']);
        }
      }
      if (npc.id === 'mechanic') {
        s.flags.garageHint = true;
      }
      if (npc.id === 'bartender') {
        s.flags.barHint = true;
      }
      if (npc.id === 'truck_npc' && !s.flags.truckTaken) {
        // 废弃卡车的支线：与车库联动，归还后获得备用战车 / 修理折扣
        s.flags.truckTaken = true;
        s.questStage.truck = 1;
        s.npcFlags.truckAsked = true;
        this.showDialog('修理工阿钢', ['那台废弃卡车还能救。你要是能从工厂找回引擎零件，我可以帮你修好它。', '现在先去车库看看你的越野车吧，受损的战车需要修理。']);
      }
    },
    npcLines(npc) {
      const s = this.state;
      const table = {
        elder: s.flags.intro ? ['荒野里的赏金首越来越猖獗，小心行事。'] : ['你是新来的猎人吧？锈水镇虽然破旧，但还算安全。', '东南方的废弃工厂里有台失控的铁兽王，要是能讨伐它，镇民会感谢你。'],
        shopkeeper: ['欢迎光临！伤药、解毒剂和战车弹药都有卖。', '战车的主炮和 SE 会消耗弹药，记得及时补充。'],
        mechanic: [s.flags.garageHint ? '战车状态不错，坏了随时来找我。' : '战车要靠装甲扛伤害，装甲被打穿后 HP 会掉。', '在车库可以修理、补给弹药、更换武器和底盘。'],
        bartender: ['听说北方的矿洞里有只巨蝎，西边的荒野也有强盗出没。', '赏金告示板就在镇中心，完成讨伐后记得领取奖金。'],
        bounty: [s.flags.bountyClaimed ? '赏金已经领取过了，干得漂亮。' : '击败赏金首后，来这里领取悬赏金。'],
        truck_npc: [s.flags.truckTaken ? '引擎零件的事我记下了，等你从工厂回来再说。' : '镇外那台卡车锈得厉害，但底盘还结实。']
      };
      return table[npc.id] || ['……'];
    },

    showDialog(speaker, lines) {
      this.dialog = { speaker, lines, index: 0, t: 0, npc: null };
    },

    /* ================= 商店 ================= */
    openShop() {
      this.mode = 'shop'; this.panelIndex = 0; this.shopTab = 'buy';
      if (global.Sound) Sound.open();
    },
    shopItems() {
      const DATA = global.GAME_DATA;
      const ids = this.shopTab === 'buy'
        ? ['potion', 'antidote', 'bomb', 'ammoMain', 'ammoSe', 'armorPlate', 'repairKit']
        : Object.keys(this.state.items).filter(k => this.state.items[k] > 0 && DATA.items[k] && DATA.items[k].sell > 0);
      return ids.map(id => ({ id, ...DATA.items[id], qty: this.state.items[id] || 0 }));
    },
    shopAction() {
      const list = this.shopItems();
      const item = list[this.panelIndex];
      if (!item) return;
      const DATA = global.GAME_DATA;
      if (this.shopTab === 'buy') {
        if (this.state.hunter.money < item.price) { this.log('金币不足。'); return; }
        this.state.hunter.money -= item.price;
        this.state.items[item.id] = (this.state.items[item.id] || 0) + 1;
        this.log('购买 ' + item.name + '。');
      } else {
        const gain = DATA.sellPrice(item);
        this.state.hunter.money += gain;
        this.state.items[item.id]--;
        if (this.state.items[item.id] <= 0) delete this.state.items[item.id];
        this.log('卖出 ' + item.name + '，获得 ' + gain + 'G。');
      }
    },

    /* ================= 客栈 ================= */
    openInn() {
      this.mode = 'inn'; this.panelIndex = 0;
      if (global.Sound) Sound.open();
    },
    innAction() {
      const cost = 20;
      if (this.state.hunter.money < cost) { this.log('住店需要 20G。'); return; }
      this.state.hunter.money -= cost;
      this.state.hunter.hp = this.state.hunter.maxHp;
      this.state.dog.hp = this.state.dog.maxHp;
      this.state.tanks.forEach(t => { if (!t.broken) { t.hp = t.maxHp; t.armor = t.maxArmor; } });
      this.log('休息完毕，HP 与装甲已恢复。');
      this.closePanel();
    },

    /* ================= 车库 ================= */
    openGarage() {
      this.mode = 'garage'; this.garageIndex = 0;
      if (global.Sound) Sound.open();
    },
    garageActions() {
      const t = this.activeTank();
      return [
        { label: '修理战车（' + global.GAME_DATA.repairCost(t) + 'G）', disabled: !t.broken && t.hp >= t.maxHp && t.armor >= t.maxArmor, action: () => this.repairTank() },
        { label: '补给弹药', disabled: false, action: () => this.refillAmmo() },
        { label: '更换武器 / 底盘', disabled: false, action: () => this.openLoadout() },
        { label: '切换出战战车', disabled: this.state.tanks.length < 2, action: () => this.cycleTank() },
        { label: '调整车队编队', disabled: this.state.tanks.length < 2, action: () => this.openFormation() },
        { label: '离开车库', disabled: false, action: () => this.closePanel() }
      ];
    },
    activeTank() {
      return this.state.tanks[this.state.activeTank] || this.state.tanks[0];
    },
    repairTank() {
      const t = this.activeTank();
      const cost = global.GAME_DATA.repairCost(t);
      if (this.state.hunter.money < cost) { this.log('修理费不足。'); return; }
      this.state.hunter.money -= cost;
      t.broken = false;
      t.hp = t.maxHp; t.armor = t.maxArmor;
      this.log(t.name + ' 已修复。');
    },
    refillAmmo() {
      const t = this.activeTank();
      const cost = global.GAME_DATA.ammoCost(t);
      if (this.state.hunter.money < cost) { this.log('弹药补给费用不足。'); return; }
      this.state.hunter.money -= cost;
      global.GAME_DATA.refillAmmo(t);
      this.log('主炮与 SE 弹药已补满。');
    },
    openLoadout() {
      this.mode = 'loadout'; this.panelIndex = 0;
    },
    loadoutGroups() {
      const DATA = global.GAME_DATA;
      const t = this.activeTank();
      return [
        { key: 'main', title: '主炮', options: DATA.availableWeapons('main').map(id => ({ id, name: DATA.gear[id].name, atk: DATA.gear[id].atk, cost: DATA.gear[id].price })), current: t.weapons.main, equip: id => { t.weapons.main = id; } },
        { key: 'sub', title: '副炮', options: DATA.availableWeapons('sub').map(id => ({ id, name: DATA.gear[id].name, atk: DATA.gear[id].atk, cost: DATA.gear[id].price })), current: t.weapons.sub, equip: id => { t.weapons.sub = id; } },
        { key: 'se', title: 'SE', options: DATA.availableWeapons('se').map(id => ({ id, name: DATA.gear[id].name, atk: DATA.gear[id].atk, cost: DATA.gear[id].price })), current: t.weapons.se, equip: id => { t.weapons.se = id; } },
        { key: 'chassis', title: '底盘', options: DATA.availableChassis().map(id => ({ id, name: DATA.gear[id].name, hp: DATA.gear[id].hp, armor: DATA.gear[id].armor, cost: DATA.gear[id].price })), current: t.chassis, equip: id => this.swapChassis(id) }
      ];
    },
    swapChassis(id) {
      const t = this.activeTank();
      const def = global.GAME_DATA.gear[id];
      const oldMaxHp = t.maxHp, oldMaxArmor = t.maxArmor;
      t.chassis = id; t.maxHp = def.hp; t.maxArmor = def.armor;
      t.hp = Math.min(t.maxHp, t.hp + Math.max(0, t.maxHp - oldMaxHp));
      t.armor = Math.min(t.maxArmor, t.armor + Math.max(0, t.maxArmor - oldMaxArmor));
    },
    cycleTank() {
      if (this.state.tanks.length < 2) return;
      this.state.activeTank = (this.state.activeTank + 1) % this.state.tanks.length;
      this.log('当前战车：' + this.activeTank().name);
    },

    /* ================= 编队 / 车队 ================= */
    openFormation() {
      this.mode = 'formation'; this.panelIndex = 0;
      if (global.Sound) Sound.open();
    },
    formationActions() {
      const s = this.state;
      const arr = Array.isArray(s.formation) ? s.formation.slice() : [s.activeTank || 0];
      const rows = [];
      s.tanks.forEach((t, i) => {
        const inForm = arr.indexOf(i) >= 0;
        rows.push({
          label: (inForm ? '[出战] ' : '[后备] ') + t.name + ' HP' + t.hp + '/' + t.maxHp + (t.broken ? '（损坏）' : ''),
          disabled: t.broken,
          action: () => this.toggleFormation(i)
        });
      });
      rows.push({ label: '设为领队（战斗中使用其主炮/SE）', disabled: arr.length === 0, action: () => this.setFormationLeader() });
      rows.push({ label: '返回车库', disabled: false, action: () => { this.mode = 'garage'; this.garageIndex = 0; } });
      return rows;
    },
    toggleFormation(i) {
      const s = this.state;
      if (!Array.isArray(s.formation)) s.formation = [s.activeTank || 0];
      const idx = s.formation.indexOf(i);
      const t = s.tanks[i];
      if (idx >= 0) {
        if (s.formation.length <= 1) { this.log('至少需要保留一辆出战战车。'); return; }
        s.formation.splice(idx, 1);
        this.log(t.name + ' 已移入后备。');
      } else {
        if (s.formation.length >= 3) { this.log('编队最多 3 辆战车。'); return; }
        if (t.broken) { this.log('损坏战车不能加入编队。'); return; }
        s.formation.push(i);
        this.log(t.name + ' 已加入编队。');
      }
      // 领队始终指向编队第一辆；activeTank 作为兼容旧存档的当前战车
      s.activeTank = s.formation[0] || 0;
    },
    setFormationLeader() {
      const s = this.state;
      if (!Array.isArray(s.formation) || !s.formation.length) return;
      // 领队由编队顺序表达：把当前高亮战车移到首位（本面板无独立高亮，默认第一辆）
      s.activeTank = s.formation[0];
      this.log('领队：' + this.activeTank().name);
    },

    /* ================= 赏金 ================= */
    openBounty() {
      this.mode = 'bounty'; this.panelIndex = 0;
      if (global.Sound) Sound.open();
    },
    bountyList() {
      const DATA = global.GAME_DATA;
      return Object.keys(DATA.bounties).map(id => {
        const b = DATA.bounties[id];
        const done = !!this.state.bounties[id];
        const claimed = this.state.flags.bountyClaimed && id === 'iron_king';
        return { id, name: b.name, reward: b.reward, done, claimed };
      });
    },
    claimBounty() {
      const list = this.bountyList();
      const row = list[this.panelIndex];
      if (!row) return;
      if (!row.done) { this.log('尚未讨伐该赏金首。'); return; }
      if (row.claimed) { this.log('赏金已经领取。'); return; }
      this.state.hunter.money += row.reward;
      this.state.flags.bountyClaimed = true;
      this.log('领取赏金 ' + row.reward + 'G！');
      this.closePanel();
    },

    /* ================= 菜单 / 存档 ================= */
    openMenu() {
      this.mode = 'menu'; this.menuIndex = 0;
      if (global.Sound) Sound.open();
    },
    updateMenu(dt) {
      if (global.Input.pressed('ArrowUp', 'KeyW')) { this.menuIndex = (this.menuIndex + 4) % 5; Sound.cursor(); }
      if (global.Input.pressed('ArrowDown', 'KeyS')) { this.menuIndex = (this.menuIndex + 1) % 5; Sound.cursor(); }
      if (global.Input.pressed('Enter', ' ')) {
        if (this.menuIndex === 0) this.openSaveMenu();
        if (this.menuIndex === 1) this.openEquipment();
        if (this.menuIndex === 2) this.openItems();
        if (this.menuIndex === 3) this.closePanel();
        if (this.menuIndex === 4) this.titleScreen();
      }
    },
    openEquipment() { this.mode = 'equipment'; this.panelIndex = 0; },
    openItems() { this.mode = 'items'; this.panelIndex = 0; },
    openSaveMenu() {
      this.mode = 'save'; this.panelIndex = this.state.selectedSaveSlot || 0;
      this.saveSlots = this.listSaves();
    },
    saveSlotAction() {
      const idx = this.panelIndex;
      this.state.selectedSaveSlot = idx;
      const slot = this.save();
      this.saveSlots = this.listSaves();
      this.log('已保存到槽位 ' + (slot + 1) + '。');
      this.closePanel();
    },
    deleteSlotAction() {
      this.deleteSave(this.panelIndex);
      this.saveSlots = this.listSaves();
    },
    titleScreen() {
      this.mode = 'title';
      if (global.Sound) Sound.title();
    },
    closePanel() {
      this.mode = 'world'; this.panel = null; this.dialog = null;
      if (global.Sound) Sound.cancel();
    },

    /* ================= 输入路由 ================= */
    handleKey(key) {
      if (this.mode === 'world') {
        // updateWorld 已处理移动与交互；这里保留快捷键
        if (key === 'KeyI' || key === 'Tab') this.openMenu();
        if (key === 'KeyM') this.openSaveMenu();
      } else if (this.mode === 'shop') {
        if (key === 'ArrowUp' || key === 'KeyW') { this.panelIndex = (this.panelIndex + this.shopItems().length - 1) % this.shopItems().length; Sound.cursor(); }
        if (key === 'ArrowDown' || key === 'KeyS') { this.panelIndex = (this.panelIndex + 1) % this.shopItems().length; Sound.cursor(); }
        if (key === 'Enter' || key === ' ') this.shopAction();
        if (key === 'KeyQ') { this.shopTab = this.shopTab === 'buy' ? 'sell' : 'buy'; this.panelIndex = 0; Sound.cursor(); }
      } else if (this.mode === 'garage') {
        const acts = this.garageActions();
        if (key === 'ArrowUp' || key === 'KeyW') { this.garageIndex = (this.garageIndex + acts.length - 1) % acts.length; Sound.cursor(); }
        if (key === 'ArrowDown' || key === 'KeyS') { this.garageIndex = (this.garageIndex + 1) % acts.length; Sound.cursor(); }
        if (key === 'Enter' || key === ' ') acts[this.garageIndex].action();
      } else if (this.mode === 'formation') {
        const acts = this.formationActions();
        if (key === 'ArrowUp' || key === 'KeyW') { this.panelIndex = (this.panelIndex + acts.length - 1) % acts.length; Sound.cursor(); }
        if (key === 'ArrowDown' || key === 'KeyS') { this.panelIndex = (this.panelIndex + 1) % acts.length; Sound.cursor(); }
        if (key === 'Enter' || key === ' ') acts[this.panelIndex].action();
      } else if (this.mode === 'loadout') {
        if (key === 'ArrowLeft' || key === 'KeyA') this.panelIndex = (this.panelIndex + this.loadoutGroups().length - 1) % this.loadoutGroups().length;
        if (key === 'ArrowRight' || key === 'KeyD') this.panelIndex = (this.panelIndex + 1) % this.loadoutGroups().length;
        if (key === 'Enter' || key === ' ') {
          const g = this.loadoutGroups()[this.panelIndex];
          const idx = g.options.findIndex(o => o.id === g.current);
          const next = g.options[(idx + 1) % g.options.length];
          if (next) { g.equip(next.id); Sound.confirm(); this.log('已更换为 ' + next.name); }
        }
      } else if (this.mode === 'bounty') {
        const list = this.bountyList();
        if (key === 'ArrowUp' || key === 'KeyW') { this.panelIndex = (this.panelIndex + list.length - 1) % list.length; Sound.cursor(); }
        if (key === 'ArrowDown' || key === 'KeyS') { this.panelIndex = (this.panelIndex + 1) % list.length; Sound.cursor(); }
        if (key === 'Enter' || key === ' ') this.claimBounty();
      } else if (this.mode === 'inn') {
        if (key === 'Enter' || key === ' ') this.innAction();
      } else if (this.mode === 'save') {
        if (key === 'ArrowUp' || key === 'KeyW') { this.panelIndex = (this.panelIndex + 2) % 3; Sound.cursor(); }
        if (key === 'ArrowDown' || key === 'KeyS') { this.panelIndex = (this.panelIndex + 1) % 3; Sound.cursor(); }
        if (key === 'Enter' || key === ' ') this.saveSlotAction();
        if (key === 'KeyD' || key === 'Delete') this.deleteSlotAction();
      } else if (this.mode === 'menu') {
        // updateMenu 处理确认；Esc 关闭
        if (key === 'Escape') this.closePanel();
      } else if (this.mode === 'gameover') {
        if (key === 'Enter' || key === ' ') this.respawn();
      }
    },

    click(x, y) {
      const buttons = this.currentButtons();
      const pad = (global.Input && global.Input.TAP_PAD) || 0;
      for (const b of buttons) {
        if (x >= b.x - pad && x <= b.x + b.w + pad && y >= b.y - pad && y <= b.y + b.h + pad) { b.action(); return; }
      }
    },
    currentButtons() {
      const out = [];
      const add = (label, x, y, w, h, action) => out.push({ label, x, y, w, h, action });
      if (this.mode === 'shop') {
        this.shopItems().forEach((it, i) => {
          const y = 76 + i * 20;
          add(it.name + ' ' + it.price + 'G', 20, y, 200, 18, () => { this.panelIndex = i; this.shopAction(); });
        });
        add(this.shopTab === 'buy' ? '切到卖出' : '切到买入', 230, 166, 130, 22, () => { this.shopTab = this.shopTab === 'buy' ? 'sell' : 'buy'; this.panelIndex = 0; });
        add('离开', 230, 194, 130, 18, () => this.closePanel());
      } else if (this.mode === 'garage') {
        this.garageActions().forEach((a, i) => add(a.label, 30, 74 + i * 20, 320, 18, a.action));
      } else if (this.mode === 'formation') {
        this.formationActions().forEach((a, i) => add(a.label, 24, 70 + i * 20, 336, 18, a.action));
      } else if (this.mode === 'bounty') {
        this.bountyList().forEach((b, i) => add(b.name + ' ' + b.reward + 'G', 24, 78 + i * 26, 260, 22, () => { this.panelIndex = i; this.claimBounty(); }));
        add('关闭', 290, 184, 80, 20, () => this.closePanel());
      } else if (this.mode === 'inn') {
        add('住宿 20G', 120, 130, 140, 26, () => this.innAction());
        add('离开', 120, 166, 140, 22, () => this.closePanel());
      } else if (this.mode === 'save') {
        for (let i = 0; i < 3; i++) add('槽位 ' + (i + 1), 60, 76 + i * 28, 260, 22, () => { this.panelIndex = i; this.saveSlotAction(); });
        add('删除当前槽位', 120, 170, 140, 20, () => this.deleteSlotAction());
      } else if (this.mode === 'menu') {
        ['存档', '装备', '道具', '关闭', '回标题'].forEach((label, i) => add(label, 130, 70 + i * 24, 124, 20, () => { this.menuIndex = i; this.updateMenu(0); }));
      } else if (this.mode === 'gameover') {
        add('回到城镇', 120, 150, 140, 26, () => this.respawn());
      } else if (this.mode === 'world') {
        if (this.near) add(this.nearLabel(), 286, 176, 92, 24, () => this.interact());
      }
      return out;
    },
    nearLabel() {
      if (!this.near) return '';
      if (this.near.type === 'npc') return '交谈';
      if (this.near.type === 'shop') return '商店';
      if (this.near.type === 'inn') return '住宿';
      if (this.near.type === 'garage') return '车库';
      if (this.near.type === 'bounty') return '赏金';
      if (this.near.type === 'entrance') return '进入';
      return '交互';
    },

    /* ================= 渲染 ================= */
    render(ctx) {
      if (!this.state) return;
      if (this.mode === 'battle') {
        this.battle.render(ctx);
        return;
      }
      global.Environment.draw(ctx, this.map, this.cam, this.state);
      this.drawMapEntities(ctx);
      this.drawPlayer(ctx);
      if (this.mode === 'world' || this.mode === 'dialog') this.drawHUD(ctx);
      if (this.dialog) this.drawDialog(ctx);
      if (this.mode === 'shop') this.drawShop(ctx);
      if (this.mode === 'garage') this.drawGarage(ctx);
      if (this.mode === 'formation') this.drawFormation(ctx);
      if (this.mode === 'loadout') this.drawLoadout(ctx);
      if (this.mode === 'bounty') this.drawBounty(ctx);
      if (this.mode === 'inn') this.drawInn(ctx);
      if (this.mode === 'save') this.drawSave(ctx);
      if (this.mode === 'menu') this.drawMenu(ctx);
      if (this.mode === 'gameover') this.drawGameOver(ctx);
      if (this.toast && this.mode === 'world') this.drawToast(ctx);
      if (this.flash > 0) {
        ctx.fillStyle = 'rgba(8,6,4,' + Math.min(.55, this.flash * 1.4) + ')';
        ctx.fillRect(0, 0, W(), H());
      }
    },

    drawMapEntities(ctx) {
      const s = this.state;
      // 掉落物 / 可拾取物
      (this.map.pickups || []).forEach(p => {
        if (p.taken) return;
        const x = p.x - this.cam.x, y = p.y - this.cam.y;
        if (x < -20 || x > W() + 20) return;
        const bob = Math.sin(this.tick * 3 + p.x) * 2;
        global.Environment.shadow(ctx, x, y + 2, 7, 2, .25);
        ctx.fillStyle = '#e8b84a'; ctx.fillRect(x - 5, y - 8 + bob, 10, 8);
        ctx.fillStyle = '#7a4a2a'; ctx.fillRect(x - 5, y - 5 + bob, 10, 2);
        ctx.fillStyle = '#fff1c9'; ctx.fillRect(x - 2, y - 7 + bob, 2, 2);
      });
      // NPC
      for (const n of (this.map.npcs || [])) {
        const x = n.x - this.cam.x, y = n.y - this.cam.y;
        if (x < -30 || x > W() + 30) continue;
        global.Environment.drawActor(ctx, n.sprite || 'npc_elder', x - 8, y - 18, 1, false, { shadow: true });
        ctx.fillStyle = '#e8dcc4'; ctx.font = '8px sans-serif'; ctx.textAlign = 'center';
        ctx.fillText(n.name, x, y - 22); ctx.textAlign = 'left';
        if (this.near && this.near.npc === n) {
          ctx.fillStyle = '#ffd257'; ctx.fillText('E', x + 8, y - 28);
        }
      }
      // 敌人（地图上的静态 / 巡逻实体）
      for (const e of (this.map.enemies || [])) {
        const x = e.x - this.cam.x, y = e.y - this.cam.y;
        if (x < -30 || x > W() + 30) continue;
        const bob = Math.sin(this.tick * 2 + e.x) * 1;
        global.Environment.drawActor(ctx, e.sprite, x - 10, y - 16 + bob, 1.2, false, { shadow: true });
      }
    },

    drawPlayer(ctx) {
      const s = this.state;
      const x = s.px - this.cam.x, y = s.py - this.cam.y;
      const flip = s.facing === 'left';
      const t = this.activeTank();
      const aboard = t && t.aboard && !t.broken;
      if (aboard) {
        global.Environment.drawTank(ctx, t.chassis, x - 16, y - 18, 1.4, flip, { broken: t.broken, flash: t.flash });
      } else {
        global.Environment.drawActor(ctx, 'hunter', x - 8, y - 18, 1.15, flip, { flash: s.hunter.flash });
        global.Environment.drawActor(ctx, 'dog', x - 20, y - 8, .8, false, { shadow: true });
      }
    },

    drawHUD(ctx) {
      const s = this.state;
      if (!s) return;
      ctx.fillStyle = 'rgba(20,16,12,.82)';
      ctx.fillRect(8, 8, 176, 50);
      ctx.strokeStyle = '#6b5636'; ctx.strokeRect(8.5, 8.5, 175, 49);
      ctx.fillStyle = '#e8dcc4'; ctx.font = '9px sans-serif';
      ctx.fillText('猎人 Lv.' + s.hunter.level, 14, 20);
      this.bar(ctx, 70, 13, 92, s.hunter.hp / s.hunter.maxHp, '#e89a4a');
      ctx.fillText('HP ' + s.hunter.hp + '/' + s.hunter.maxHp, 70, 24);
      ctx.fillStyle = '#b3a88d';
      ctx.fillText('猎犬 Lv.' + s.dog.level + '  HP ' + s.dog.hp + '/' + s.dog.maxHp, 14, 36);
      const t = this.activeTank();
      ctx.fillStyle = '#7fb7b8';
      ctx.fillText(t.name + ' HP' + t.hp + '/' + t.maxHp + ' 甲' + t.armor + '/' + t.maxArmor, 14, 49);
      // 金币 / 道具 / 操作
      ctx.fillStyle = 'rgba(20,16,12,.82)'; ctx.fillRect(190, 8, 186, 34); ctx.strokeStyle = '#6b5636'; ctx.strokeRect(190.5, 8.5, 185, 33);
      ctx.fillStyle = '#ffd257'; ctx.fillText(s.hunter.money + ' G', 197, 21);
      ctx.fillStyle = '#e8dcc4'; ctx.fillText('伤药' + (s.items.potion || 0) + '  弹' + (t.ammo.main || 0) + '/' + (t.ammo.se || 0), 197, 34);
      ctx.fillStyle = '#8f8676'; ctx.font = '8px sans-serif';
      ctx.fillText('WASD移动 E交互 I菜单 M存档', 8, H() - 8);
      // 小地图
      this.drawMinimap(ctx);
    },

    drawMinimap(ctx) {
      const map = this.map;
      const mw = 72, mh = 54, x = W() - mw - 8, y = H() - mh - 8;
      ctx.fillStyle = 'rgba(15,12,9,.78)'; ctx.fillRect(x, y, mw, mh);
      ctx.strokeStyle = '#6b5636'; ctx.strokeRect(x + .5, y + .5, mw - 1, mh - 1);
      const scale = Math.min((mw - 8) / (map.w * TILE), (mh - 8) / (map.h * TILE));
      const ox = x + 4, oy = y + 4;
      ctx.fillStyle = '#476b36';
      ctx.fillRect(ox, oy, map.w * TILE * scale, map.h * TILE * scale);
      // 建筑/入口
      ctx.fillStyle = '#9c7444';
      for (const o of (map.structures || [])) ctx.fillRect(ox + o.x * scale - 1, oy + o.y * scale - 1, 2, 2);
      ctx.fillStyle = '#e85a4a';
      for (const n of (map.npcs || [])) ctx.fillRect(ox + n.x * scale - 1, oy + n.y * scale - 1, 2, 2);
      ctx.fillStyle = '#ffd257';
      ctx.fillRect(ox + this.state.px * scale - 1, oy + this.state.py * scale - 1, 3, 3);
      ctx.fillStyle = '#e8dcc4'; ctx.font = '7px sans-serif'; ctx.fillText(map.name, x + 4, y + 8);
    },

    bar(ctx, x, y, w, ratio, color) {
      ctx.fillStyle = '#1b1f20'; ctx.fillRect(x, y, w, 5);
      ctx.fillStyle = color; ctx.fillRect(x + 1, y + 1, (w - 2) * clamp(ratio, 0, 1), 3);
    },

    drawDialog(ctx) {
      const d = this.dialog;
      const box = { x: 20, y: H() - 78, w: W() - 40, h: 58 };
      ctx.fillStyle = 'rgba(24,18,13,.94)'; ctx.fillRect(box.x, box.y, box.w, box.h);
      ctx.strokeStyle = '#9c7444'; ctx.lineWidth = 2; ctx.strokeRect(box.x + 1, box.y + 1, box.w - 2, box.h - 2);
      ctx.fillStyle = '#ffd257'; ctx.font = 'bold 10px sans-serif';
      ctx.fillText(d.speaker, box.x + 10, box.y + 16);
      ctx.fillStyle = '#e8dcc4'; ctx.font = '10px sans-serif';
      this.wrapText(ctx, d.lines[d.index], box.x + 10, box.y + 31, box.w - 20, 13);
      ctx.fillStyle = '#8f8676'; ctx.font = '8px sans-serif'; ctx.fillText('E / 回车 继续', box.x + box.w - 78, box.y + box.h - 8);
    },

    wrapText(ctx, text, x, y, maxW, lh) {
      let line = ''; let yy = y;
      for (const ch of text) {
        const test = line + ch;
        if (ctx.measureText(test).width > maxW && line) {
          ctx.fillText(line, x, yy); line = ch; yy += lh;
        } else line = test;
      }
      ctx.fillText(line, x, yy);
    },

    drawToast(ctx) {
      const t = this.toast;
      const alpha = Math.min(1, t.t);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = 'rgba(20,16,12,.9)'; ctx.fillRect(60, 64, W() - 120, 22);
      ctx.strokeStyle = '#9c7444'; ctx.strokeRect(60.5, 64.5, W() - 121, 21);
      ctx.fillStyle = '#e8dcc4'; ctx.font = '9px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(t.text, W() / 2, 78); ctx.textAlign = 'left';
      ctx.globalAlpha = 1;
    },

    panelFrame(ctx, title) {
      ctx.fillStyle = 'rgba(22,18,14,.96)'; ctx.fillRect(20, 34, W() - 40, H() - 62);
      ctx.strokeStyle = '#9c7444'; ctx.lineWidth = 2; ctx.strokeRect(21, 35, W() - 42, H() - 64);
      ctx.fillStyle = '#ffd257'; ctx.font = 'bold 12px sans-serif'; ctx.fillText(title, 32, 52);
      ctx.fillStyle = '#8f8676'; ctx.font = '8px sans-serif'; ctx.fillText('Esc / B 关闭', W() - 88, 52);
    },

    drawShop(ctx) {
      this.panelFrame(ctx, this.shopTab === 'buy' ? '商店 · 购买' : '商店 · 卖出');
      const list = this.shopItems();
      list.forEach((it, i) => {
        const y = 70 + i * 18;
        const sel = i === this.panelIndex;
        if (sel) { ctx.fillStyle = 'rgba(201,141,75,.22)'; ctx.fillRect(30, y - 10, W() - 60, 16); }
        ctx.fillStyle = sel ? '#ffd257' : '#e8dcc4'; ctx.font = '10px sans-serif';
        ctx.fillText(it.name + (it.qty ? ' ×' + it.qty : ''), 38, y);
        ctx.fillStyle = '#ffd257'; ctx.textAlign = 'right';
        ctx.fillText((this.shopTab === 'buy' ? it.price : global.GAME_DATA.sellPrice(it)) + 'G', W() - 40, y);
        ctx.textAlign = 'left';
      });
      ctx.fillStyle = '#b3a88d'; ctx.font = '8px sans-serif';
      ctx.fillText('Q 切换买卖  回车确认  金币 ' + this.state.hunter.money + 'G', 32, H() - 38);
    },

    drawGarage(ctx) {
      this.panelFrame(ctx, '车库');
      const t = this.activeTank();
      ctx.fillStyle = '#7fb7b8'; ctx.font = '10px sans-serif';
      ctx.fillText(t.name + '  HP' + t.hp + '/' + t.maxHp + '  装甲' + t.armor + '/' + t.maxArmor + (t.broken ? '  [损坏]' : ''), 32, 68);
      this.garageActions().forEach((a, i) => {
        const y = 90 + i * 20, sel = i === this.garageIndex;
        ctx.fillStyle = sel ? '#ffd257' : '#e8dcc4';
        ctx.fillText((sel ? '▶ ' : '  ') + a.label, 38, y);
      });
      ctx.fillStyle = '#8f8676'; ctx.font = '8px sans-serif';
      ctx.fillText('回车确认  Esc离开', 32, H() - 36);
    },

    drawFormation(ctx) {
      this.panelFrame(ctx, '车队编队');
      const s = this.state;
      ctx.fillStyle = '#7fb7b8'; ctx.font = '9px sans-serif';
      ctx.fillText('编队（最多3辆，损坏车不能出战）：' + (s.formation || []).map(i => s.tanks[i] && s.tanks[i].name).join('、'), 32, 68);
      this.formationActions().forEach((a, i) => {
        const y = 92 + i * 22, sel = i === this.panelIndex;
        ctx.fillStyle = a.disabled ? '#7d7563' : (sel ? '#ffd257' : '#e8dcc4');
        ctx.fillText((sel ? '▶ ' : '  ') + a.label, 38, y);
      });
      ctx.fillStyle = '#8f8676'; ctx.font = '8px sans-serif';
      ctx.fillText('回车切换出战/后备  Esc返回', 32, H() - 34);
    },

    drawLoadout(ctx) {
      this.panelFrame(ctx, '战车改装');
      const groups = this.loadoutGroups();
      groups.forEach((g, gi) => {
        const y = 76 + gi * 26;
        const sel = gi === this.panelIndex;
        ctx.fillStyle = sel ? '#ffd257' : '#e8dcc4'; ctx.font = '10px sans-serif';
        ctx.fillText((sel ? '▶ ' : '  ') + g.title + '：' + (g.options.find(o => o.id === g.current)?.name || '无'), 38, y);
        const cur = g.options.find(o => o.id === g.current);
        ctx.fillStyle = '#8f8676'; ctx.font = '8px sans-serif';
        ctx.fillText(cur ? ('性能 ' + (cur.atk || cur.hp) + (cur.armor ? ' / 甲' + cur.armor : '') + '  价格' + cur.cost + 'G') : '', 150, y);
      });
      ctx.fillStyle = '#b3a88d'; ctx.font = '8px sans-serif';
      ctx.fillText('←/→ 选择装备位  回车更换  Esc返回', 32, H() - 36);
    },

    drawBounty(ctx) {
      this.panelFrame(ctx, '赏金告示板');
      this.bountyList().forEach((b, i) => {
        const y = 82 + i * 28, sel = i === this.panelIndex;
        ctx.fillStyle = sel ? '#ffd257' : '#e8dcc4'; ctx.font = '10px sans-serif';
        ctx.fillText((sel ? '▶ ' : '  ') + b.name + '  悬赏 ' + b.reward + 'G  ' + (b.claimed ? '已领取' : b.done ? '可领取' : '未讨伐'), 38, y);
      });
      ctx.fillStyle = '#8f8676'; ctx.font = '8px sans-serif';
      ctx.fillText('回车领取  Esc关闭', 32, H() - 36);
    },

    drawInn(ctx) {
      this.panelFrame(ctx, '旅馆');
      ctx.fillStyle = '#e8dcc4'; ctx.font = '10px sans-serif';
      ctx.fillText('休息一晚，恢复全队 HP 与战车装甲。费用 20G。', 38, 96);
      ctx.fillStyle = '#ffd257'; ctx.fillText('当前金币：' + this.state.hunter.money + 'G', 38, 120);
      ctx.fillStyle = '#8f8676'; ctx.font = '8px sans-serif';
      ctx.fillText('回车住宿  Esc离开', 32, H() - 36);
    },

    drawSave(ctx) {
      this.panelFrame(ctx, '存档');
      for (let i = 0; i < 3; i++) {
        const meta = this.saveSlots[i];
        const y = 82 + i * 28;
        const sel = i === this.panelIndex;
        ctx.fillStyle = sel ? '#ffd257' : '#e8dcc4'; ctx.font = '10px sans-serif';
        let text = '槽位 ' + (i + 1) + '：';
        if (meta) text += this.mapName(meta.map) + ' Lv.' + meta.level + ' ' + meta.gold + 'G';
        else text += '空';
        ctx.fillText((sel ? '▶ ' : '  ') + text, 38, y);
      }
      ctx.fillStyle = '#8f8676'; ctx.font = '8px sans-serif';
      ctx.fillText('回车保存到当前槽位  D删除  Esc关闭', 32, H() - 36);
    },
    mapName(id) { return (global.MAPS.get(id) || { name: id }).name; },

    drawMenu(ctx) {
      this.panelFrame(ctx, '菜单');
      ['存档', '装备 / 战车', '道具', '关闭', '回标题'].forEach((label, i) => {
        const y = 86 + i * 24, sel = i === this.menuIndex;
        ctx.fillStyle = sel ? '#ffd257' : '#e8dcc4'; ctx.font = '11px sans-serif';
        ctx.fillText((sel ? '▶ ' : '  ') + label, 60, y);
      });
    },

    drawGameOver(ctx) {
      ctx.fillStyle = 'rgba(10,8,6,.82)'; ctx.fillRect(0, 0, W(), H());
      ctx.fillStyle = '#e8dcc4'; ctx.font = 'bold 16px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('小队倒下了', W() / 2, 92);
      ctx.font = '10px sans-serif'; ctx.fillText('回车 / 点击回到城镇', W() / 2, 120);
      ctx.textAlign = 'left';
    }
  };

  function W() { return global.CANVAS_WIDTH || 384; }
  function H() { return global.CANVAS_HEIGHT || 216; }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  global.World = World;
  global.W = W; global.H = H;
})(window);
