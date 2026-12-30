/* battle.js — 回合制战斗：攻击 / 技能 / 防御 / 道具 / 逃跑；战车参战（装甲优先吸收伤害，主炮 + 副炮攻击） */
(function (global) {
  'use strict';

  const Battle = {
    active: false,
    state: null,
    enemies: [],
    phase: 'menu',          // menu | player | enemy | ending
    menuIndex: 0,
    itemOpen: false,
    log: [],
    queue: [],
    timer: 0,
    buttons: [],
    onEnd: null,
    result: null,
    elapsed: 0,
    // 战斗内临时状态（不写入存档）
    guarding: {},           // { memberKey: true } 本回合防御标记
    ready: {},              // { memberKey: { bonusAtk, bonusAcc, bonusCrit } } 防御待命一次性增益
    cooldowns: {},          // { skillId: 剩余冷却回合数 }
    status: {},             // { memberKey: { poison, paralyze, defDown: turns } } 战斗内临时异常（不落盘）
    tanks: [],              // 本次战斗出战战车实例（编队内、未损坏）；后备车不在此列
    skillOpen: false,       // 技能子菜单展开标记（战斗临时，不落盘）
    skillIndex: 0,
    round: 0
  };

  const MENU = ["攻击", "技能", "防御", "道具", "逃跑"];

  function rnd(min, max) { return min + Math.random() * (max - min); }

  function pushLog(line) {
    Battle.log.push(line);
    if (Battle.log.length > 3) Battle.log.shift();
  }

  function memberKey(m) {
    if (m === Battle.state.hunter) return 'hunter';
    if (m === Battle.state.dog) return 'dog';
    if (m.isTank) return m._battleKey || 'tank';
    return m.name;
  }

  function unitByKey(key) {
    if (key === 'hunter') return Battle.state.hunter;
    if (key === 'dog') return Battle.state.dog;
    if (key === 'tank') return Battle.state.tank;
    if (Battle.tanks && key.indexOf('tank') === 0) {
      const idx = parseInt(key.slice(4), 10) - 1;
      if (idx >= 0 && Battle.tanks[idx]) return Battle.tanks[idx];
    }
    return null;
  }

  function statusOf(unit) {
    if (!unit) return null;
    return Battle.status[memberKey(unit)] || null;
  }

  function hasStatus(unit, kind) {
    const st = statusOf(unit);
    return !!(st && st[kind] > 0);
  }

  function isParalyzed(unit) { return hasStatus(unit, 'paralyze'); }

  // 状态只挂步行队员；战车由装甲优先承伤，不附加异常
  function applyStatus(unit, kind, turns) {
    if (!unit || unit.isTank) return;
    const cfg = global.GAME_DATA.statusEffects[kind];
    const t = Math.max(1, turns || (cfg && cfg.turns) || 1);
    const key = memberKey(unit);
    Battle.status[key] = Battle.status[key] || {};
    Battle.status[key][kind] = t;
  }

  // 出战编队内的战车：损坏战车不参战；后备车（不在 formation 中）不进入战斗队伍
  function tankUnits() {
    const st = Battle.state;
    const idx = Array.isArray(st.formation) ? st.formation : [st.activeTank];
    return idx.map(function (i) { return st.tanks[i]; }).filter(function (t) {
      return t && !t.broken && t.hp > 0;
    });
  }

  // 装配一辆战车的武器动作：主炮 / SE 备弹耗尽时该槽位跳过并给出反馈，不影响其他槽位；副炮机枪不耗弹
  function pushTankActions(t, acts, off, target) {
    const mainId = t.weapons.main;
    if (mainId) {
      if ((t.ammo && t.ammo.main > 0)) {
        acts.push({ type: 'tankAttack', actor: t, weaponId: mainId, slot: 'main', target: target, delay: 0.55 + off });
      } else {
        pushLog(t.name + " 的主炮弹药耗尽，本回合无法炮击。");
      }
    }
    const subId = t.weapons.sub;
    if (subId) acts.push({ type: 'tankAttack', actor: t, weaponId: subId, slot: 'sub', target: target, delay: 0.8 + off });
    const seId = t.weapons.se;
    if (seId) {
      const seUsesOk = (t.seUses || 0) > 0;
      const ammoOk = (t.ammo && t.ammo.se > 0);
      if (seUsesOk && ammoOk) {
        acts.push({ type: 'tankAttack', actor: t, weaponId: seId, slot: 'se', target: target, delay: 1.0 + off });
      } else if (!ammoOk) {
        pushLog(t.name + " 的 SE 导弹弹药耗尽，本回合无法发射。");
      } else {
        pushLog(t.name + " 的 SE 备弹次数已耗尽。");
      }
    }
  }

  function tankUnit() {
    const units = tankUnits();
    return units.length ? units[0] : null;
  }

  function aliveParty() {
    const arr = [Battle.state.hunter, Battle.state.dog].filter(function (m) { return m.hp > 0; });
    tankUnits().forEach(function (t) { arr.push(t); });
    return arr;
  }
  function aliveEnemies() { return Battle.enemies.filter(function (e) { return e.hp > 0; }); }

  /* ---------- 敌方集火 AI ----------
     目标评分：HP 比例越低越优先；步行（非战车）的暴露角色优先于战车上的目标；
     同一回合所有敌人选择同一个集中目标，目标倒下后才重新选择。逻辑集中在 pickFocusTarget，便于测试。 */
  function targetScore(u) {
    const ratio = u.maxHp ? u.hp / u.maxHp : (u.hp > 0 ? 1 : 0);
    let score = (1 - ratio) * 2;          // 残血目标优先级高
    if (u.isTank) score -= 0.6;           // 战车有装甲兜底，后排优先级略低
    else score += 0.4;                     // 步行暴露角色优先
    return score;
  }

  function pickFocusTarget(party) {
    const alive = (party || []).filter(function (u) { return u && u.hp > 0; });
    if (!alive.length) return null;
    return alive.slice().sort(function (a, b) { return targetScore(b) - targetScore(a); })[0];
  }

  /* ---------- 猎犬目标 AI ----------
     评分权重取自 data.js dogAI：lowHpWeight × (1 - HP 比例) 残血优先；
     coopWeight 对猎人当前攻击目标额外加分，配合补刀；其余存活敌人按评分排序。
     猎犬只入队普攻动作，不使用猎人技能。 */
  function dogTargetScore(foe, hunterTarget, cfg) {
    const ratio = foe.maxHp ? foe.hp / foe.maxHp : (foe.hp > 0 ? 1 : 0);
    let score = cfg.lowHpWeight * (1 - ratio);
    if (hunterTarget && foe === hunterTarget) score += cfg.coopWeight;
    return score;
  }

  function pickDogTarget(hunterTarget) {
    const foes = aliveEnemies();
    if (!foes.length) return null;
    const cfg = global.GAME_DATA.dogAI;
    return foes.slice().sort(function (a, b) { return dogTargetScore(b, hunterTarget, cfg) - dogTargetScore(a, hunterTarget, cfg); })[0];
  }

  function start(state, enemyIds, onEnd) {
    Battle.state = state;
    Battle.onEnd = onEnd;
    Battle.enemies = enemyIds.map(function (id) {
      const def = global.GAME_DATA.enemies[id];
      return { enemyDef: def, id: id, sprite: def.sprite, name: def.name,
        hp: def.hp, maxHp: def.hp, atk: def.atk, def: def.def,
        flash: 0, shake: 0, isEnemy: true };
    });
    // 出战战车运行时标记（不写入存档的临时字段）：编队内未损坏战车进入战斗；后备车保持原样不参战
    Battle.tanks = tankUnits();
    Battle.tanks.forEach(function (t, i) {
      t.isTank = true;
      t._battleKey = i === 0 ? 'tank' : 'tank' + (i + 1);
      t._inBattle = true;
      t.flash = 0; t.shake = 0;
      // SE 备弹次数为战斗运行时状态，战斗开始按改装派生重置；备弹记录与当前武器核对同步
      t.seUses = global.GAME_DATA.tankSeUses(t);
      global.GAME_DATA.syncTankAmmo(t);
    });
    Battle.phase = 'menu';
    Battle.menuIndex = 0;
    Battle.itemOpen = false;
    Battle.skillOpen = false;
    Battle.skillIndex = 0;
    Battle.log = [];
    Battle.queue = [];
    Battle.timer = 0;
    Battle.result = null;
    Battle.elapsed = 0;
    Battle.guarding = {};
    Battle.ready = {};
    Battle.cooldowns = {};
    Battle.status = {};
    Battle.round = 0;
    Battle.active = true;
    pushLog("遭遇 " + Battle.enemies.map(function (e) { return e.name; }).join("、") + "！");
    if (global.Sound) Sound.battleStart();
  }

  /* ---------- 攻防派生 ---------- */

  function effAtk(a) {
    if (a.isTank) {
      const tw = global.GAME_DATA.tankWeapons[a._weaponId];
      return tw ? tw.atk : 8;
    }
    if (a.isEnemy) return a.atk;
    let atk = global.GAME_DATA.memberAtk(a);
    // 猎人已解锁技能的被动攻击加成；猎犬与战车不享受
    if (a === Battle.state.hunter) {
      const pv = global.GAME_DATA.skillPassive(Battle.state.hunter.level);
      atk += pv.bonusAtk;
    }
    return atk;
  }
  function effDef(d) {
    if (d.isTank) return 0;
    if (d.isEnemy) return d.def;
    let def = global.GAME_DATA.memberDef(d);
    // 破损（减防）异常：防御临时下降，降幅取自 data.js 状态配置
    const st = Battle.status[memberKey(d)];
    const drop = global.GAME_DATA.statusEffects.defDown.defDrop;
    if (st && st.defDown > 0) def = Math.max(0, def - drop);
    return def;
  }

  function damage(attacker, defender, defenderIsEnemy, action) {
    const act = action || {};
    const bonus = act.bonusAtk || 0;
    // 待命命中稳定值：折算为小幅固定攻击，与战车火控命中加成口径一致
    const accStable = (act.bonusAcc || 0) * 0.5;
    const raw = (effAtk(attacker) + bonus + accStable) - effDef(defender) / 2 + rnd(-1.5, 1.5);
    let d = Math.max(1, Math.round(raw));
    // 待命暴击：仅玩家步行队员携带待命增益时按加成暴击率结算；基础攻击 / 敌方攻击不暴击
    const critMult = act.critMult || global.GAME_DATA.defenseReady.critMult;
    const critBonus = act.bonusCrit || 0;
    const crit = attacker && !attacker.isEnemy && !attacker.isTank && critBonus > 0 && Math.random() < critBonus;
    if (crit) d = Math.max(1, Math.round(d * critMult));
    // 防御指令：本回合受到伤害减免 50%
    const dKey = memberKey(defender);
    if (Battle.guarding[dKey] && !defender.isEnemy) d = Math.max(1, Math.floor(d / 2));
    defender.hp = Math.max(0, defender.hp - d);
    defender.flash = 0.28;
    defender.shake = 0.22;
    const verb = act.verb || "攻击";
    pushLog(attacker.name + " " + verb + (crit ? "（暴击）" : "") + "，造成 " + d + " 点伤害！");
    if (global.Sound) Sound.hit();
    return d;
  }

  // 取出并消耗单位的待命增益；已消耗返回 null，保证增益一次性生效、不重复叠加
  function consumeReady(actor) {
    if (!actor) return null;
    const key = memberKey(actor);
    const b = Battle.ready[key];
    if (b) delete Battle.ready[key];
    return b || null;
  }

  // 战车受击：先判定闪避（火控 C 装置闪避加成）；未闪避时伤害先扣装甲片，溢出部分再扣 HP
  function damageTank(foe, tank, action) {
    const DATA = global.GAME_DATA;
    const act = action || global.GAME_DATA.enemyActions.normal;
    const dodge = DATA.tankDodgeBonus(tank);
    const dodgeChance = dodge * 0.03;
    if (Math.random() < dodgeChance) {
      pushLog(tank.name + " 规避了来袭攻击！");
      tank.flash = 0.28;
      tank.shake = 0.12;
      return;
    }
    const raw = foe.atk + (act.bonusAtk || 0) - 1 + rnd(-1.5, 1.5);
    let d = Math.max(1, Math.round(raw));
    const absorbed = Math.min(tank.armor, d);
    tank.armor -= absorbed;
    d -= absorbed;
    if (absorbed > 0) {
      pushLog(tank.name + " 装甲格挡了 " + absorbed + " 点伤害。");
      if (global.Sound) Sound.armor();
    }
    if (d > 0) {
      tank.hp = Math.max(0, tank.hp - d);
      pushLog("装甲被击穿，HP 损失 " + d + " 点！");
    }
    tank.flash = 0.28;
    tank.shake = 0.22;
    if (tank.hp <= 0) destroyTank(tank);
  }

  function destroyTank(tank) {
    tank.broken = true;
    tank.aboard = false;
    pushLog("战车被击毁，猎人被迫下车！");
  }

  function enqueue(actions) { Battle.queue = actions; Battle.timer = 0; }

  function commandAttack() {
    const foes = aliveEnemies();
    if (!foes.length) return;
    const target = foes[0];
    const acts = [];
    const h = Battle.state.hunter, d = Battle.state.dog;
    if (h.hp > 0 && isParalyzed(h)) pushLog(h.name + " 全身麻痹，无法行动！");
    if (h.hp > 0 && !isParalyzed(h)) acts.push({ type: 'attack', actor: h, target: target, delay: 0.35 });
    tankUnits().forEach(function (t, ti) {
      pushTankActions(t, acts, ti * 0.2, target);
    });
    if (d.hp > 0 && isParalyzed(d)) pushLog(d.name + " 全身麻痹，无法行动！");
    if (d.hp > 0 && !isParalyzed(d)) acts.push({ type: 'attack', actor: d, target: pickDogTarget(target), delay: 1.05 });
    Battle.phase = 'player';
    enqueue(acts);
  }

  /* ---------- 技能 ---------- */
  function skillUsable(skillId) {
    const DATA = global.GAME_DATA;
    const sk = DATA.skills[skillId];
    if (!sk) return false;
    const h = Battle.state.hunter;
    if (sk.owner === 'hunter' && h.hp <= 0) return false;
    if (h.level < sk.minLevel) return false;
    if ((Battle.cooldowns[skillId] || 0) > 0) return false;
    return true;
  }

  // 技能锁定原因：返回 null 表示可用；否则为菜单展示的锁定 / 冷却说明
  function skillLockReason(skillId) {
    const DATA = global.GAME_DATA;
    const sk = DATA.skills[skillId];
    if (!sk) return "未知技能";
    const h = Battle.state.hunter;
    if (sk.owner === 'hunter' && h.hp <= 0) return "无法行动";
    if (h.level < sk.minLevel) return "Lv." + sk.minLevel + " 解锁";
    if ((Battle.cooldowns[skillId] || 0) > 0) return "冷却中";
    return null;
  }

  // 按技能定义顺序返回当前第一个可用技能 id；无可用返回 null
  function pickUsableSkill() {
    const DATA = global.GAME_DATA;
    const ids = Object.keys(DATA.skills);
    for (let i = 0; i < ids.length; i++) {
      if (skillUsable(ids[i])) return ids[i];
    }
    return null;
  }

  // 打开技能子菜单；无任何可用技能时提示锁定 / 冷却原因并保持主菜单
  function openSkillMenu() {
    const DATA = global.GAME_DATA;
    const ids = Object.keys(DATA.skills);
    if (!ids.some(skillUsable)) {
      const h = Battle.state.hunter;
      const lockedId = ids.find(function (id) { return DATA.skills[id].owner === 'hunter'; });
      const locked = lockedId ? DATA.skills[lockedId] : null;
      if (locked) {
        if (h.level < locked.minLevel) pushLog("等级不足，尚未解锁「" + locked.name + "」。");
        else pushLog("「" + locked.name + "」冷却中，暂无法使用。");
      } else {
        pushLog("当前无法使用技能。");
      }
      return;
    }
    Battle.skillIndex = 0;
    Battle.skillOpen = true;
  }

  function commandSkill(skillId) {
    const DATA = global.GAME_DATA;
    const foes = aliveEnemies();
    if (!foes.length) return;
    const h = Battle.state.hunter;
    const skId = (skillId && skillUsable(skillId)) ? skillId : pickUsableSkill();
    const sk = skId ? DATA.skills[skId] : null;
    if (!sk) {
      const lockedId = Object.keys(DATA.skills).find(function (id) { return DATA.skills[id].owner === 'hunter'; });
      const locked = lockedId ? DATA.skills[lockedId] : null;
      if (locked) {
        if (locked.owner === 'hunter' && h.level < locked.minLevel) pushLog("等级不足，尚未解锁「" + locked.name + "」。");
        else pushLog("「" + locked.name + "」冷却中，暂无法使用。");
      } else {
        pushLog("当前无法使用技能。");
      }
      return;
    }
    const target = foes[0];
    const acts = [];
    if (isParalyzed(h)) {
      pushLog(h.name + " 全身麻痹，无法使用技能！");
    } else if (sk.effect === 'heal') {
      const walkers = aliveParty().filter(function (m) { return !m.isTank; });
      const healTarget = walkers.slice().sort(function (a, b) { return a.hp / a.maxHp - b.hp / b.maxHp; })[0];
      if (!healTarget) { pushLog("没有可急救的步行队员。"); return; }
      acts.push({ type: 'skillHeal', actor: h, target: healTarget, skillId: skId, delay: 0.35 });
    } else {
      acts.push({ type: 'skill', actor: h, target: target, skillId: skId, delay: 0.35 });
    }
    // 战车与猎犬照常普通攻击
    const d = Battle.state.dog;
    tankUnits().forEach(function (t, ti) {
      pushTankActions(t, acts, ti * 0.2, target);
    });
    if (d.hp > 0 && isParalyzed(d)) pushLog(d.name + " 全身麻痹，无法行动！");
    if (d.hp > 0 && !isParalyzed(d)) acts.push({ type: 'attack', actor: d, target: pickDogTarget(target), delay: 1.05 });
    Battle.cooldowns[skId] = sk.cooldown;
    Battle.phase = 'player';
    enqueue(acts);
  }

  function skillAttack(a) {
    const DATA = global.GAME_DATA;
    const sk = DATA.skills[a.skillId];
    if (!sk) return;
    // 待命增益在技能行动结算时一次性消耗（治疗技能同样消耗，避免增益滞留）
    const ready = consumeReady(a.actor);
    if (sk.effect === 'heal') {
      const target = a.target;
      const heal = Math.min(sk.heal, Math.max(0, target.maxHp - target.hp));
      target.hp += heal;
      pushLog(a.actor.name + " 使出「" + sk.name + "」，" + target.name + " 恢复 " + heal + " HP。");
      if (global.Sound) Sound.heal();
      return;
    }
    const cfg = DATA.defenseReady;
    const act = {
      bonusAtk: sk.bonusAtk + (ready ? ready.bonusAtk : 0),
      bonusAcc: ready ? ready.bonusAcc : 0,
      bonusCrit: ready ? ready.bonusCrit : 0,
      critMult: cfg.critMult,
      verb: "使出「" + sk.name + "」"
    };
    if (sk.target === 'all') {
      aliveEnemies().forEach(function (foe) {
        damage(a.actor, foe, true, act);
      });
    } else {
      damage(a.actor, a.target, true, act);
    }
  }

  /* ---------- 防御 ---------- */
  function commandDefend() {
    const cfg = global.GAME_DATA.defenseReady;
    const h = Battle.state.hunter, d = Battle.state.dog, t = Battle.state.tank;
    const defenders = [h, d].filter(function (m) { return m && m.hp > 0; });
    if (t.aboard && !t.broken) defenders.push(t);
    defenders.forEach(function (m) {
      const key = memberKey(m);
      Battle.guarding[key] = true;
      // 待命增益一次性挂载；已存在则不覆盖、不重复叠加
      if (!Battle.ready[key]) {
        Battle.ready[key] = { bonusAtk: cfg.bonusAtk, bonusAcc: cfg.bonusAcc, bonusCrit: cfg.bonusCrit };
      }
    });
    pushLog("队伍摆出防御姿态，本回合受伤减轻，下次攻击获得待命加成。");
    Battle.phase = 'enemy';
    enqueue([]);
    scheduleEnemyTurn();
  }

  function tankAttack(a) {
    const DATA = global.GAME_DATA;
    const tw = DATA.tankWeapons[a.weaponId];
    a.actor._weaponId = a.weaponId;
    // 待命增益在战车武器攻击结算时一次性消耗
    const ready = consumeReady(a.actor);
    // 火控 C 装置：命中加成折算为小幅固定攻击稳定值；暴击率 = 基础 5% + 改装暴击百分点 + 待命暴击率
    const acc = DATA.tankAccuracy(a.actor) + (ready ? ready.bonusAcc : 0);
    const critBonus = DATA.tankCritBonus(a.actor);
    const raw = tw.atk + (ready ? ready.bonusAtk : 0) - effDef(a.target) / 2 + acc * 0.5 + rnd(-1.5, 1.5);
    let d = Math.max(1, Math.round(raw));
    const crit = Math.random() < (0.05 + critBonus / 100 + (ready ? ready.bonusCrit : 0));
    if (crit) d = Math.max(1, Math.round(d * DATA.defenseReady.critMult));
    a.target.hp = Math.max(0, a.target.hp - d);
    a.target.flash = 0.28;
    a.target.shake = 0.22;
    const verb = a.slot === 'main' ? "主炮炮击" : (a.slot === 'se' ? "导弹轰击" : "机枪扫射");
    pushLog(a.actor.name + " " + verb + (crit ? "（暴击）" : "") + "，造成 " + d + " 点伤害！");
    // 主炮 / SE 每次攻击消耗一发备弹（持久化到战车实例）；副炮机枪连发不耗弹
    if (a.slot === 'main' && a.actor.ammo) {
      a.actor.ammo.main = Math.max(0, (a.actor.ammo.main || 0) - 1);
    }
    if (a.slot === 'se') {
      a.actor.seUses = Math.max(0, (a.actor.seUses || 0) - 1);
      if (a.actor.ammo) a.actor.ammo.se = Math.max(0, (a.actor.ammo.se || 0) - 1);
      if (a.actor.seUses <= 0) pushLog(a.actor.name + " 的 SE 备弹已耗尽。");
    }
    if (global.Sound) Sound.cannon();
  }

  function usableItemKeys() {
    const items = Battle.state.items;
    return Object.keys(items).filter(function (k) { return items[k] > 0 && global.GAME_DATA.items[k]; });
  }

  // 为消耗品选择目标：战车类道具取当前出战战车；回血取最残步行队员；解异常取处于异常的步行队员
  function pickItemTarget(def) {
    if (def.target === 'tank') return tankUnit();
    const walkers = aliveParty().filter(function (m) { return !m.isTank; });
    if (def.effect === 'cure') {
      const afflicted = walkers.find(function (m) {
        const st = Battle.status[memberKey(m)];
        return st && (st.poison > 0 || st.paralyze > 0 || st.defDown > 0);
      });
      return afflicted || walkers[0] || null;
    }
    return walkers.slice().sort(function (a, b) { return a.hp / a.maxHp - b.hp / b.maxHp; })[0] || null;
  }

  function commandItem(itemId) {
    const st = Battle.state, items = st.items;
    const keys = usableItemKeys();
    if (!keys.length) { pushLog("没有可用道具了。"); return; }
    // 未指定道具时取第一件；指定道具库存不足则回落第一件
    const chosen = (itemId && items[itemId] > 0) ? itemId : keys[0];
    const def = global.GAME_DATA.items[chosen];
    if (!def) { pushLog("无效道具。"); return; }
    const target = pickItemTarget(def);
    const ctx = { status: Battle.status, unitKey: target ? memberKey(target) : null };
    const res = global.GAME_DATA.applyConsumable(st, chosen, target, ctx);
    if (!res.ok) { pushLog(res.message); return; }
    items[chosen] -= 1;
    if (items[chosen] <= 0) delete items[chosen];
    pushLog(res.message);
    if (global.Sound) Sound.heal();
    Battle.itemOpen = false;
    Battle.phase = 'enemy';
    enqueue([]);
    scheduleEnemyTurn();
  }

  function commandFlee() {
    if (Math.random() < 0.7) {
      Battle.result = { outcome: 'flee' };
      Battle.phase = 'ending';
      Battle.timer = 0.6;
      pushLog("成功脱离战斗。");
      if (global.Sound) Sound.flee();
    } else {
      pushLog("逃跑失败！");
      Battle.phase = 'enemy';
      scheduleEnemyTurn();
    }
  }

  function pickEnemyAction(foe) {
    const DATA = global.GAME_DATA;
    let kinds = foe && foe.enemyDef && foe.enemyDef.actions;
    if (!Array.isArray(kinds) || !kinds.length) kinds = DATA.defaultEnemyActions;
    const table = kinds.map(function (k) { return DATA.enemyActions[k]; }).filter(Boolean);
    if (!table.length) return DATA.enemyActions.normal;
    const total = table.reduce(function (s, a) { return s + a.weight; }, 0);
    let roll = Math.random() * total;
    for (let i = 0; i < table.length; i++) {
      roll -= table[i].weight;
      if (roll <= 0) return table[i];
    }
    return table[0];
  }

  function scheduleEnemyTurn() {
    const foes = aliveEnemies();
    const focus = pickFocusTarget(aliveParty());
    const acts = [];
    foes.forEach(function (foe, i) {
      const target = (focus && focus.hp > 0) ? focus : pickFocusTarget(aliveParty());
      const action = pickEnemyAction(foe);
      acts.push({ type: 'enemyAttack', actor: foe, target: target, action: action, delay: 0.4 + i * 0.6 });
    });
    enqueue(acts);
  }

  function enemyAttack(foe, target, action) {
    Battle.segmentCount = 0;
    if (!target || target.hp <= 0) target = pickFocusTarget(aliveParty());
    if (!target) return;
    const act = action || global.GAME_DATA.enemyActions.normal;
    const hits = act.hits || 1;
    // 多段命中：每段复用既有 damage / damageTank 结算；目标倒下后按集火 AI 重新选择
    for (let i = 0; i < hits; i++) {
      Battle.segmentCount += 1;
      if (!target || target.hp <= 0) target = pickFocusTarget(aliveParty());
      if (!target) break;
      if (target.isTank) damageTank(foe, target, act);
      else damage(foe, target, false, { bonusAtk: act.bonusAtk, verb: act.name });
    }
    // 动作附带异常：按概率给存活步行目标附加；战车不附加状态
    if (act.status && target && !target.isTank && target.hp > 0) {
      if (Math.random() < act.status.chance) applyStatus(target, act.status.kind, act.status.turns);
    }
  }

  function checkEnd() {
    if (!aliveEnemies().length) {
      finishWin();
      return true;
    }
    const walkers = [Battle.state.hunter, Battle.state.dog].filter(function (m) { return m.hp > 0; });
    if (!walkers.length) {
      Battle.result = { outcome: 'lose' };
      Battle.phase = 'ending';
      Battle.timer = 0.8;
      pushLog("小队倒下了……");
      return true;
    }
    return false;
  }

  function finishWin() {
    const st = Battle.state;
    let xp = 0, gold = 0;
    Battle.enemies.forEach(function (e) { xp += e.enemyDef.xp; gold += e.enemyDef.gold; });
    const upsH = global.GAME_DATA.xpFor(st.hunter, xp);
    const upsD = global.GAME_DATA.xpFor(st.dog, Math.floor(xp / 2));
    st.hunter.money += gold;
    st.kills += Battle.enemies.length;
    const boss = Battle.enemies.some(function (e) { return e.enemyDef.boss; });
    if (boss) st.flags.bossDefeated = true;
    // 赏金首击败记录写入存档
    if (!st.bounties || typeof st.bounties !== 'object') st.bounties = {};
    Battle.enemies.forEach(function (e) {
      if (e.enemyDef.bounty) st.bounties[e.id] = true;
    });

    /* ---------- 掉落结算：概率掉落入背包；赏金首固定奖励待城镇领取，不直接入背包 ----------
       只写 items / gear / money，不触碰 flags、bounties、kills 与任务阶段。 */
    const loot = { items: {}, gear: {}, gold: 0 };
    const pendingBounties = [];
    Battle.enemies.forEach(function (e) {
      let drop = null;
      if (e.enemyDef.bounty) {
        // 赏金首：战斗结算只记录击败状态，奖励由 World.claimBounty 在城镇 / NPC 处领取
        pendingBounties.push(e.id);
      } else if (e.enemyDef.fixedReward) {
        drop = global.GAME_DATA.settleFixedReward(e.enemyDef);
      } else {
        drop = global.GAME_DATA.rollDrops(e.enemyDef);
      }
      if (!drop) return;
      Object.keys(drop.items).forEach(function (id) {
        loot.items[id] = (loot.items[id] || 0) + drop.items[id];
        st.items[id] = (st.items[id] || 0) + drop.items[id];
      });
      Object.keys(drop.gear).forEach(function (id) {
        loot.gear[id] = (loot.gear[id] || 0) + drop.gear[id];
        st.gear[id] = (st.gear[id] || 0) + drop.gear[id];
      });
      loot.gold += drop.gold;
    });
    st.hunter.money += loot.gold;

    Battle.result = {
      outcome: 'win', xp: xp, gold: gold, upsH: upsH, upsD: upsD,
      boss: boss, bounties: Object.keys(st.bounties), pendingBounties: pendingBounties, loot: loot,
      enemyIds: Battle.enemies.map(function (e) { return e.id; })
    };
    Battle.phase = 'ending';
    Battle.timer = 0.9;
    const DATA = global.GAME_DATA;
    const lootLines = [];
    Object.keys(loot.items).forEach(function (id) {
      lootLines.push("[" + DATA.rarityName('item', id) + "] " + DATA.items[id].name + "×" + loot.items[id]);
    });
    Object.keys(loot.gear).forEach(function (id) {
      lootLines.push("[" + DATA.rarityName('gear', id) + "] " + DATA.gear[id].name + "×" + loot.gear[id]);
    });
    if (loot.gold > 0) lootLines.push(loot.gold + " G");
    pushLog("战斗胜利！获得 " + xp + " 经验、" + gold + " G。");
    if (lootLines.length) pushLog("战利品：" + lootLines.join("、") + "。");
    if (global.Sound) Sound.victory();
  }

  function endRound() {
    const DATA = global.GAME_DATA;
    // 回合结束：清除本回合防御标记；冷却与异常回合数递减
    Battle.guarding = {};
    Object.keys(Battle.cooldowns).forEach(function (k) {
      if (Battle.cooldowns[k] > 0) Battle.cooldowns[k] -= 1;
    });
    // 中毒结算：回合结束损失少量 HP（固定扣血，不经过防御减免 / 装甲承伤），先扣血再递减回合
    Object.keys(Battle.status).forEach(function (key) {
      const st = Battle.status[key];
      if (st.poison > 0) {
        const unit = unitByKey(key);
        const cfg = DATA.statusEffects.poison;
        if (unit && unit.hp > 0) {
          const loss = Math.max(1, cfg.hpPerTurn);
          unit.hp = Math.max(0, unit.hp - loss);
          pushLog(unit.name + " 受到中毒侵蚀，损失 " + loss + " HP。");
        }
      }
    });
    // 异常回合数递减；三类状态全部归零后移除记录
    Object.keys(Battle.status).forEach(function (key) {
      const st = Battle.status[key];
      ['poison', 'paralyze', 'defDown'].forEach(function (kind) {
        if ((st[kind] || 0) > 0) st[kind] -= 1;
      });
      if ((st.poison || 0) <= 0 && (st.paralyze || 0) <= 0 && (st.defDown || 0) <= 0) delete Battle.status[key];
    });
    Battle.round += 1;
    // 中毒可能击倒步行队员：结算结束后检查战斗是否结束
    checkEnd();
  }

  function update(dt) {
    if (!Battle.active) return;
    Battle.elapsed += dt;
    Battle.enemies.forEach(function (e) {
      if (e.flash > 0) e.flash -= dt;
      if (e.shake > 0) e.shake -= dt;
    });
    Battle.tanks.forEach(function (t) {
      if (t) { if (t.flash > 0) t.flash -= dt; if (t.shake > 0) t.shake -= dt; }
    });

    if (Battle.phase === 'ending') {
      Battle.timer -= dt;
      if (Battle.timer <= 0 && Battle.onEnd) {
        const r = Battle.result;
        Battle.active = false;
        Battle.onEnd(r);
      }
      return;
    }

    if (Battle.queue.length) {
      Battle.timer -= dt;
      const head = Battle.queue[0];
      if (Battle.timer <= 0) {
        if (head.type === 'attack') {
          const ready = consumeReady(head.actor);
          damage(head.actor, head.target, true, ready ? {
            bonusAtk: ready.bonusAtk, bonusAcc: ready.bonusAcc,
            bonusCrit: ready.bonusCrit, critMult: global.GAME_DATA.defenseReady.critMult
          } : {});
        } else if (head.type === 'skill' || head.type === 'skillHeal') {
          skillAttack(head);
        } else if (head.type === 'tankAttack') {
          tankAttack(head);
        } else if (head.type === 'enemyAttack') {
          enemyAttack(head.actor, head.target, head.action);
        }
        Battle.queue.shift();
        if (checkEnd()) return;
        if (Battle.queue.length) Battle.timer = Battle.queue[0].delay;
        else if (Battle.phase === 'player') {
          Battle.phase = 'enemy';
          scheduleEnemyTurn();
        } else if (Battle.phase === 'enemy') {
          endRound();
          Battle.phase = 'menu';
          Battle.itemOpen = false;
        }
      }
      return;
    }
  }

  function uiSound(name) { if (global.Sound && global.Sound[name]) global.Sound[name](); }

  function handleKey(key) {
    if (!Battle.active || Battle.phase !== 'menu') return;
    if (Battle.skillOpen) {
      const ids = Object.keys(global.GAME_DATA.skills);
      if (key === 'Escape') { uiSound('cancel'); Battle.skillOpen = false; return; }
      if (key === 'ArrowUp' || key === 'KeyW') { Battle.skillIndex = (Battle.skillIndex + ids.length - 1) % ids.length; uiSound('cursor'); return; }
      if (key === 'ArrowDown' || key === 'KeyS') { Battle.skillIndex = (Battle.skillIndex + 1) % ids.length; uiSound('cursor'); return; }
      if (key === 'Enter' || key === ' ') {
        const id = ids[Battle.skillIndex];
        if (skillUsable(id)) { Battle.skillOpen = false; uiSound('confirm'); commandSkill(id); }
        else pushLog("「" + global.GAME_DATA.skills[id].name + "」" + (skillLockReason(id) || "暂不可用") + "。");
      }
      return;
    }
    if (Battle.itemOpen) {
      if (key === 'Escape') { uiSound('cancel'); Battle.itemOpen = false; return; }
      if (key === 'Enter' || key === ' ') { uiSound('confirm'); commandItem(); }
      return;
    }
    if (key === 'ArrowUp' || key === 'KeyW') { Battle.menuIndex = (Battle.menuIndex + MENU.length - 1) % MENU.length; uiSound('cursor'); }
    else if (key === 'ArrowDown' || key === 'KeyS') { Battle.menuIndex = (Battle.menuIndex + 1) % MENU.length; uiSound('cursor'); }
    else if (key === 'Enter' || key === ' ') {
      const c = MENU[Battle.menuIndex];
      uiSound('confirm');
      if (c === '攻击') commandAttack();
      else if (c === '技能') openSkillMenu();
      else if (c === '防御') commandDefend();
      else if (c === '道具') {
        const keys = usableItemKeys();
        if (keys.length) Battle.itemOpen = true; else { pushLog("没有可用道具了。"); uiSound('error'); }
      }
      else commandFlee();
    }
  }

  function click(x, y) {
    if (!Battle.active || Battle.phase !== 'menu') return;
    const pad = (global.Input && global.Input.TAP_PAD) || 0;
    const inRect = (global.Input && global.Input.inRect) || function (r, px, py) {
      return px >= r[0] && px <= r[0] + r[2] && py >= r[1] && py <= r[1] + r[3];
    };
    for (const b of Battle.buttons) {
      if (inRect(b.rect, x, y, pad)) {
        b.action();
        return;
      }
    }
  }

  /* ---------- 渲染 ---------- */

  function themeBg(ctx, theme) {
    const g = ctx.createLinearGradient(0, 0, 0, 216);
    if (theme === 'dungeon') {
      g.addColorStop(0, '#222b30'); g.addColorStop(1, '#1b1f20');
    } else {
      g.addColorStop(0, '#3d3423'); g.addColorStop(1, '#2b2620');
    }
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 384, 216);
    // 地面
    ctx.fillStyle = theme === 'dungeon' ? '#2d3435' : '#5a4630';
    ctx.fillRect(0, 138, 384, 78);
    ctx.fillStyle = 'rgba(0,0,0,.18)';
    for (let i = 0; i < 8; i++) ctx.fillRect(i * 48, 138, 2, 78);
  }

  function bar(ctx, x, y, w, ratio, color) {
    ctx.fillStyle = '#1b1f20'; ctx.fillRect(x, y, w, 6);
    ctx.fillStyle = color; ctx.fillRect(x + 1, y + 1, (w - 2) * Math.max(0, Math.min(1, ratio)), 4);
  }

  function groundShadow(ctx, cx, cy, rx, ry, a) {
    if (global.Lighting && global.Lighting.groundShadow) {
      global.Lighting.groundShadow(ctx, cx, cy, rx, ry, a);
      return;
    }
    ctx.fillStyle = 'rgba(12,9,5,' + a + ')';
    ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
  }

  function render(ctx) {
    const st = Battle.state;
    const mapTheme = global.MAPS.get(st.map).theme;
    themeBg(ctx, mapTheme);
    // 统一光照层接入：战斗背景只应用主题环境光（点光源 / 炮击光照由第三轮注册）
    if (global.Lighting) {
      global.Lighting.beginFrame();
      global.Lighting.render(ctx, { theme: mapTheme, camX: 0, camY: 0, time: Battle.elapsed });
    }

    // 我方（描边精灵：基准图在描边画布内偏移 1px；投影按基座宽高匹配）
    const h = st.hunter, d = st.dog, t = st.tank;
    const hx = 64, hy = 104;
    if (t.aboard && !t.broken) {
      groundShadow(ctx, hx + 17, hy + 39, 35, 7, 0.20);
      groundShadow(ctx, hx + 17, hy + 39, 29, 5, 0.34);
      SPRITES.draw(ctx, SPRITES.get('tank'), hx - 16, hy - 5, 3, false);
    } else {
      groundShadow(ctx, hx + 18, hy + 40, 22, 6, 0.18);
      groundShadow(ctx, hx + 18, hy + 40, 17, 4, 0.34);
      SPRITES.draw(ctx, SPRITES.get('hunter'), hx - 3, hy - 3, 3, false);
    }
    if (d.hp > 0) {
      groundShadow(ctx, 34, hy + 42, 15, 5, 0.28);
      SPRITES.draw(ctx, SPRITES.get('dog'), 20, hy + 26, 2, false);
    }
    drawMemberPanel(ctx, h, 12, 12, 'left');
    if (d.hp > 0) drawMemberPanel(ctx, d, 12, 40, 'left');
    Battle.tanks.forEach(function (tk, i) { drawTankPanel(ctx, tk, 12, 68 + i * 28); });

    // 敌方
    Battle.enemies.forEach(function (e, i) {
      const scale = e.enemyDef.boss ? 4 : 3;
      const ex = 268 + i * 20, ey = 66;
      if (e.shake > 0) ctx.translate(rnd(-2, 2), 0);
      ctx.fillStyle = 'rgba(0,0,0,.35)';
      ctx.beginPath(); ctx.ellipse(ex + 20, ey + 42, 22, 6, 0, 0, Math.PI * 2); ctx.fill();
      const sprite = SPRITES.get(e.sprite);
      SPRITES.draw(ctx, sprite, ex, ey, scale, true);
      if (e.flash > 0 && sprite) {
        ctx.globalAlpha = 0.5; ctx.fillStyle = '#fff';
        ctx.fillRect(ex, ey, sprite.width * scale, sprite.height * scale);
        ctx.globalAlpha = 1;
      }
      ctx.translate(0, 0);
      ctx.fillStyle = '#e8dcc4'; ctx.font = '10px sans-serif';
      ctx.fillText(e.name, ex - 6, ey - 6);
      bar(ctx, ex - 6, ey - 2, 64, e.hp / e.maxHp, '#7fb7b8');
    });

    // 日志框
    ctx.fillStyle = 'rgba(27,31,32,.92)';
    ctx.fillRect(12, 150, 210, 56);
    ctx.strokeStyle = '#3d4647'; ctx.strokeRect(12, 150, 210, 56);
    ctx.fillStyle = '#e8dcc4'; ctx.font = '10px sans-serif';
    Battle.log.forEach(function (line, i) { ctx.fillText(line, 20, 166 + i * 14); });

    // 指令按钮
    Battle.buttons = [];
    const bx = 244, by = 146, bw = 128, bh = 18, gap = 5;
    const anySkill = Object.keys(global.GAME_DATA.skills).some(skillUsable);
    if (Battle.skillOpen) {
      const ids = Object.keys(global.GAME_DATA.skills);
      ids.forEach(function (id, i) {
        const sk = global.GAME_DATA.skills[id];
        const usable = skillUsable(id);
        const reason = skillLockReason(id);
        const rect = [bx, by + i * (bh + gap), bw, bh];
        const sel = i === Battle.skillIndex;
        ctx.fillStyle = sel ? '#c98d4b' : '#2d3435';
        ctx.fillRect(rect[0], rect[1], rect[2], rect[3]);
        ctx.strokeStyle = '#3d4647'; ctx.strokeRect(rect[0], rect[1], rect[2], rect[3]);
        ctx.fillStyle = usable ? (sel ? '#1b1f20' : '#e8dcc4') : '#6b6455';
        ctx.fillText(sk.name + (reason ? " · " + reason : ""), rect[0] + 10, rect[1] + 14);
        Battle.buttons.push({ rect: rect, action: function () {
          if (usable) { Battle.skillOpen = false; commandSkill(id); }
          else pushLog("「" + sk.name + "」" + reason + "。");
        }});
      });
      const cancel = [bx, by + ids.length * (bh + gap), bw, bh];
      ctx.fillStyle = '#2d3435'; ctx.fillRect(cancel[0], cancel[1], cancel[2], cancel[3]);
      ctx.fillStyle = '#b3a88d'; ctx.fillText("返回", cancel[0] + 10, cancel[1] + 14);
      Battle.buttons.push({ rect: cancel, action: function () { Battle.skillOpen = false; } });
      return;
    }
    if (!Battle.itemOpen) {
      MENU.forEach(function (label, i) {
        const rect = [bx, by + i * (bh + gap), bw, bh];
        const sel = i === Battle.menuIndex;
        const disabled = label === '技能' && !anySkill;
        ctx.fillStyle = sel ? '#c98d4b' : '#2d3435';
        ctx.fillRect(rect[0], rect[1], rect[2], rect[3]);
        ctx.strokeStyle = '#3d4647'; ctx.strokeRect(rect[0], rect[1], rect[2], rect[3]);
        ctx.fillStyle = disabled ? '#6b6455' : (sel ? '#1b1f20' : '#e8dcc4');
        ctx.fillText(label, rect[0] + 10, rect[1] + 14);
        Battle.buttons.push({ rect: rect, action: function () {
          Battle.menuIndex = i;
          if (label === '攻击') commandAttack();
          else if (label === '技能') openSkillMenu();
          else if (label === '防御') commandDefend();
          else if (label === '道具') {
            const keys = usableItemKeys();
            if (keys.length) Battle.itemOpen = true; else pushLog("没有可用道具了。");
          } else commandFlee();
        }});
      });
    } else {
      const keys = usableItemKeys();
      keys.forEach(function (k, i) {
        const def = global.GAME_DATA.items[k];
        const rect = [bx, by + i * (bh + gap), bw, bh];
        ctx.fillStyle = '#2d3435'; ctx.fillRect(rect[0], rect[1], rect[2], rect[3]);
        ctx.strokeStyle = '#3d4647'; ctx.strokeRect(rect[0], rect[1], rect[2], rect[3]);
        ctx.fillStyle = '#e8dcc4';
        ctx.fillText(def.name + " ×" + st.items[k], rect[0] + 10, rect[1] + 14);
        Battle.buttons.push({ rect: rect, action: function () { commandItem(k); } });
      });
      const cancel = [bx, by + keys.length * (bh + gap), bw, bh];
      ctx.fillStyle = '#2d3435'; ctx.fillRect(cancel[0], cancel[1], cancel[2], cancel[3]);
      ctx.fillStyle = '#b3a88d'; ctx.fillText("返回", cancel[0] + 10, cancel[1] + 14);
      Battle.buttons.push({ rect: cancel, action: function () { Battle.itemOpen = false; } });
    }
  }

  function drawMemberPanel(ctx, m, x, y) {
    ctx.fillStyle = 'rgba(27,31,32,.85)';
    ctx.fillRect(x, y, 150, 26);
    ctx.strokeStyle = '#3d4647'; ctx.strokeRect(x, y, 150, 26);
    ctx.fillStyle = '#e8dcc4'; ctx.font = '10px sans-serif';
    const st = Battle.status[memberKey(m)];
    let mark = "";
    if (st) {
      if (st.poison > 0) mark += " 毒";
      if (st.paralyze > 0) mark += " 麻";
      if (st.defDown > 0) mark += " 破";
    }
    ctx.fillText(m.name + " Lv." + m.level + mark, x + 6, y + 12);
    bar(ctx, x + 70, y + 4, 72, m.hp / m.maxHp, '#e89a4a');
    ctx.fillStyle = '#b3a88d';
    ctx.fillText("HP " + m.hp + "/" + m.maxHp, x + 6, y + 22);
  }

  function drawTankPanel(ctx, t, x, y) {
    ctx.fillStyle = 'rgba(27,31,32,.85)';
    ctx.fillRect(x, y, 150, 26);
    ctx.strokeStyle = '#3d4647'; ctx.strokeRect(x, y, 150, 26);
    ctx.fillStyle = '#7fb7b8'; ctx.font = '10px sans-serif';
    ctx.fillText(t.name, x + 6, y + 12);
    bar(ctx, x + 70, y + 4, 34, t.hp / t.maxHp, '#e89a4a');
    bar(ctx, x + 108, y + 4, 34, t.armor / t.maxArmor, '#7fb7b8');
    ctx.fillStyle = '#b3a88d';
    ctx.fillText("HP " + t.hp + "/" + t.maxHp + " 甲 " + t.armor + "/" + t.maxArmor, x + 6, y + 22);
  }

  global.Battle = Battle;
  Battle.start = start;
  Battle.update = update;
  Battle.render = render;
  Battle.handleKey = handleKey;
  Battle.click = click;
  Battle.aliveParty = aliveParty;
  Battle.tankUnit = tankUnit;
  Battle.tankUnits = tankUnits;
  Battle.damage = damage;
  Battle.damageTank = damageTank;
  Battle.effAtk = effAtk;
  Battle.pickFocusTarget = pickFocusTarget;
  Battle.pickDogTarget = pickDogTarget;
  Battle.consumeReady = consumeReady;
  Battle.skillUsable = skillUsable;
  Battle.skillLockReason = skillLockReason;
  Battle.openSkillMenu = openSkillMenu;
  Battle.pickUsableSkill = pickUsableSkill;
  Battle.skillAttack = skillAttack;
  Battle.enemyAttack = enemyAttack;
  Battle.commandAttack = commandAttack;
  Battle.tankAttack = tankAttack;
  Battle.commandDefend = commandDefend;
  Battle.commandSkill = commandSkill;
  Battle.commandItem = commandItem;
  Battle.endRound = endRound;
  Battle.pickEnemyAction = pickEnemyAction;
  Battle.memberKey = memberKey;
  Battle.unitByKey = unitByKey;
  Battle.statusOf = statusOf;
  Battle.hasStatus = hasStatus;
  Battle.isParalyzed = isParalyzed;
  Battle.applyStatus = applyStatus;
})(window);
