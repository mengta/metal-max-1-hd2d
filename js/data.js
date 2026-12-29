/* data.js — 角色初始数值、敌人、道具、装备、战车、改装升级、主线任务 / NPC、遇敌表与文案（全部原创，不引用原作素材） */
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

    /* ---------- 消耗品（背包存于 state.items = { itemId: count }）
       effect: heal 恢复步行队员 HP；cure 解除队员减防异常；
               repair 恢复战车 HP；repairArmor 恢复战车装甲片。
       target: member 步行队员 | tank 战车。heal 为 HP 恢复量；tankHp / armor 为战车修理量。
       price 为商店购入价；出售价由 sellDiscount 折扣统一计算（见 sellPriceOf）。 */
    items: {
      heal:     { name: "急救包",     desc: "恢复单体 40 HP",          effect: "heal",        target: "member", heal: 40, price: 25, icon: "heal",    rarity: "common" },
      bandage:  { name: "简易绷带",   desc: "恢复单体 18 HP",          effect: "heal",        target: "member", heal: 18, price: 10, icon: "heal",    rarity: "common" },
      medPack:  { name: "战地医疗包", desc: "恢复单体 60 HP",          effect: "heal",        target: "member", heal: 60, price: 45, icon: "heal",    rarity: "fine" },
      antidote: { name: "镇定药剂",   desc: "解除单体异常（中毒 / 麻痹 / 破损）", effect: "cure", target: "member", price: 15, icon: "cure",   rarity: "common" },
      repairKit:{ name: "战车修理包", desc: "恢复战车 30 点底盘 HP",  effect: "repair",      target: "tank",   tankHp: 30, price: 30, icon: "repair", rarity: "common" },
      armorKit: { name: "装甲补片包", desc: "恢复战车 20 点装甲片",    effect: "repairArmor", target: "tank",   armor: 20, price: 22, icon: "repair", rarity: "common" }
    },
    startItems: { heal: 3 },

    /* ---------- 物品 / 装备稀有度层级（普通 / 优良 / 稀有） ----------
       rarity 字段存于 gear / items 定义；缺失回落 common。名称与展示颜色集中本表，背包、商店、掉落结算与战斗反馈统一读取。 */
    rarities: {
      common: { name: "普通", color: "#b3a88d" },
      fine:    { name: "优良", color: "#7fb7b8" },
      rare:    { name: "稀有", color: "#e89a4a" }
    },

    /* 商店出售折扣：出售价 = 购入价 × sellDiscount，向下取整（最低 0 G）；集中可调 */
    sellDiscount: 0.5,

    /* ---------- 猎人主动技能 / 必杀 ----------
       owner: hunter 仅猎人可使用（猎犬保持普通攻击）；
       minLevel 解锁等级；cooldown 冷却回合数（使用后需隔若干回合才能再用）；
       bonusAtk 为攻击类技能的附加攻击力；target: enemy 单体 / all 全体敌人；
       effect: heal 为治疗类技能，heal 为恢复量，target: member 步行队员。
       冷却为战斗运行时状态（Battle.cooldowns），战斗结束即清除，不写入存档。
       canUse 在 battle.js 中结合等级与冷却回合判定。 */
    skills: {
      preciseShot: {
        id: "preciseShot", name: "精准射击", owner: "hunter",
        minLevel: 2, cooldown: 2, bonusAtk: 7, target: "enemy",
        // 可选被动加成：达到解锁等级后永久生效（命中加成口径同装备攻击），不写入存档、由等级推导
        passive: { bonusAtk: 1 },
        desc: "高威力精准射击，附加 7 点攻击；Lv.2 解锁，冷却 2 回合；被动：攻击 +1"
      },
      sprayShot: {
        id: "sprayShot", name: "散射扫射", owner: "hunter",
        minLevel: 3, cooldown: 3, bonusAtk: 3, target: "all",
        desc: "对全部敌人扫射一轮，附加 3 点攻击；Lv.3 解锁，冷却 3 回合"
      },
      fieldMend: {
        id: "fieldMend", name: "战地急救", owner: "hunter",
        minLevel: 4, cooldown: 3, effect: "heal", heal: 22, target: "member",
        desc: "急救最受伤的步行队员，恢复 22 HP；Lv.4 解锁，冷却 3 回合"
      }
    },

    /* ---------- 异常状态（战斗运行时临时，记录在 Battle.status，不写入存档）
       poison 中毒：回合结束损失少量 HP；paralyze 麻痹：跳过当前回合行动；
       defDown 破损：防御临时下降。turns 为默认持续回合数；数值集中本表可调。
       状态只挂步行队员（猎人 / 猎犬），战车由装甲优先承伤，不附加状态。 */
    statusEffects: {
      poison:   { name: "中毒", turns: 2, hpPerTurn: 3, defDrop: 0 },
      paralyze: { name: "麻痹", turns: 1, defDrop: 0 },
      defDown:  { name: "破损", turns: 1, defDrop: 2, hpPerTurn: 0 }
    },

    /* 防御待命增益：防御指令减免伤害的同时，给存活队员挂一次性待命增益；
       下一次普攻 / 主动技能结算时消耗，已存在增益不重复叠加。战斗临时状态（Battle.ready），不写入存档。
       bonusAtk 附加攻击；bonusAcc 命中稳定值（折算为固定攻击）；bonusCrit 暴击率；critMult 暴击倍率。 */
    defenseReady: { bonusAtk: 3, bonusAcc: 2, bonusCrit: 0.15, critMult: 1.5 },

    /* 猎犬目标 AI 权重（集中本表可调）：coopWeight 与猎人当前目标同队补刀的加分；
       lowHpWeight 按残余 HP 比例越低加分越高。猎犬始终普通攻击，不使用猎人技能。 */
    dogAI: { coopWeight: 1.0, lowHpWeight: 1.0 },

    /* ---------- 敌方动作 ----------
       kind: normal 普通攻击；strong 重击（威力略高 + 附加破损）；combo 连击（多段命中）；
       disrupt 干扰喷吐（概率附加中毒）；shock 电击麻痹（概率附加麻痹）。
       hits 为命中段数；bonusAtk 为每段附加攻击；weight 为 AI 选择相对权重；
       status 可选：{ kind, chance, turns } 命中后按 chance 概率给步行目标附加对应异常。
       特殊攻击一律复用既有 damage / damageTank 结算，不绕过装甲承伤、防御减免与集火目标选择。
       enemyDef.actions 可限定该敌人可用的动作 kind 子集；缺省取 defaultEnemyActions。 */
    defaultEnemyActions: ["normal", "strong", "combo"],
    enemyActions: {
      normal:  { kind: "normal",  name: "扑击",     bonusAtk: 0, weight: 3, hits: 1 },
      strong:  { kind: "strong",  name: "重击",     bonusAtk: 3, weight: 1, hits: 1,
        status: { kind: "defDown", chance: 1, turns: 1 } },
      combo:   { kind: "combo",   name: "连击",     bonusAtk: 1, weight: 1, hits: 2 },
      disrupt: { kind: "disrupt", name: "酸液喷吐", bonusAtk: 0, weight: 1, hits: 1,
        status: { kind: "poison", chance: 0.3, turns: 2 } },
      shock:   { kind: "shock",   name: "电击麻痹", bonusAtk: 1, weight: 1, hits: 1,
        status: { kind: "paralyze", chance: 0.5, turns: 1 } }
    },

    /* ---------- 装备系统 ----------
       kind: weapon 武器（加攻击） / armor 防具（加防御）
       库存存于 state.gear = { gearId: count }；成员装备槽存于 state.hunter.equip / dog.equip */
    gear: {
      knife:     { kind: "weapon", name: "猎刀",       atk: 3,  def: 0,  price: 20,  desc: "轻便的近战猎刀",         icon: "knife",   rarity: "common" },
      pipe:      { kind: "weapon", name: "铁管",       atk: 5,  def: 0,  price: 45,  desc: "一头敲扁的旧铁管",       icon: "pipe",    rarity: "common" },
      rifle:     { kind: "weapon", name: "改装步枪",   atk: 8,  def: 0,  price: 120, desc: "废土拼装的连发步枪",     icon: "rifle",   rarity: "fine" },
      scrapGun:  { kind: "weapon", name: "废土霰弹枪", atk: 11, def: 0,  price: 220, desc: "近距散射的拼装霰弹枪",   icon: "rifle",   rarity: "fine" },
      plasmaGun: { kind: "weapon", name: "等离子步枪", atk: 15, def: 0,  price: 360, desc: "旧时代能量武器，后期装备", icon: "rifle",  rarity: "rare" },
      leather:   { kind: "armor",  name: "皮甲",       atk: 0,  def: 3,  price: 25,  desc: "厚皮革缝制的护甲",         icon: "leather", rarity: "common" },
      vest:      { kind: "armor",  name: "防弹背心",   atk: 0,  def: 6,  price: 80,  desc: "旧时代防破片背心",         icon: "vest",    rarity: "fine" },
      chainMail: { kind: "armor",  name: "链甲外套",   atk: 0,  def: 8,  price: 130, desc: "拼接链环缝制的中期护甲", icon: "leather", rarity: "fine" },
      comp:      { kind: "armor",  name: "复合装甲",   atk: 0,  def: 10, price: 160, desc: "夹层复合装甲板",         icon: "comp",    rarity: "rare" },
      riotPlate: { kind: "armor",  name: "防爆重装板",   atk: 0,  def: 13, price: 260, desc: "厚装甲板后期防护装备",   icon: "comp",    rarity: "rare" }
    },
    startGear: { knife: 1, leather: 1, rifle: 1 },

    /* ---------- 战车系统 ----------
       tankDefs: 底盘定义（HP / 装甲 / 载重 / 武器槽位 / 租金）；
       tankWeapons: 车载武器（main 主炮 / sub 副炮 / se 特殊武器），weight 计入底盘载重，price 为商店售价。
       slots: true 表示底盘原生支持该槽位；se 槽可通过改装升级解锁。 */
    tankDefs: {
      scout: {
        name: "侦察战车", maxHp: 40, maxArmor: 18, capacity: 10,
        slots: { main: true, sub: true, se: false }, rent: 30,
        desc: "轻型侦察底盘，载重有限但机动性好，主炮副炮齐全"
      },
      guard: {
        name: "重装巡逻车", maxHp: 60, maxArmor: 30, capacity: 14,
        slots: { main: true, sub: true, se: false }, rent: 60,
        desc: "厚甲重装底盘，装甲与载重更高，租金较贵"
      },
      scrapper: {
        name: "废土改装车", maxHp: 50, maxArmor: 22, capacity: 12,
        slots: { main: true, sub: false, se: false }, rent: 45,
        desc: "拼凑改装底盘，只有主炮槽，没有副炮位置"
      }
    },
    /* ammo：主炮 / SE 武器的默认备弹（战斗内每次攻击消耗一发）；副炮机枪为连发武器，不消耗弹药。
       备弹数量挂在战车实例上（tank.ammo.main / tank.ammo.se），随存档往返；车库补给后恢复到武器默认备弹。 */
    tankWeapons: {
      cannon:   { slot: "main", name: "75mm 主炮",   atk: 12, weight: 5, price: 90,  ammo: 12, desc: "标准车载主炮，威力可观" },
      mg:       { slot: "sub",  name: "车载机枪",    atk: 5,  weight: 2, price: 40,  desc: "连发机关枪，追加扫射" },
      apcannon: { slot: "main", name: "穿甲炮",      atk: 15, weight: 7, price: 150, ammo: 10, desc: "高威力穿甲主炮，重量较大" },
      seMissile:{ slot: "se",   name: "追踪导弹舱",  atk: 20, weight: 6, price: 220, ammo: 6,  desc: "SE 特殊武器，追踪高爆导弹" }
    },

    /* ---------- 战车改装升级 ----------
       key 对应 tank.mods[key] 等级（0 起）；max 为等级上限；per 为每级加成；costs 为逐级费用。
       engine → 载重上限；armor → 装甲片上限；hp → 底盘 HP 上限；se → 解锁 SE 武器槽；
       fireCtl → 火控 C 装置：主炮命中（acc）、暴击率（crit）与战车闪避（dodge）加成。 */
    tankUpgrades: {
      engine: { name: "引擎强化",     max: 3, per: { capacity: 2 }, costs: [60, 120, 200], desc: "提升载重上限，每级 +2" },
      armor:  { name: "装甲片强化",   max: 3, per: { armor: 6 },  costs: [50, 100, 180], desc: "提升装甲片上限，每级 +6" },
      hp:     { name: "底盘耐久强化", max: 3, per: { hp: 10 },    costs: [50, 100, 180], desc: "提升战车 HP 上限，每级 +10" },
      se:     { name: "SE 武器槽扩展", max: 1, per: {},           costs: [150],          desc: "解锁 SE 特殊武器槽位" },
      fireCtl:{ name: "火控 C 装置", max: 3, per: { acc: 1, crit: 2, dodge: 1 }, costs: [80, 150, 230], desc: "每级 +1 命中、+2 暴击、+1 闪避" },
      sensor: { name: "C 装置二级套件", max: 2, per: { acc: 1, crit: 1, dodge: 1 }, costs: [120, 200], desc: "每级 +1 命中、+1 暴击、+1 闪避" },
      seRack: { name: "SE 备弹舱",    max: 2, per: { seUses: 2 }, costs: [100, 160],        desc: "每级 SE 武器 +2 次战斗可用次数" }
    },

    /* 出战编队上限：最多 maxFormation 辆战车进入战斗，其余为后备车，不参战、独立保留状态。 */
    maxFormation: 2,
    /* SE 武器战斗内基础可用次数；备弹舱改装按 per.seUses 追加。次数为战斗运行时状态，战斗开始重置，不落盘。 */
    seBaseUses: 1,

    /* 战车涂装（原创色板）：tank.paint 存色板 id；缺失 / 非法时回落第一色。 */
    paints: [
      { id: "olive", name: "军绿", hex: "#5b6b4f" },
      { id: "sand",  name: "沙黄", hex: "#8a7a52" },
      { id: "rust",  name: "锈红", hex: "#7a4a3a" },
      { id: "navy",  name: "铁蓝", hex: "#40526b" }
    ],

    // 商店库存：character 武器/防具在背包 gear；tank 车载武器进坦克武器背包 tankBag；consumable 消耗品进 items
    shopStock: {
      gear: ["knife", "pipe", "rifle", "scrapGun", "plasmaGun", "leather", "vest", "chainMail", "comp", "riotPlate"],
      tank: ["cannon", "mg", "apcannon", "seMissile"],
      consumable: ["bandage", "heal", "medPack", "antidote", "repairKit", "armorKit"]
    },

    /* 出售计价：kind ∈ item | gear | tank；返回单件出售金币（购入价 × 折扣，向下取整） */
    sellPriceOf: function (kind, id) {
      let def = null;
      if (kind === 'item') def = DATA.items[id];
      else if (kind === 'gear') def = DATA.gear[id];
      else if (kind === 'tank') def = DATA.tankWeapons[id];
      if (!def || !(def.price > 0)) return 0;
      return Math.floor(def.price * DATA.sellDiscount);
    },
    // 车库修理基准费用：HP 缺失比例 / 装甲缺失比例分别计价；brokenFee 为残骸整车回收修理的固定加价
    repairBase: { hp: 20, armor: 15, brokenFee: 20 },
    // 车库弹药补给固定费用：补满主炮 / SE 备弹，副炮机枪无需弹药
    ammoRefillCost: 25,

    enemies: {
      rat:    { name: "废土野狼",   hp: 14, atk: 5, def: 1, xp: 6,  gold: 8,  sprite: "en_wolf",
        drops: [
          { type: "item", id: "bandage", amount: 1, rate: 0.35 }
        ] },
      lizard: { name: "砂棘蜥",     hp: 18, atk: 6, def: 2, xp: 8,  gold: 10, sprite: "en_lizard",
        drops: [
          { type: "item", id: "bandage", amount: 1, rate: 0.30 },
          { type: "gear", id: "leather", amount: 1, rate: 0.12 }
        ] },
      ant:    { name: "铁壳蚁",     hp: 20, atk: 5, def: 4, xp: 10, gold: 12, sprite: "en_ant",
        drops: [
          { type: "gear", id: "leather", amount: 1, rate: 0.10 }
        ] },
      drone:  { name: "暴走无人机", hp: 16, atk: 7, def: 2, xp: 10, gold: 12, sprite: "en_drone",
        drops: [
          { type: "gold", amount: 6, rate: 0.40 },
          { type: "item", id: "heal", amount: 1, rate: 0.18 }
        ] },
      beetle: { name: "甲壳爬虫",   hp: 24, atk: 7, def: 3, xp: 12, gold: 12, sprite: "en_beetle",
        drops: [
          { type: "gear", id: "pipe", amount: 1, rate: 0.12 },
          { type: "item", id: "bandage", amount: 1, rate: 0.25 }
        ] },
      robot:  { name: "锈蚀绞肉机", hp: 26, atk: 8, def: 4, xp: 14, gold: 16, sprite: "en_robot",
        drops: [
          { type: "gear", id: "vest", amount: 1, rate: 0.10 },
          { type: "gold", amount: 10, rate: 0.35 }
        ] },
      coyote: { name: "砂丘鬣狗",   hp: 18, atk: 6, def: 2, xp: 9,  gold: 11, sprite: "en_wolf",
        drops: [
          { type: "item", id: "bandage", amount: 1, rate: 0.30 }
        ] },
      crow:   { name: "铁皮秃鹫",   hp: 16, atk: 7, def: 3, xp: 10, gold: 12, sprite: "en_drone",
        drops: [
          { type: "item", id: "heal", amount: 1, rate: 0.15 },
          { type: "gold", amount: 6, rate: 0.35 }
        ] },
      scav:   { name: "废墟拾荒蝎", hp: 24, atk: 7, def: 4, xp: 13, gold: 13, sprite: "en_beetle",
        drops: [
          { type: "gear", id: "pipe", amount: 1, rate: 0.12 },
          { type: "item", id: "bandage", amount: 1, rate: 0.22 }
        ] },
      /* ---------- 原创扩充敌人（分层：荒野 / 驿站普通档；工厂 / 废墟精英档） ----------
         普通档数值略高于现有最弱档（rat），不超过同池既有敌人；精英档高于普通档。
         drops 引用的 item / gear id 均为本表已有 id；Boss 与 bounty 敌人不进入随机池。 */
      ferret: { name: "沙狐",       hp: 15, atk: 5, def: 1, xp: 7,  gold: 9,  sprite: "en_wolf",
        drops: [
          { type: "item", id: "bandage", amount: 1, rate: 0.30 }
        ] },
      moth:   { name: "锈翅蛾",     hp: 17, atk: 5, def: 2, xp: 8,  gold: 9,  sprite: "en_drone",
        drops: [
          { type: "item", id: "bandage", amount: 1, rate: 0.25 },
          { type: "gold", amount: 5, rate: 0.30 }
        ] },
      locust: { name: "棘刺蝗",     hp: 19, atk: 6, def: 2, xp: 8,  gold: 10, sprite: "en_ant",
        drops: [
          { type: "gear", id: "leather", amount: 1, rate: 0.10 },
          { type: "item", id: "bandage", amount: 1, rate: 0.22 }
        ] },
      jackal: { name: "赤尾豺",     hp: 21, atk: 7, def: 3, xp: 12, gold: 13, sprite: "en_wolf",
        drops: [
          { type: "item", id: "bandage", amount: 1, rate: 0.28 },
          { type: "gold", amount: 5, rate: 0.25 }
        ] },
      cutter: { name: "锈蚀切割者", hp: 28, atk: 9, def: 5, xp: 15, gold: 18, sprite: "en_cutter",
        drops: [
          { type: "gear", id: "pipe", amount: 1, rate: 0.14 },
          { type: "item", id: "bandage", amount: 1, rate: 0.22 },
          { type: "gold", amount: 8, rate: 0.30 }
        ] },
      turret: { name: "哨戒炮塔",   hp: 26, atk: 9, def: 6, xp: 15, gold: 18, sprite: "en_robot",
        drops: [
          { type: "item", id: "heal", amount: 1, rate: 0.18 },
          { type: "gold", amount: 10, rate: 0.30 }
        ] },
      scorpion:{ name: "废墟毒蝎",  hp: 27, atk: 8, def: 5, xp: 14, gold: 16, sprite: "en_beetle",
        actions: ["normal", "strong", "combo", "disrupt"],
        drops: [
          { type: "gear", id: "pipe", amount: 1, rate: 0.12 },
          { type: "item", id: "bandage", amount: 1, rate: 0.20 }
        ] },
      /* ---------- 第二轮原创扩充敌人（关隘普通档 / 掩体精英档；Boss 不进随机池） ---------- */
      mole:   { name: "掘地鼹鼠",  hp: 22, atk: 6, def: 4, xp: 12, gold: 13, sprite: "en_ant",
        drops: [
          { type: "item", id: "bandage", amount: 1, rate: 0.28 },
          { type: "gold", amount: 5, rate: 0.25 }
        ] },
      hornet: { name: "荒原角蜂",  hp: 18, atk: 8, def: 1, xp: 11, gold: 12, sprite: "en_drone",
        drops: [
          { type: "item", id: "bandage", amount: 1, rate: 0.22 },
          { type: "gold", amount: 6, rate: 0.28 }
        ] },
      viper:  { name: "沙环蛇",    hp: 19, atk: 7, def: 2, xp: 11, gold: 12, sprite: "en_lizard",
        actions: ["normal", "strong", "combo", "disrupt"],
        drops: [
          { type: "gear", id: "leather", amount: 1, rate: 0.10 },
          { type: "item", id: "bandage", amount: 1, rate: 0.22 }
        ] },
      sentry: { name: "掩体哨戒机", hp: 28, atk: 9, def: 5, xp: 15, gold: 18, sprite: "en_robot",
        drops: [
          { type: "item", id: "heal", amount: 1, rate: 0.18 },
          { type: "gold", amount: 10, rate: 0.30 }
        ] },
      /* ---------- 第四轮原创扩充敌人（荒野普通档 / 废墟精英档 / 掩体精英档 / 瞭望台普通档；Boss 不进随机池） ---------- */
      hopper: { name: "砂跃蝗",     hp: 18, atk: 6, def: 2, xp: 8,  gold: 10, sprite: "en_ant",
        drops: [
          { type: "item", id: "bandage", amount: 1, rate: 0.25 },
          { type: "gold", amount: 5, rate: 0.25 }
        ] },
      vulture:{ name: "荒漠秃鹫",   hp: 16, atk: 6, def: 2, xp: 8,  gold: 10, sprite: "en_drone",
        drops: [
          { type: "item", id: "heal", amount: 1, rate: 0.15 },
          { type: "gold", amount: 6, rate: 0.30 }
        ] },
      crab:   { name: "废铁螯蟹",   hp: 25, atk: 8, def: 4, xp: 13, gold: 15, sprite: "en_beetle",
        drops: [
          { type: "gear", id: "pipe", amount: 1, rate: 0.12 },
          { type: "item", id: "bandage", amount: 1, rate: 0.22 }
        ] },
      sentryDrone: { name: "掩体巡逻机", hp: 27, atk: 9, def: 5, xp: 15, gold: 18, sprite: "en_drone",
        drops: [
          { type: "item", id: "heal", amount: 1, rate: 0.16 },
          { type: "gold", amount: 10, rate: 0.28 }
        ] },
      hawk:   { name: "风脊猎鹰",   hp: 17, atk: 7, def: 2, xp: 11, gold: 12, sprite: "en_wolf",
        drops: [
          { type: "item", id: "bandage", amount: 1, rate: 0.26 },
          { type: "gold", amount: 6, rate: 0.25 }
        ] },
      /* ---------- 第三轮原创扩充敌人（风蚀瞭望台普通档；Boss / 赏金首不进随机池） ---------- */
      stalker:{ name: "潜行沙豹",  hp: 23, atk: 7, def: 3, xp: 12, gold: 13, sprite: "en_wolf",
        drops: [
          { type: "item", id: "bandage", amount: 1, rate: 0.28 },
          { type: "gold", amount: 6, rate: 0.25 }
        ] },
      spider: { name: "履带残蛛",  hp: 26, atk: 8, def: 5, xp: 14, gold: 16, sprite: "en_beetle",
        drops: [
          { type: "gear", id: "pipe", amount: 1, rate: 0.12 },
          { type: "item", id: "bandage", amount: 1, rate: 0.20 }
        ] },
      boss:   { name: "自律重炮机甲", hp: 55, atk: 11, def: 6, xp: 40, gold: 120, sprite: "en_boss", boss: true, bounty: true,
        actions: ["normal", "strong", "combo"],
        /* Boss 赏金首：固定奖励（必定入账），不走概率掉落 */
        fixedReward: {
          gear: { rifle: 1 },
          items: { heal: 2 },
          gold: 40
        } },
      /* 后日谈 Boss：掩体守卫机甲。赏金首 / Boss 标记，不进入任何随机普通池；固定奖励必定入账 */
      warden:{ name: "掩体守卫机甲", hp: 58, atk: 12, def: 7, xp: 45, gold: 140, sprite: "en_boss", boss: true, bounty: true,
        actions: ["normal", "strong", "combo", "disrupt"],
        fixedReward: {
          gear: { vest: 1 },
          items: { heal: 2, armorKit: 1 },
          gold: 50
        } },
      /* 第三轮赏金首：废铁督军机甲（后日谈委托链末端）。Boss / 赏金首标记，不进入随机普通池；
         固定奖励必定入账；强度台阶高于废矿坑道普通敌人，数值集中本表可调。 */
      warlord:{ name: "废铁督军机甲", hp: 62, atk: 13, def: 8, xp: 52, gold: 165, sprite: "en_boss", boss: true, bounty: true,
        actions: ["normal", "strong", "combo", "shock"],
        fixedReward: {
          gear: { comp: 1 },
          items: { heal: 2, armorKit: 1 },
          gold: 60
        } }
    },

    zones: {
      overworld: ["rat", "lizard", "ant", "drone", "ferret", "moth", "locust", "hopper", "vulture"],
      factory:   ["drone", "beetle", "robot", "cutter", "turret"],
      outpost:   ["coyote", "crow", "jackal"],
      ruins:     ["crow", "scav", "beetle", "scorpion", "crab"],
      gate:      ["mole", "hornet", "viper", "jackal"],
      bunker:    ["sentry", "spider", "turret", "scorpion", "sentryDrone"],
      watch:     ["hornet", "viper", "jackal", "stalker", "hawk"],
      mine:      ["spider", "scorpion", "cutter", "turret"]
    },

    encounterRate: 0.16, // 荒野每步随机遇敌概率

    /* ---------- 主线剧情（原创改写，不复用原作台词 / 剧情） ----------
       quests 顺序推进；stage 索引由 flags + kills + 赏金记录推导：
         0 拜访老猎人（metElder）
         1 荒野清剿（累计击杀 ≥ needKills 后回报，reportedCleared）
         2 工厂讨伐 boss（bossDefeated）
         3 回报老猎人（storyComplete，阶段性结局）
       NPC 对话文案集中在 npcs；world.js 负责触发、对话界面与 flag 写入。 */
    quests: [
      {
        id: "q1_first_order", title: "小镇的委托", talkNpc: "elder",
        desc: "先去拜访镇口的老猎人，听他交代这次的委托。",
        reward: { gold: 30, items: { heal: 1 } }
      },
      {
        id: "q2_wilderness", title: "荒野清剿", talkNpc: "elder", needKills: 5,
        desc: "在风沙荒野击败 5 只野兽或失控机械，再回报老猎人。",
        reward: { gold: 60, items: {} }
      },
      {
        id: "q3_factory", title: "工厂的异常信号", talkNpc: null, bossEnemy: "boss",
        desc: "前往东侧废弃机械工厂，击败深处的自律重炮机甲。"
      },
      {
        id: "q4_return", title: "回报与暂歇", talkNpc: "elder", ending: true,
        desc: "回到小镇，把讨伐战果告诉老猎人。",
        reward: { gold: 150, items: {} }
      }
    ],

    /* ---------- 后日谈（阶段性结局之后的过渡章节，独立于主线阶段 gating）
       仅在 flags.storyComplete 成立后由 postStage 推导；主线 questStage / currentQuest 保持原样不改动。
       触发条件：地图位置 + flags 标志 + 击杀（warden）条件共同决定；记录写入独立 flags，不占用主线 kills 与赏金判定。 */
    postQuests: [
      {
        id: "post1_scout", title: "掩体的可疑信号", talkNpc: "scout",
        desc: "主线暂歇后，斥候带来地下掩体深处的异常机械信号，先回小镇听她说明委托。",
        reward: { gold: 40, items: {} }
      },
      {
        id: "post2_warden", title: "讨伐掩体守卫", talkNpc: null, bossEnemy: "warden",
        desc: "深入地下掩体的内厅，击败守卫机甲，平息深处的异常信号。"
      },
      {
        id: "post3_report", title: "回报斥候", talkNpc: "scout", ending: true,
        desc: "回到小镇，把讨伐守卫机甲的结果告诉斥候。",
        reward: { gold: 120, items: {} }
      }
    ],

    /* ---------- 支线委托（独立于主线阶段与赏金首记录）
       state.sideQuests = { questId: { state: 'available'|'active'|'done'|'failed', progress: number, claimed: bool } }
       type:
         kill   — 需要击杀指定敌人 enemyId 达到 needKills 计数（计入 sideQuests 进度，不占用主线 kills 进度判定）
         collect— 需要背包中持有指定道具 gearId / itemId 达到 needCount
         reach  — 抵达指定地图 map 与坐标 x,y 后自动完成
       reward: gold / items / gear；数值集中在本表，便于调平衡。
       NPC 对话按支线 id 挂在 npcs 数组中；world.js 只负责接取、进度判定、结算与 flag 写入。 */
    sideQuests: [
      {
        id: "side1_coyote", title: "砂丘鬣狗肃清", talkNpc: "ranger", type: "kill",
        enemyId: "coyote", needKills: 3,
        desc: "南边边陲驿站外的砂丘鬣狗骚扰商队，去击败 3 只砂丘鬣狗后回报巡逻队员。",
        reward: { gold: 55, items: { heal: 1 }, gear: {} }
      },
      {
        id: "side2_scrap", title: "废墟零件回收", talkNpc: "trader", type: "collect",
        itemKind: "gear", itemId: "pipe", needCount: 2,
        desc: "西北废墟里散落着旧铁管，收集 2 根带回给流动商人，换取报酬。",
        reward: { gold: 40, items: {}, gear: { leather: 1 } }
      },
      {
        id: "side3_mole", title: "关隘鼹鼠清剿", talkNpc: "sergeant", type: "kill",
        enemyId: "mole", needKills: 2,
        desc: "关隘外的掘地鼹鼠刨松了路基，去击败 2 只鼹鼠后回报哨长。",
        reward: { gold: 50, items: { heal: 1 }, gear: {} }
      },
      {
        id: "side4_bunker", title: "掩体侦察", talkNpc: "lookout", type: "reach",
        map: "bunker", x: 8, y: 8,
        desc: "进入地下掩体深处探查，抵达内厅守卫机甲所在的位置后，回报关隘上的瞭望兵。",
        reward: { gold: 40, items: { armorKit: 1 }, gear: {} }
      },
      {
        id: "side5_camp", title: "营地外围驱豹", talkNpc: "guard", type: "kill",
        enemyId: "stalker", needKills: 2,
        desc: "商队营地外围有潜行沙豹尾随畜群，去击败 2 只沙豹后回报营地护卫。",
        reward: { gold: 55, items: { heal: 1 }, gear: {} }
      },
      {
        id: "side6_watch", title: "瞭望台侦察", talkNpc: "guide", type: "reach",
        map: "watch", x: 12, y: 9, requires: "side5_camp",
        desc: "肃清营地外围威胁后，向导请你登上风蚀瞭望台查看远方风沙线，抵达台顶后回报向导。",
        reward: { gold: 45, items: { armorKit: 1 }, gear: {} }
      },
      {
        id: "side7_mine", title: "坑道虫兽肃清", talkNpc: "captain", type: "kill",
        enemyId: "scorpion", needKills: 2,
        desc: "边境堡垒外的废矿坑道里有毒蝎盘踞，阻断了旧矿道。去击败 2 只废墟毒蝎后回报堡垒队长。",
        reward: { gold: 55, items: { armorKit: 1 }, gear: {} }
      },
      {
        id: "side8_depth", title: "矿道深处探查", talkNpc: "minerGuide", type: "reach",
        map: "mine", x: 12, y: 10, requires: "side7_mine",
        desc: "肃清坑道虫兽后，矿道向导请你走到废矿坑道中段探查深处动静，抵达指定位置后回报向导。",
        reward: { gold: 50, items: {}, gear: { leather: 1 } }
      }
    ],

    // 支线任务运行时进度辅助：返回该支线当前进度（击杀数 / 持有数 / 抵达标记）
    sideProgress: function (state, sq) {
      const rec = state.sideQuests && state.sideQuests[sq.id];
      if (sq.type === 'kill') return rec ? (rec.progress || 0) : 0;
      if (sq.type === 'collect') {
        const bag = sq.itemKind === 'gear' ? state.gear : state.items;
        return Math.min(bag && (bag[sq.itemId] || 0), sq.needCount);
      }
      if (sq.type === 'reach') return rec && rec.reached ? 1 : 0;
      return 0;
    },
    // 支线是否达成结算条件
    sideReady: function (state, sq) {
      const rec = state.sideQuests && state.sideQuests[sq.id];
      if (!rec || rec.state !== 'active') return false;
      if (sq.type === 'kill') return (rec.progress || 0) >= sq.needKills;
      if (sq.type === 'collect') {
        const bag = sq.itemKind === 'gear' ? state.gear : state.items;
        return ((bag && (bag[sq.itemId] || 0)) || 0) >= sq.needCount;
      }
      if (sq.type === 'reach') return !!rec.reached;
      return false;
    },

    npcs: [
      {
        id: "elder", name: "老猎人", tile: "E", x: 5, y: 4,
        dialog: {
          0: [
            "老猎人：新来的猎人？这片废土最近不太平。",
            "镇外的荒野上野兽和旧机械四处游荡，东边工厂里还有一个巨大的信号源。",
            "先去车库看看你的战车，准备妥当后就出发吧。"
          ],
          1: [
            "老猎人：荒野清剿得怎么样了？",
            "把游荡的野兽和机械清理掉，小镇往来才安全。"
          ],
          '1_done': [
            "老猎人：干得漂亮，荒野这阵子安静多了。",
            "接下来去东边那座废弃工厂，深处的自律重炮机甲就是异常信号的源头。",
            "记得在车库把战车修理、改装妥当再进去。"
          ],
          2: [
            "老猎人：工厂里的机甲不好对付，装甲与主炮都强化好再进去。",
            "击败它之后，回来告诉我一声。"
          ],
          3: [
            "老猎人：你把机甲拆掉了？了不起。",
            "这一带暂时安稳下来了，赏金已经结算给你。",
            "废土还会有新的委托在等着你，猎人。"
          ],
          4: [
            "老猎人：需要休整就去客栈，战车损坏就交给车库。",
            "新的赏金委托出现时，再出发吧。"
          ]
        }
      },
      {
        id: "ranger", name: "巡逻队员", tile: "P", x: 2, y: 2,
        dialog: {
          fresh: [
            "巡逻队员：南边驿站外总有砂丘鬣狗偷袭商队。",
            "帮我们肃清 3 只砂丘鬣狗，回来我给你赏金。"
          ],
          active: [
            "巡逻队员：鬣狗还没清完吧？驿站外的砂丘上还有不少踪迹，继续努力。"
          ],
          done: [
            "巡逻队员：鬣狗都肃清了，商队终于能安心过路。",
            "这是约定好的赏金，拿去补给吧。"
          ]
        }
      },
      {
        id: "trader", name: "流动商人", tile: "Q", x: 17, y: 5,
        dialog: {
          fresh: [
            "流动商人：西北废墟里散落着不少旧铁管，坏了也能拆零件用。",
            "替我收集 2 根旧铁管带回来，我换一件皮甲给你。"
          ],
          active: [
            "流动商人：旧铁管凑齐了吗？废墟里的铁皮秃鹫和拾荒蝎不少，小心应付。"
          ],
          done: [
            "流动商人：零件都齐了，交易成立。",
            "这件皮甲归你，下次有活儿再合作。"
          ]
        }
      },
      {
        id: "sergeant", name: "关隘哨长", tile: "N", x: 3, y: 2,
        dialog: {
          fresh: [
            "关隘哨长：路基被掘地鼹鼠刨得坑坑洼洼，商队马车很难通行。",
            "替我清剿 2 只鼹鼠，回来我付你赏金。"
          ],
          active: [
            "关隘哨长：鼹鼠还没清完吧？关隘外的土堆上还有不少踪迹，继续努力。"
          ],
          done: [
            "关隘哨长：路基稳当了，商队又能顺利过路。",
            "这是约定好的赏金，拿去补给吧。"
          ]
        }
      },
      {
        id: "lookout", name: "瞭望兵", tile: "L", x: 18, y: 2,
        dialog: {
          fresh: [
            "瞭望兵：地下掩体深处传来机械运转的动静，还没人进去仔细看过。",
            "你若顺路，替我走到内厅探一趟，确认里面的情况再回报我。"
          ],
          active: [
            "瞭望兵：掩体入口就在关隘另一侧，小心里面的旧机械，抵达内厅后回来告诉我。"
          ],
          done: [
            "瞭望兵：平安回来了就好，内厅的情况我记下了。",
            "这份侦察报酬归你，下次有新动静再找我。"
          ]
        }
      },
      {
        id: "guard", name: "营地护卫", tile: "A", x: 11, y: 1,
        dialog: {
          fresh: [
            "营地护卫：营地外围夜里常有潜行沙豹尾随畜群，商队不敢走远。",
            "帮我们驱离 2 只沙豹，回来我付你赏金。"
          ],
          active: [
            "营地护卫：沙豹还没清完吧？营地北边的沙丘上还有爪印，继续小心应付。"
          ],
          done: [
            "营地护卫：外围安静下来了，商队今晚可以安心扎营。",
            "这是约定好的赏金，拿去补给吧。"
          ]
        }
      },
      {
        id: "guide", name: "营地向导", tile: "M", x: 6, y: 3,
        dialog: {
          locked: [
            "营地向导：等营地外围的沙豹肃清了再说，先帮护卫把这一片稳住。"
          ],
          fresh: [
            "营地向导：北边风蚀瞭望台能看清整条风沙线，商队缺一份台顶的侦察记录。",
            "你若顺路，替我登上瞭望台到顶，确认视线无碍后回来告诉我。"
          ],
          active: [
            "营地向导：瞭望台入口在关隘方向，台顶风大，抵达后回来把情况讲给我。"
          ],
          done: [
            "营地向导：记录拿到了，视线一路畅通，辛苦你跑这一趟。",
            "这份侦察报酬归你，下次有新路线再合作。"
          ]
        }
      },
      {
        id: "captain", name: "堡垒队长", tile: "H", x: 2, y: 3,
        dialog: {
          fresh: [
            "堡垒队长：北边废矿坑道被废墟毒蝎占了，旧矿道一直通不到底。",
            "帮我们清剿 2 只毒蝎，确保矿道安全后回来找我领赏金。"
          ],
          active: [
            "堡垒队长：毒蝎还没清完吧？坑道里的甲壳很硬，小心它们的尾刺。"
          ],
          done: [
            "堡垒队长：矿道这一段安全了，商队又能借用旧坑道通行。",
            "这是约定好的赏金，拿去补给吧。"
          ]
        }
      },
      {
        id: "minerGuide", name: "矿道向导", tile: "J", x: 11, y: 1,
        dialog: {
          locked: [
            "矿道向导：先帮队长把坑道里的毒蝎肃清，虫兽不除，深处的情况没法探查。"
          ],
          fresh: [
            "矿道向导：虫兽清完后，我需要有人走到坑道中段看看深处的机械动静。",
            "抵达中段标记位置后回来告诉我，视线里有没有异常信号。"
          ],
          active: [
            "矿道向导：坑道深处风大，抵达中段标记后就折返回来，别贸然深入。"
          ],
          done: [
            "矿道向导：平安回来了就好，深处的动静我记下了。",
            "这份探查报酬归你，后续有新发现再合作。"
          ]
        }
      },
      {
        id: "scout", name: "斥候", tile: "C", x: 11, y: 9,        dialog: {
          early: [
            "斥候：我在等一线的讨伐消息，等这边的战事告一段落，再和你说新的发现。"
          ],
          0: [
            "斥候：西边关隘外的地下掩体里，近期有旧时代机械在活动。",
            "信号断断续续，不像是普通野兽。我已经把路线标给你了，去掩体深处看一看。"
          ],
          1: [
            "斥候：掩体内厅的守卫机甲还在运转，击败它之前先把战车与装备准备妥当。"
          ],
          2: [
            "斥候：你把守卫机甲拆掉了？深处的信号安静下来了。",
            "这一带的委托到此告一段落，后续有新的赏金情报我再通知你。"
          ],
          3: [
            "斥候：休整好了随时出发，废土上还会有新的委托在等着你。"
          ]
        }
      },
      {
        id: "mechanic", name: "修车工", tile: "K", x: 15, y: 5,
        dialog: {
          0: [
            "修车工：战车停在车库里，按 E 可以上下车。",
            "车库能修理 HP 与装甲、更换武器，还能花钱改装引擎、装甲、耐久和 SE 槽。"
          ],
          1: [
            "修车工：武器重量别超过载重上限，不然装不上车。",
            "装甲片会先替战车挡住伤害，装甲打光才会伤到底盘。"
          ],
          2: [
            "修车工：打工厂 Boss 前，建议把引擎载重、装甲和底盘耐久都升几级。"
          ],
          3: [
            "修车工：机甲都干掉了，你的战车保养得不错。下次出任务前记得来检查。"
          ],
          4: [
            "修车工：随时欢迎来车库改装战车。"
          ]
        }
      }
    ],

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
    /* 稀有度查询：kind ∈ item | gear | tank；def 缺失或非法稀有度回落 common */
    rarityOf: function (kind, id) {
      const def = kind === 'item' ? DATA.items[id] : (kind === 'gear' ? DATA.gear[id] : DATA.tankWeapons[id]);
      const r = def && def.rarity;
      return (DATA.rarities && DATA.rarities[r]) ? r : 'common';
    },
    rarityName: function (kind, id) { return DATA.rarities[DATA.rarityOf(kind, id)].name; },
    rarityColor: function (kind, id) { return DATA.rarities[DATA.rarityOf(kind, id)].color; },

    /* 技能解锁：等级前置由当前等级推导，不写入存档；passive 为可选被动加成，解锁后永久生效 */
    skillUnlocked: function (skillId, level) {
      const sk = DATA.skills[skillId];
      return !!sk && level >= sk.minLevel;
    },
    skillPassive: function (level) {
      const out = { bonusAtk: 0, crit: 0, dodge: 0 };
      Object.keys(DATA.skills).forEach(function (id) {
        const sk = DATA.skills[id];
        if (sk && sk.passive && level >= sk.minLevel) {
          out.bonusAtk += sk.passive.bonusAtk || 0;
          out.crit += sk.passive.crit || 0;
          out.dodge += sk.passive.dodge || 0;
        }
      });
      return out;
    },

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

    /* ---------- 消耗品效果应用（战斗内 / 战斗外共用）
       unit：目标单位（步行队员或战车实例）；ctx.status 为战斗运行时异常表（可缺省），
       ctx.unitKey 为队员在异常表中的键。返回 { ok, message }；ok=false 表示未生效，调用方不应扣库存。 */
    applyConsumable: function (state, itemId, unit, ctx) {
      const def = DATA.items[itemId];
      if (!def) return { ok: false, message: "无效道具。" };
      ctx = ctx || {};
      if (def.effect === 'heal') {
        if (!unit || unit.isTank) return { ok: false, message: "没有可用的步行目标。" };
        if (unit.hp >= unit.maxHp) return { ok: false, message: "队伍状态良好，无需治疗。" };
        const heal = Math.min(def.heal, unit.maxHp - unit.hp);
        unit.hp += heal;
        return { ok: true, message: unit.name + " 使用" + def.name + "，恢复 " + heal + " HP。" };
      }
      if (def.effect === 'cure') {
        if (!unit || unit.isTank) return { ok: false, message: "没有可用的步行目标。" };
        const key = ctx.unitKey || unit.name;
        const st = ctx.status && ctx.status[key];
        const active = st && (st.poison > 0 || st.paralyze > 0 || st.defDown > 0);
        if (!active) return { ok: false, message: unit.name + " 没有需要解除的异常。" };
        delete ctx.status[key];
        return { ok: true, message: unit.name + " 使用" + def.name + "，解除了身上的异常状态。" };
      }
      if (def.effect === 'repair') {
        if (!unit || !(unit.isTank || ctx.asTank)) return { ok: false, message: "当前没有可修理的战车。" };
        if (unit.hp >= unit.maxHp) return { ok: false, message: "战车 HP 状态良好，无需修理。" };
        const fix = Math.min(def.tankHp, unit.maxHp - unit.hp);
        unit.hp += fix;
        return { ok: true, message: unit.name + " 使用" + def.name + "，恢复 " + fix + " 点底盘 HP。" };
      }
      if (def.effect === 'repairArmor') {
        if (!unit || !(unit.isTank || ctx.asTank)) return { ok: false, message: "当前没有可修理的战车。" };
        if (unit.armor >= unit.maxArmor) return { ok: false, message: "战车装甲片充足，无需补片。" };
        const fix = Math.min(def.armor, unit.maxArmor - unit.armor);
        unit.armor += fix;
        return { ok: true, message: unit.name + " 使用" + def.name + "，恢复 " + fix + " 点装甲片。" };
      }
      return { ok: false, message: "该道具无法使用。" };
    },

    // 底盘原生是否支持某武器槽位（main / sub / se）
    chassisSlotOk: function (chassisId, slot) {
      const def = DATA.tankDefs[chassisId];
      return !!(def && def.slots && def.slots[slot]);
    },

    /* ---------- 战车改装派生 ---------- */
    tankMods: function (tank) {
      if (!tank.mods || typeof tank.mods !== 'object') {
        return { engine: 0, armor: 0, hp: 0, se: 0, fireCtl: 0, sensor: 0, seRack: 0 };
      }
      const out = { engine: 0, armor: 0, hp: 0, se: 0, fireCtl: 0, sensor: 0, seRack: 0 };
      Object.keys(out).forEach(function (k) {
        const v = tank.mods[k];
        out[k] = (typeof v === 'number' && v > 0) ? Math.floor(v) : 0;
      });
      return out;
    },
    tankMaxHp: function (tank) {
      const def = DATA.tankDefs[tank.chassis];
      const lvl = DATA.tankMods(tank).hp;
      return def.maxHp + lvl * DATA.tankUpgrades.hp.per.hp;
    },
    tankMaxArmor: function (tank) {
      const def = DATA.tankDefs[tank.chassis];
      const lvl = DATA.tankMods(tank).armor;
      return def.maxArmor + lvl * DATA.tankUpgrades.armor.per.armor;
    },
    tankCapacity: function (tank) {
      const def = DATA.tankDefs[tank.chassis];
      const lvl = DATA.tankMods(tank).engine;
      return def.capacity + lvl * DATA.tankUpgrades.engine.per.capacity;
    },
    // 火控 C 装置派生：命中加成（acc）、暴击率加成（crit，百分点）、闪避加成（dodge）；C 装置二级套件（sensor）叠加同口径加成
    tankFireCtl: function (tank) { return DATA.tankMods(tank).fireCtl; },
    tankSensor: function (tank) { return DATA.tankMods(tank).sensor; },
    tankAccuracy: function (tank) {
      return DATA.tankFireCtl(tank) * DATA.tankUpgrades.fireCtl.per.acc +
        DATA.tankSensor(tank) * DATA.tankUpgrades.sensor.per.acc;
    },
    tankCritBonus: function (tank) {
      return DATA.tankFireCtl(tank) * DATA.tankUpgrades.fireCtl.per.crit +
        DATA.tankSensor(tank) * DATA.tankUpgrades.sensor.per.crit;
    },
    tankDodgeBonus: function (tank) {
      return DATA.tankFireCtl(tank) * DATA.tankUpgrades.fireCtl.per.dodge +
        DATA.tankSensor(tank) * DATA.tankUpgrades.sensor.per.dodge;
    },
    // SE 武器战斗内可用次数：基础次数 + 备弹舱改装追加；战斗运行时状态，战斗开始重置
    tankSeUses: function (tank) {
      return DATA.seBaseUses + DATA.tankMods(tank).seRack * DATA.tankUpgrades.seRack.per.seUses;
    },
    // 单件武器默认备弹；副炮机枪无 ammo 字段，返回 0（不耗弹）
    weaponAmmoMax: function (weaponId) {
      const def = DATA.tankWeapons[weaponId];
      return (def && typeof def.ammo === 'number' && def.ammo > 0) ? Math.floor(def.ammo) : 0;
    },
    // 战车某槽位的备弹上限：取该槽武器定义的默认备弹；空槽 / 副炮返回 0
    tankSlotAmmoMax: function (tank, slot) {
      if (!tank || !tank.weapons) return 0;
      return DATA.weaponAmmoMax(tank.weapons[slot]);
    },
    // 战车满弹备弹快照 { main, se }；副炮机枪不参与
    tankAmmoFull: function (tank) {
      return {
        main: DATA.tankSlotAmmoMax(tank, 'main'),
        se: DATA.tankSlotAmmoMax(tank, 'se')
      };
    },
    // 战斗开始时核对备弹记录：槽位武器与记录 id 不一致（换装 / 旧档）→ 按新武器默认备弹补满；
    // 同一武器的剩余备弹保持不变；备弹上限以内钳制。
    syncTankAmmo: function (tank) {
      if (!tank || !tank.weapons) return;
      if (!tank.ammo || typeof tank.ammo !== 'object') tank.ammo = { main: 0, se: 0 };
      if (!tank.ammoId || typeof tank.ammoId !== 'object') tank.ammoId = { main: null, se: null };
      ['main', 'se'].forEach(function (slot) {
        const wid = tank.weapons[slot];
        const max = DATA.weaponAmmoMax(wid);
        if (tank.ammoId[slot] !== wid) {
          tank.ammo[slot] = max;
          tank.ammoId[slot] = wid;
          return;
        }
        const cur = tank.ammo[slot];
        const num = (typeof cur === 'number' && cur >= 0 && Number.isFinite(cur)) ? Math.floor(cur) : max;
        tank.ammo[slot] = Math.min(Math.max(0, num), max);
      });
    },
    // 战车当前槽位是否可用：原生槽位或已解锁的 SE 槽
    tankSlotOk: function (tank, slot) {
      if (slot === 'se') {
        return DATA.chassisSlotOk(tank.chassis, 'se') || DATA.tankMods(tank).se > 0;
      }
      return DATA.chassisSlotOk(tank.chassis, slot);
    },
    // 把派生上限写回战车实例，并把当前 HP / 装甲钳制到新上限
    applyTankDerived: function (tank) {
      tank.maxHp = DATA.tankMaxHp(tank);
      tank.maxArmor = DATA.tankMaxArmor(tank);
      tank.capacity = DATA.tankCapacity(tank);
      tank.hp = (tank.hp === null || tank.hp === undefined) ? tank.maxHp : Math.min(Math.max(0, tank.hp), tank.maxHp);
      tank.armor = (tank.armor === null || tank.armor === undefined) ? tank.maxArmor : Math.min(Math.max(0, tank.armor), tank.maxArmor);
      return tank;
    },
    // 下一级改装费用；已满级返回 null
    upgradeCost: function (tank, key) {
      const u = DATA.tankUpgrades[key];
      if (!u) return null;
      const lvl = DATA.tankMods(tank)[key];
      if (lvl >= u.max) return null;
      return u.costs[lvl];
    },
    // 当前载重 = 主炮 + 副炮 + SE 武器 weight 之和
    tankLoad: function (tank) {
      let w = 0;
      ["main", "sub", "se"].forEach(function (slot) {
        const id = tank.weapons && tank.weapons[slot];
        if (id) {
          const tw = DATA.tankWeapons[id];
          if (tw) w += tw.weight;
        }
      });
      return w;
    },

    /* ---------- 剧情阶段推导 ----------
       返回 0..3 当前任务索引；4 表示主线阶段性完成。 */
    questStage: function (state) {
      const f = state.flags || {};
      if (!f.metElder) return 0;
      if (!f.reportedCleared) return 1;
      if (!f.bossDefeated) return 2;
      if (!f.storyComplete) return 3;
      return 4;
    },
    currentQuest: function (state) {
      const stage = DATA.questStage(state);
      if (stage >= DATA.quests.length) return null;
      return DATA.quests[stage];
    },

    // 后日谈阶段：-1 主线尚未阶段性完成（不可接取）；0 听斥候说明；1 讨伐守卫；2 回报斥候；3 后日谈完成
    postStage: function (state) {
      const f = state.flags || {};
      if (!f.storyComplete) return -1;
      if (!f.postStarted) return 0;
      if (!f.wardenDefeated) return 1;
      if (!f.postComplete) return 2;
      return 3;
    },
    currentPostQuest: function (state) {
      const stage = DATA.postStage(state);
      if (stage < 0 || stage >= DATA.postQuests.length) return null;
      return DATA.postQuests[stage];
    },

    /* ---------- 掉落结算 ----------
       rollDrops(enemyDef, rng)：按 drops 表逐项概率判定，rng 为返回 [0,1) 的随机函数（默认 Math.random）；
       返回 { items: {id:count}, gear: {id:count}, gold: number }，未命中的条目不计入。
       settleFixedReward(enemyDef)：Boss 固定奖励，必定入账；结构同上。
       结算只返回增量，不直接改 state；由 battle.js 负责写入背包 / 金钱，保证主线 flag 与赏金记录不受影响。 */
    rollDrops: function (enemyDef, rng) {
      const rand = rng || Math.random;
      const out = { items: {}, gear: {}, gold: 0 };
      if (!enemyDef || !Array.isArray(enemyDef.drops)) return out;
      enemyDef.drops.forEach(function (drop) {
        if (!drop || !(rand() < drop.rate)) return;
        if (drop.type === 'item' && DATA.items[drop.id]) {
          out.items[drop.id] = (out.items[drop.id] || 0) + (drop.amount || 1);
        } else if (drop.type === 'gear' && DATA.gear[drop.id]) {
          out.gear[drop.id] = (out.gear[drop.id] || 0) + (drop.amount || 1);
        } else if (drop.type === 'gold') {
          out.gold += (drop.amount || 0);
        }
      });
      return out;
    },
    settleFixedReward: function (enemyDef) {
      const out = { items: {}, gear: {}, gold: 0 };
      if (!enemyDef || !enemyDef.fixedReward) return out;
      const fr = enemyDef.fixedReward;
      if (fr.items) Object.keys(fr.items).forEach(function (id) {
        if (DATA.items[id]) out.items[id] = (out.items[id] || 0) + fr.items[id];
      });
      if (fr.gear) Object.keys(fr.gear).forEach(function (id) {
        if (DATA.gear[id]) out.gear[id] = (out.gear[id] || 0) + fr.gear[id];
      });
      out.gold = fr.gold || 0;
      return out;
    }
  };

  global.GAME_DATA = DATA;
})(window);
