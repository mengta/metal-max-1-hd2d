/* smoke-test.js — 无头浏览器冒烟用例：新游戏状态、装备加成、乘骑、战车战斗、存档往返、旧档迁移 */
(function (global) {
  'use strict';

  const results = [];
  function assert(cond, name, detail) {
    results.push({ ok: !!cond, name: name, detail: detail != null ? String(detail) : '' });
  }
  function eq(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

  function run() {
    const DATA = global.GAME_DATA, SAVE = global.SAVE, World = global.World, Battle = global.Battle;
    SAVE.clear();

    function dismissDialog() { if (World.dialog) World.handleKey('Enter'); }

    /* 用例 1：新游戏状态生成（equip / gear / tank 字段齐全） */
    (function testFreshState() {
      const s = SAVE.freshState();
      assert(s.hunter.equip && s.hunter.equip.weapon === null && s.hunter.equip.armor === null,
        "1a 猎人装备槽初始为空", JSON.stringify(s.hunter.equip));
      assert(s.dog.equip && s.dog.equip.weapon === null && s.dog.equip.armor === null,
        "1b 猎犬装备槽初始为空", JSON.stringify(s.dog.equip));
      assert(s.gear && s.gear.knife === 1 && s.gear.leather === 1 && s.gear.rifle === 1,
        "1c 初始装备库存正确", JSON.stringify(s.gear));
      assert(s.tank && s.tank.maxHp === 40 && s.tank.maxArmor === 18 && s.tank.capacity === 10,
        "1d 战车底盘初始数值正确", JSON.stringify({ hp: s.tank.maxHp, ar: s.tank.maxArmor, cap: s.tank.capacity }));
      assert(eq(s.tank.weapons, { main: 'cannon', sub: 'mg' }),
        "1e 战车默认主炮 / 副炮正确", JSON.stringify(s.tank.weapons));
      assert(s.tank.aboard === false && s.tank.broken === false,
        "1f 战车初始未乘骑且未损坏", "aboard=" + s.tank.aboard + " broken=" + s.tank.broken);
    })();

    /* 用例 2：装备武器后派生攻击上升 */
    (function testEquipBonus() {
      const s = SAVE.freshState();
      const baseAtk = DATA.memberAtk(s.hunter);
      const baseDef = DATA.memberDef(s.hunter);
      s.hunter.equip.weapon = 'rifle';
      assert(DATA.memberAtk(s.hunter) === baseAtk + DATA.gear.rifle.atk,
        "2a 装备步枪后派生攻击上升", "base=" + baseAtk + " now=" + DATA.memberAtk(s.hunter));
      s.hunter.equip.armor = 'vest';
      assert(DATA.memberDef(s.hunter) === baseDef + DATA.gear.vest.def,
        "2b 装备防弹背心后派生防御上升", "base=" + baseDef + " now=" + DATA.memberDef(s.hunter));
      // 卸下回到库存
      s.gear.rifle = (s.gear.rifle || 0) + 1;
      s.hunter.equip.weapon = null;
      assert(DATA.memberAtk(s.hunter) === baseAtk, "2c 卸下武器后攻击回落", "now=" + DATA.memberAtk(s.hunter));
    })();

    /* 用例 3：上车 / 下车切换 */
    (function testMountToggle() {
      const s = SAVE.freshState();
      World.enter(s);
      World.handleKey('KeyE');
      assert(s.tank.aboard === true, "3a 按 E 乘骑战车", "aboard=" + s.tank.aboard);
      World.handleKey('KeyE');
      assert(s.tank.aboard === false, "3b 再次按 E 下车", "aboard=" + s.tank.aboard);
      // 损坏战车不可乘骑
      s.tank.broken = true;
      World.handleKey('KeyE');
      assert(s.tank.aboard === false, "3c 损坏战车无法乘骑", "aboard=" + s.tank.aboard);
      s.tank.broken = false;
    })();

    /* 用例 4：乘战车进入战斗 —— 战车单位存在、装甲优先吸收、主炮攻击执行、战斗正常结算 */
    (function testTankBattle() {
      const s = SAVE.freshState();
      s.tank.aboard = true;
      let captured = null;
      Battle.start(s, ['rat'], function (r) { captured = r; });

      const party = Battle.aliveParty();
      assert(party.some(function (u) { return u.isTank; }),
        "4a 战车作为我方战斗单位存在", "party=" + party.map(function (u) { return u.name; }).join(','));

      // 选择“攻击”后队列应包含主炮 / 副炮攻击动作
      Battle.menuIndex = 0;
      Battle.handleKey('Enter');
      const types = Battle.queue.map(function (a) { return a.type; });
      assert(types.indexOf('tankAttack') >= 0, "4b 攻击指令含战车主炮 / 副炮动作", JSON.stringify(types));
      const mainAct = Battle.queue.find(function (a) { return a.slot === 'main'; });
      assert(mainAct && mainAct.weaponId === 'cannon', "4c 主炮槽武器为 75mm 主炮", JSON.stringify(mainAct && mainAct.weaponId));

      // 装甲优先吸收：先削装甲片，溢出才扣 HP
      const tank = Battle.tankUnit();
      const armorBefore = tank.armor, hpBefore = tank.hp;
      Battle.damageTank({ atk: 8, name: "废土野狼" }, tank);
      assert(tank.armor < armorBefore, "4d 受击后装甲被消耗", "armor " + armorBefore + "→" + tank.armor);
      assert(tank.hp === hpBefore, "4e 装甲充足时 HP 不被扣减", "hp " + hpBefore + "→" + tank.hp);

      // 跑完整战斗状态机直到结算
      for (let i = 0; i < 400 && Battle.active; i++) Battle.update(0.1);
      assert(captured !== null, "4f 战斗正常结束并回调结算", "result=" + JSON.stringify(captured));
      assert(captured && captured.outcome === 'win', "4g 战斗胜利结算返回 win", captured && captured.outcome);
      assert(typeof s.tank.hp === 'number' && typeof s.tank.armor === 'number',
        "4h 战后战车 HP / 装甲保留在状态中", "hp=" + s.tank.hp + " armor=" + s.tank.armor);
    })();

    /* 用例 5：存档 → 读档往返，equip / gear / tank 的 HP、装甲、武器、乘骑状态保持一致 */
    (function testSaveRoundTrip() {
      const s2 = SAVE.freshState();
      s2.hunter.equip.weapon = 'rifle';
      s2.hunter.equip.armor = 'vest';
      s2.tank.aboard = true;
      s2.tank.hp = 25;
      s2.tank.armor = 12;
      s2.tank.weapons = { main: 'apcannon', sub: 'mg' };
      s2.gear.rifle = 0; delete s2.gear.rifle;
      SAVE.save(s2);

      const r = SAVE.load();
      assert(r !== null, "5a 存档可被读取");
      assert(r.hunter.equip.weapon === 'rifle' && r.hunter.equip.armor === 'vest',
        "5b 往返后装备槽保留", JSON.stringify(r.hunter.equip));
      assert(r.gear && r.gear.knife === 1 && r.gear.leather === 1,
        "5c 往返后背包库存保留", JSON.stringify(r.gear));
      assert(r.tank.hp === 25 && r.tank.armor === 12 && r.tank.aboard === true,
        "5d 往返后战车 HP / 装甲 / 乘骑状态保留", JSON.stringify({ hp: r.tank.hp, ar: r.tank.armor, ab: r.tank.aboard }));
      assert(r.tank.weapons.main === 'apcannon' && r.tank.weapons.sub === 'mg',
        "5e 往返后战车武器配置保留", JSON.stringify(r.tank.weapons));
    })();

    /* 用例 6：旧格式存档（无 equip / gear / tank 字段）加载不崩溃且默认补齐 */
    (function testLegacyMigration() {
      const oldSave = {
        hunter: { name: "猎人", level: 1, hp: 30, maxHp: 30, atk: 8, def: 4, xp: 0, nextXp: 12, money: 50 },
        dog: { name: "猎犬", level: 1, hp: 16, maxHp: 16, atk: 5, def: 2, xp: 0, nextXp: 10 },
        items: { heal: 3 },
        map: 'town', x: 6, y: 6,
        flags: { bossDefeated: false }, kills: 0, playSeconds: 0
      };
      localStorage.setItem('mm1hd2d_save_v1', JSON.stringify(oldSave));
      const m = SAVE.load();
      assert(m !== null, "6a 旧存档加载不崩溃且返回非空");
      assert(m.hunter.equip && m.hunter.equip.weapon === null && m.hunter.equip.armor === null,
        "6b 旧档猎人装备槽被补齐为空槽", JSON.stringify(m.hunter.equip));
      assert(m.gear && m.gear.knife === 1, "6c 旧档装备库存被补齐为默认值", JSON.stringify(m.gear));
      assert(m.tank && m.tank.maxHp === 40 && m.tank.maxArmor === 18,
        "6d 旧档战车底盘字段被补齐", JSON.stringify({ hp: m.tank && m.tank.maxHp, ar: m.tank && m.tank.maxArmor }));
      assert(m.tank.weapons && m.tank.weapons.main === 'cannon' && m.tank.weapons.sub === 'mg',
        "6e 旧档战车武器槽被补齐", JSON.stringify(m.tank && m.tank.weapons));
      assert(m.tank.aboard === false && m.tank.broken === false,
        "6f 旧档战车初始未乘骑、未损坏", "aboard=" + m.tank.aboard + " broken=" + m.tank.broken);
      assert(m.hunter.money === 50, "6g 旧档原有金钱数值保留", "money=" + m.hunter.money);
      SAVE.clear();
    })();

    /* 用例 7：商店购买 —— 金币扣除正确，角色装备进背包，战车武器进坦克武器背包 */
    (function testShopPurchase() {
      const s = SAVE.freshState();
      World.enter(s);
      s.hunter.money = 100;

      // 分类 0：武器 / 防具，首项为猎刀 price 20
      World.shop.open = true; World.shop.page = 0; World.shop.index = 0;
      const knifeBefore = s.gear.knife || 0;
      World.handleKey('Enter');
      assert(s.hunter.money === 100 - DATA.gear.knife.price,
        "7a 购买猎刀后金币正确扣除", "money=" + s.hunter.money);
      assert((s.gear.knife || 0) === knifeBefore + 1,
        "7b 购入角色装备进入背包", "knife=" + s.gear.knife);

      // 分类 1：战车武器，第二项为车载机枪 price 40
      dismissDialog();
      s.hunter.money = 100;
      World.shop.page = 1; World.shop.index = 1;
      World.handleKey('Enter');
      assert(s.hunter.money === 100 - DATA.tankWeapons.mg.price,
        "7c 购买车载机枪后金币正确扣除", "money=" + s.hunter.money);
      assert((s.tankBag.mg || 0) === 1,
        "7d 购入战车武器进入坦克武器背包", JSON.stringify(s.tankBag));

      // 金钱不足时不扣钱、不入库
      s.hunter.money = 5;
      World.shop.page = 0; World.shop.index = 2; // 改装步枪 price 120
      const moneyBefore = s.hunter.money, gearBefore = JSON.stringify(s.gear);
      World.handleKey('Enter');
      assert(s.hunter.money === moneyBefore, "7e 金钱不足时金币不被扣减", "money=" + s.hunter.money);
      assert(JSON.stringify(s.gear) === gearBefore, "7f 金钱不足时背包不增加库存");
      World.shop.open = false;
    })();

    /* 用例 8：底盘租赁 —— 租用新底盘、在已租底盘间切换、各底盘 HP 独立保留、槽位限制 */
    (function testChassisRental() {
      const s = SAVE.freshState();
      World.enter(s);
      s.hunter.money = 200;

      World.garage.open = true; World.garage.page = 'chassis';
      World.garage.chassisIndex = 1; // guard 重装巡逻车
      World.handleKey('Enter');
      assert(s.tanks.length === 2, "8a 租用后战车数量增加", "tanks=" + s.tanks.length);
      assert(s.activeTank === 1 && s.tank.chassis === 'guard',
        "8b 当前切换到重装巡逻车", "active=" + s.activeTank + " chassis=" + s.tank.chassis);
      assert(s.tank.maxHp === 60 && s.tank.maxArmor === 30 && s.tank.capacity === 14,
        "8c 重装底盘 HP / 装甲 / 载重正确", JSON.stringify({ hp: s.tank.maxHp, ar: s.tank.maxArmor, cap: s.tank.capacity }));

      // 记录重装底盘 HP，切回侦察战车后再切回，HP 应保留
      dismissDialog();
      s.tanks[1].hp = 30;
      World.garage.chassisIndex = 0; // scout
      World.handleKey('Enter');
      assert(s.tank.chassis === 'scout' && s.tank.maxHp === 40,
        "8d 切回侦察战车", "chassis=" + s.tank.chassis);
      assert(s.tanks[1].hp === 30, "8e 非出战底盘 HP 独立保留", "guardHp=" + s.tanks[1].hp);

      // 改装车无副炮槽
      assert(DATA.chassisSlotOk('scrapper', 'main') === true, "8f 改装车主炮槽可用");
      assert(DATA.chassisSlotOk('scrapper', 'sub') === false, "8g 改装车副炮槽被禁用");
      World.garage.open = false;
    })();

    /* 用例 9：敌方集火 AI —— 残血步行角色被优先选为目标，同一目标可重复选中，战车优先级低于步行角色 */
    (function testFocusAi() {
      const s = SAVE.freshState();
      s.tank.aboard = false;
      s.hunter.hp = 5; s.hunter.maxHp = 30;   // 残血步行
      s.dog.hp = 14; s.dog.maxHp = 16;        // 状态良好
      Battle.start(s, ['rat'], function () {});

      const target = Battle.pickFocusTarget(Battle.aliveParty());
      assert(target === s.hunter, "9a 残血步行猎人被集火", "target=" + (target && target.name));
      const again = Battle.pickFocusTarget(Battle.aliveParty());
      assert(again === s.hunter, "9b 目标选择稳定，不随机切换", "target=" + (again && again.name));

      // 猎犬残血、猎人健康 → 转向猎犬
      s.hunter.hp = 30; s.dog.hp = 3;
      const target2 = Battle.pickFocusTarget(Battle.aliveParty());
      assert(target2 === s.dog, "9c 猎犬残血后集火目标转为猎犬", "target=" + (target2 && target2.name));

      // 乘骑状态下队伍只有猎犬与战车；残血猎犬优先于战车
      s.tank.aboard = true; s.tank.broken = false;
      s.dog.hp = 4;
      const target3 = Battle.pickFocusTarget(Battle.aliveParty());
      assert(target3 === s.dog, "9d 步行猎犬优先于战车载体", "target=" + (target3 && target3.name));
    })();

    /* 用例 10：存档往返 —— tanks 数组、当前底盘索引、战车武器背包完整保留 */
    (function testSaveRoundTripV2() {
      const s = SAVE.freshState();
      s.hunter.money = 200;
      World.enter(s);
      World.garage.open = true; World.garage.page = 'chassis';
      World.garage.chassisIndex = 1;
      World.handleKey('Enter'); // 租 guard
      s.tankBag.mg = 2;
      SAVE.save(s);

      const r = SAVE.load();
      assert(r !== null, "10a 新结构存档可被读取");
      assert(Array.isArray(r.tanks) && r.tanks.length === 2,
        "10b 战车底盘数组保留", "tanks=" + r.tanks.length);
      assert(r.activeTank === 1 && r.tank.chassis === 'guard',
        "10c 当前出战底盘索引与底盘保留", JSON.stringify({ active: r.activeTank, chassis: r.tank.chassis }));
      assert(r.tank === r.tanks[r.activeTank], "10d 出战战车为数组中当前索引实例");
      assert((r.tankBag.mg || 0) === 2, "10e 战车武器背包库存保留", JSON.stringify(r.tankBag));
    })();

    /* 用例 11：旧格式存档（无 tanks / tankBag / activeTank）迁移不崩溃并补齐默认值 */
    (function testLegacyMigrationV2() {
      const oldSave = {
        hunter: { name: "猎人", level: 1, hp: 30, maxHp: 30, atk: 8, def: 4, xp: 0, nextXp: 12, money: 50 },
        dog: { name: "猎犬", level: 1, hp: 16, maxHp: 16, atk: 5, def: 2, xp: 0, nextXp: 10 },
        items: { heal: 3 },
        gear: { knife: 1, leather: 1 },
        tank: { chassis: 'scout', aboard: false, broken: false, hp: 40, maxHp: 40, armor: 18, maxArmor: 18, capacity: 10, weapons: { main: 'cannon', sub: 'mg' } },
        map: 'town', x: 6, y: 6,
        flags: { bossDefeated: false }, kills: 0, playSeconds: 0
      };
      localStorage.setItem('mm1hd2d_save_v1', JSON.stringify(oldSave));
      const m = SAVE.load();
      assert(m !== null, "11a 旧档加载不崩溃且返回非空");
      assert(Array.isArray(m.tanks) && m.tanks.length === 1, "11b 旧档单战车迁移为 tanks 数组", "tanks=" + m.tanks.length);
      assert(m.activeTank === 0 && m.tank.chassis === 'scout',
        "11c 默认当前底盘为侦察战车", JSON.stringify({ active: m.activeTank, chassis: m.tank.chassis }));
      assert(m.tankBag && Object.keys(m.tankBag).length === 0, "11d 战车武器背包默认为空", JSON.stringify(m.tankBag));
      assert(m.tank.weapons.main === 'cannon' && m.tank.weapons.sub === 'mg',
        "11e 旧档战车武器配置保留", JSON.stringify(m.tank.weapons));
      SAVE.clear();
    })();

    /* 输出结果 */
    const pass = results.filter(function (r) { return r.ok; }).length;
    const fail = results.length - pass;
    const lines = [];
    lines.push("RESULT: " + (fail === 0 ? "PASS" : "FAIL") + "  (" + pass + "/" + results.length + " passed)");
    results.forEach(function (r) {
      lines.push((r.ok ? "[PASS] " : "[FAIL] ") + r.name + (r.detail ? "  — " + r.detail : ""));
    });
    const pre = document.getElementById('smoke-result');
    pre.textContent = lines.join('\n');
    global.__SMOKE__ = { pass: pass, fail: fail, results: results };
  }

  if (document.readyState === 'complete') run();
  else global.addEventListener('load', run);
})(window);
