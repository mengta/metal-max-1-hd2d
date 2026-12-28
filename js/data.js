/* data.js — 角色初始数值、敌人、道具、遇敌表与文案（全部原创，不引用原作素材） */
(function (global) {
  'use strict';

  const DATA = {
    intro: [
      "“大破坏”过去多年，文明沦为废土。",
      "变异野兽与失控的旧时代机械在荒野游荡，",
      "聚落之间靠赏金猎人维持一线秩序。",
      "你是一名初出茅庐的猎人，带着随行猎犬，",
      "从边境小镇出发，去查清工厂深处的异常信号……"
    ],

    party: {
      hunter: {
        name: "猎人",
        level: 1, hp: 30, maxHp: 30,
        atk: 8, def: 4, xp: 0, nextXp: 12,
        money: 50
      },
      dog: {
        name: "猎犬",
        level: 1, hp: 16, maxHp: 16,
        atk: 5, def: 2, xp: 0, nextXp: 10
      }
    },

    items: {
      heal: { name: "急救包", desc: "恢复单体 40 HP", heal: 40, icon: "heal" }
    },
    startItems: { heal: 3 },

    /* ---------- 装备系统 ----------
       kind: weapon 武器（加攻击） / armor 防具（加防御）
       库存存于 state.gear = { gearId: count }；成员装备槽存于 state.hunter.equip / dog.equip */
    gear: {
      knife:   { kind: "weapon", name: "猎刀",     atk: 3,  def: 0,  price: 20,  desc: "轻便的近战猎刀",         icon: "knife" },
      pipe:    { kind: "weapon", name: "铁管",     atk: 5,  def: 0,  price: 45,  desc: "一头敲扁的旧铁管",         icon: "pipe" },
      rifle:   { kind: "weapon", name: "改装步枪", atk: 8,  def: 0,  price: 120, desc: "废土拼装的连发步枪",       icon: "rifle" },
      leather: { kind: "armor",  name: "皮甲",     atk: 0,  def: 3,  price: 25,  desc: "厚皮革缝制的护甲",         icon: "leather" },
      vest:    { kind: "armor",  name: "防弹背心", atk: 0,  def: 6,  price: 80,  desc: "旧时代防破片背心",         icon: "vest" },
      comp:    { kind: "armor",  name: "复合装甲", atk: 0,  def: 10, price: 160, desc: "夹层复合装甲板",           icon: "comp" }
    },
    startGear: { knife: 1, leather: 1, rifle: 1 },

    /* ---------- 战车系统 ----------
       tankDefs: 底盘定义（HP / 装甲 / 载重 / 武器槽位 / 租金）；
       tankWeapons: 车载武器（main 主炮 / sub 副炮），weight 计入底盘载重，price 为商店售价。
       slots: true 表示底盘支持该槽位；false 表示无此槽位。 */
    tankDefs: {
      scout: {
        name: "侦察战车", maxHp: 40, maxArmor: 18, capacity: 10,
        slots: { main: true, sub: true }, rent: 30,
        desc: "轻型侦察底盘，载重有限但机动性好，主炮副炮齐全"
      },
      guard: {
        name: "重装巡逻车", maxHp: 60, maxArmor: 30, capacity: 14,
        slots: { main: true, sub: true }, rent: 60,
        desc: "厚甲重装底盘，装甲与载重更高，租金较贵"
      },
      scrapper: {
        name: "废土改装车", maxHp: 50, maxArmor: 22, capacity: 12,
        slots: { main: true, sub: false }, rent: 45,
        desc: "拼凑改装底盘，只有主炮槽，没有副炮位置"
      }
    },
    tankWeapons: {
      cannon:   { slot: "main", name: "75mm 主炮", atk: 12, weight: 5, price: 90,  desc: "标准车载主炮，威力可观" },
      mg:       { slot: "sub",  name: "车载机枪", atk: 5,  weight: 2, price: 40,  desc: "连发机关枪，追加扫射" },
      apcannon: { slot: "main", name: "穿甲炮",   atk: 15, weight: 7, price: 150, desc: "高威力穿甲主炮，重量较大" }
    },
    // 商店库存：character 武器/防具在背包 gear；tank 车载武器进坦克武器背包 tankBag
    shopStock: {
      gear: ["knife", "pipe", "rifle", "leather", "vest", "comp"],
      tank: ["cannon", "mg", "apcannon"]
    },
    // 车库修理基准费用：HP 缺失比例 / 装甲缺失比例分别计价
    repairBase: { hp: 20, armor: 15 },

    enemies: {
      rat:    { name: "废土野狼",   hp: 14, atk: 5, def: 1, xp: 6,  gold: 8,  sprite: "en_wolf" },
      lizard: { name: "砂棘蜥",     hp: 18, atk: 6, def: 2, xp: 8,  gold: 10, sprite: "en_lizard" },
      ant:    { name: "铁壳蚁",     hp: 20, atk: 5, def: 4, xp: 9,  gold: 9,  sprite: "en_ant" },
      drone:  { name: "暴走无人机", hp: 16, atk: 7, def: 2, xp: 10, gold: 12, sprite: "en_drone" },
      beetle: { name: "甲壳爬虫",   hp: 24, atk: 7, def: 3, xp: 12, gold: 12, sprite: "en_beetle" },
      robot:  { name: "锈蚀绞肉机", hp: 26, atk: 8, def: 4, xp: 14, gold: 16, sprite: "en_robot" },
      boss:   { name: "自律重炮机甲", hp: 55, atk: 11, def: 6, xp: 40, gold: 120, sprite: "en_boss", boss: true }
    },

    zones: {
      overworld: ["rat", "lizard", "ant", "drone"],
      factory:   ["drone", "beetle", "robot"]
    },

    encounterRate: 0.16, // 荒野每步随机遇敌概率

    // 升级成长
    levelUp: function (member) {
      member.level += 1;
      member.maxHp += 6;
      member.atk += 2;
      member.def += 1;
      member.hp = member.maxHp;
      member.nextXp = 10 + member.level * 8;
    },

    xpFor: function (member, amount) {
      member.xp += amount;
      const ups = [];
      while (member.xp >= member.nextXp) {
        member.xp -= member.nextXp;
        DATA.levelUp(member);
        ups.push(member.level);
      }
      return ups;
    },

    /* ---------- 派生数值（战斗统一使用，避免裸基础攻防绕过装备加成） ---------- */
    // 成员最终攻击 = 基础 atk + 已装备武器 atk
    memberAtk: function (member) {
      let a = member.atk;
      if (member.equip && member.equip.weapon) {
        const g = DATA.gear[member.equip.weapon];
        if (g) a += g.atk;
      }
      return a;
    },
    // 成员最终防御 = 基础 def + 已装备防具 def
    memberDef: function (member) {
      let d = member.def;
      if (member.equip && member.equip.armor) {
        const g = DATA.gear[member.equip.armor];
        if (g) d += g.def;
      }
      return d;
    },
    // 底盘是否支持某武器槽位（main / sub）
    chassisSlotOk: function (chassisId, slot) {
      const def = DATA.tankDefs[chassisId];
      return !!(def && def.slots && def.slots[slot]);
    },
    // 战车当前载重 = 已装主炮 + 副炮 weight 之和
    tankLoad: function (tank) {
      let w = 0;
      ["main", "sub"].forEach(function (slot) {
        const id = tank.weapons && tank.weapons[slot];
        if (id) {
          const tw = DATA.tankWeapons[id];
          if (tw) w += tw.weight;
        }
      });
      return w;
    }
  };

  global.GAME_DATA = DATA;
})(window);
