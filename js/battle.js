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
    round: 0,
    // 视觉特效运行时状态（不参与任何伤害 / AI / 结算）
    effects: [],            // 炮击 / 命中 / 治疗特效（有明确起止时间）
    numbers: [],            // 伤害 / 治疗飘字
    endFx: null,            // 战斗结束演出 { t, dur, outcome }
    fxSeq: 0,
    recoil: 0               // 战车主炮 / SE 开火后座（纯视觉，1px 回缩）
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
        flash: 0, shake: 0, lunge: 0, dead: 0, gone: false, isEnemy: true };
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
    Battle.effects = [];
    Battle.numbers = [];
    Battle.endFx = null;
    Battle.fxSeq = 0;
    Battle.recoil = 0;
    if (Battle.state && Battle.state.hunter) Battle.state.hunter.lunge = 0;
    if (Battle.state && Battle.state.dog) Battle.state.dog.lunge = 0;
    if (global.Particles && global.Particles.clearBurst) global.Particles.clearBurst();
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
    // 攻击者前冲反馈（仅渲染层衰减计时；战车用炮座后座/弹道，不走此字段）
    if (attacker && !attacker.isTank) attacker.lunge = 0.16;
    // 命中反馈：伤害数字 / 命中闪光 / 小范围粒子（纯视觉，不参与结算）
    const hitPos = defenderIsEnemy ? enemyCenter(defender) : partyPos(defender);
    if (hitPos) {
      const hitColor = act.fxColor || (attacker === Battle.state.dog ? '#e8dcc4' : '#ffd257');
      spawnHitFx(hitPos.x, hitPos.y, hitColor, false);
      spawnNumber(hitPos.x, hitPos.y - 8, String(d), {
        crit: crit, color: crit ? '#ffd257' : (defenderIsEnemy ? '#fff1c9' : '#ff8f6b')
      });
      if (crit) spawnNumber(hitPos.x, hitPos.y - 24, '暴击!', { color: '#ffb04a', dur: 0.95 });
      if (defenderIsEnemy && defender.hp <= 0) markDead(defender);
      if (global.Particles) {
        global.Particles.burst(hitPos.x, hitPos.y, 5, {
          colors: [hitColor, '#fff1c9', '#e89a4a'], speed: 34, life: 0.3, size: 1, gravity: 46
        });
      }
    }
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
      const dpos = partyPos(tank);
      if (dpos) spawnNumber(dpos.x, dpos.y - 12, '闪避', { color: '#7fb7b8' });
      return;
    }
    const raw = foe.atk + (act.bonusAtk || 0) - 1 + rnd(-1.5, 1.5);
    let d = Math.max(1, Math.round(raw));
    const absorbed = Math.min(tank.armor, d);
    tank.armor -= absorbed;
    d -= absorbed;
    const tpos = partyPos(tank);
    if (absorbed > 0) {
      pushLog(tank.name + " 装甲格挡了 " + absorbed + " 点伤害。");
      if (global.Sound) Sound.armor();
      if (tpos) {
        spawnNumber(tpos.x, tpos.y - 10, '甲-' + absorbed, { color: '#7fb7b8' });
        spawnHitFx(tpos.x, tpos.y, '#7fb7b8', false);
      }
    }
    if (d > 0) {
      tank.hp = Math.max(0, tank.hp - d);
      pushLog("装甲被击穿，HP 损失 " + d + " 点！");
      if (tpos) spawnNumber(tpos.x, tpos.y - 24, '-' + d, { color: '#ff8f6b', crit: true });
    }
    if (tpos && global.Particles) {
      global.Particles.burst(tpos.x, tpos.y, 5, {
        colors: ['#ffd257', '#e89a4a', '#7fb7b8'], speed: 38, life: 0.3, size: 1, gravity: 46
      });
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
      const hpos = partyPos(target);
      if (hpos) {
        Battle.effects.push({ type: 'heal', t: 0, dur: 0.6, x: hpos.x, y: hpos.y, seed: Battle.fxSeq++ });
        spawnNumber(hpos.x, hpos.y - 12, '+' + heal, { color: '#8fe0a0' });
        if (global.Particles) {
          global.Particles.burst(hpos.x, hpos.y, 8, {
            colors: ['#8fe0a0', '#d6f5c9', '#fff1c9'], speed: 24, life: 0.55, size: 1, gravity: -30
          });
        }
      }
      if (global.Sound) Sound.heal();
      return;
    }
    const cfg = DATA.defenseReady;
    const act = {
      bonusAtk: sk.bonusAtk + (ready ? ready.bonusAtk : 0),
      bonusAcc: ready ? ready.bonusAcc : 0,
      bonusCrit: ready ? ready.bonusCrit : 0,
      critMult: cfg.critMult,
      verb: "使出「" + sk.name + "」",
      fxColor: sk.id === 'sprayShot' ? '#7fb7b8' : '#ffd257'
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
    // 炮击演出：数值立即结算；受击闪光 / 震动 / 伤害数字 / 倒地淡出在弹体命中时触发（见 updateFx）
    spawnCannonFx(a, d, crit);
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
      startEndFx('flee');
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
      else damage(foe, target, false, { bonusAtk: act.bonusAtk, verb: act.name, fxColor: '#ff8a5c' });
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
      startEndFx('lose');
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
    startEndFx('win');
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
    if (Battle.recoil > 0) Battle.recoil -= dt;
    Battle.enemies.forEach(function (e) {
      if (e.flash > 0) e.flash -= dt;
      if (e.shake > 0) e.shake -= dt;
      if (e.lunge > 0) e.lunge = Math.max(0, e.lunge - dt);
      if (e.dead > 0) {
        e.dead -= dt;
        if (e.dead <= 0) { e.dead = 0; e.gone = true; }
      }
    });
    Battle.tanks.forEach(function (t) {
      if (t) { if (t.flash > 0) t.flash -= dt; if (t.shake > 0) t.shake -= dt; }
    });
    // 猎人/猎犬的受击闪白、震动与攻击前冲衰减（字段在 damage() 中设置）
    [Battle.state.hunter, Battle.state.dog].forEach(function (m) {
      if (m) {
        if (m.flash > 0) m.flash -= dt;
        if (m.shake > 0) m.shake -= dt;
        if (m.lunge > 0) m.lunge = Math.max(0, m.lunge - dt);
      }
    });
    updateFx(dt);
    if (global.Particles && global.Particles.updateBurst) global.Particles.updateBurst(dt);
    // 战斗背景的环境沙尘/浮尘（与爆发粒子池独立，不影响技能特效计时）
    if (global.Particles && global.Particles.updateAmbient) global.Particles.updateAmbient(dt);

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

  const ENEMY_GROUND = 132;

  const battleBgCache = {};
  function buildBattleBg(key) {
    const c = document.createElement('canvas');
    c.width = 384; c.height = 216;
    const g = c.getContext('2d');
    if (key === 'dungeon') {
      const grad = g.createLinearGradient(0, 0, 0, 130);
      grad.addColorStop(0, '#1c2529');
      grad.addColorStop(1, '#28353a');
      g.fillStyle = grad; g.fillRect(0, 0, 384, 216);
      // 远景立柱与管线
      g.fillStyle = '#151c1f';
      [36, 112, 232, 336].forEach(function (x) { g.fillRect(x, 0, 14, 130); });
      g.fillStyle = '#314146';
      [36, 112, 232, 336].forEach(function (x) { g.fillRect(x, 0, 2, 130); });
      g.fillStyle = '#101618'; g.fillRect(0, 44, 384, 8); g.fillRect(0, 86, 384, 5);
      g.fillStyle = '#3b4d54'; g.fillRect(0, 45, 384, 1); g.fillRect(0, 87, 384, 1);
      // 警示灯与光锥
      [86, 300].forEach(function (x) {
        g.fillStyle = 'rgba(232,154,74,.14)';
        g.beginPath();
        g.moveTo(x - 30, 130); g.lineTo(x - 5, 30); g.lineTo(x + 5, 30); g.lineTo(x + 30, 130);
        g.closePath(); g.fill();
        g.fillStyle = '#e89a4a'; g.fillRect(x - 4, 24, 8, 5);
        g.fillStyle = '#ffd98c'; g.fillRect(x - 2, 25, 4, 3);
      });
      // 金属地板
      g.fillStyle = '#242f34'; g.fillRect(0, 126, 384, 90);
      g.fillStyle = 'rgba(0,0,0,.22)';
      for (let x = 0; x < 384; x += 48) g.fillRect(x, 126, 2, 90);
      for (let y = 126; y < 216; y += 16) g.fillRect(0, y, 384, 1);
      for (let x = 0; x < 384; x += 16) {
        g.fillStyle = (x / 16) % 2 ? 'rgba(201,141,75,.32)' : 'rgba(43,38,32,.55)';
        g.fillRect(x, 124, 16, 3);
      }
      g.fillStyle = 'rgba(0,0,0,.28)'; g.fillRect(0, 126, 384, 4);
    } else {
      // 荒野 / 城镇：暮色天空 + 远山 + 中景残骸 + 沙地
      const grad = g.createLinearGradient(0, 0, 0, 130);
      if (key === 'town') {
        grad.addColorStop(0, '#33261a'); grad.addColorStop(0.7, '#6e4a2c'); grad.addColorStop(1, '#946a3e');
      } else {
        grad.addColorStop(0, '#2c2117'); grad.addColorStop(0.65, '#5e4128'); grad.addColorStop(1, '#8a6038');
      }
      g.fillStyle = grad; g.fillRect(0, 0, 384, 216);
      // 落日余晖
      const rg = g.createRadialGradient(300, 96, 4, 300, 96, 110);
      rg.addColorStop(0, 'rgba(255,196,110,.40)');
      rg.addColorStop(1, 'rgba(255,196,110,0)');
      g.fillStyle = rg; g.fillRect(150, 0, 234, 160);
      // 远山剪影
      g.fillStyle = '#3a2a1c';
      g.beginPath(); g.moveTo(0, 118);
      for (let x = 0; x <= 384; x += 16) {
        const yy = 96 - Math.sin(x * 0.021) * 8 - Math.sin(x * 0.05 + 1.2) * 4;
        g.lineTo(x, yy);
      }
      g.lineTo(384, 128); g.lineTo(0, 128); g.closePath(); g.fill();
      // 中景断墙 / 残骸剪影
      g.fillStyle = '#2c2016';
      g.fillRect(56, 96, 4, 30); g.fillRect(64, 104, 3, 22); g.fillRect(70, 90, 4, 36);
      g.fillRect(310, 102, 26, 8); g.fillRect(318, 96, 12, 7); g.fillRect(332, 93, 16, 3);
      // 沙地
      g.fillStyle = '#6f5636'; g.fillRect(0, 126, 384, 90);
      g.fillStyle = '#7b603c';
      for (let i = 0; i < 120; i++) {
        const hx = (i * 73 + (i * i * 17) % 97) % 384;
        const hy = 128 + (i * 29) % 88;
        g.fillRect(hx, hy, 6 + (i % 5) * 2, 1);
      }
      g.fillStyle = 'rgba(0,0,0,.16)';
      for (let y = 134; y < 216; y += 10) g.fillRect(0, y, 384, 1);
      g.fillStyle = 'rgba(0,0,0,.30)'; g.fillRect(0, 126, 384, 3);
      g.fillStyle = 'rgba(18,12,8,.35)'; g.fillRect(0, 204, 384, 12);
    }
    return c;
  }

  function themeBg(ctx, theme) {
    const key = theme === 'dungeon' ? 'dungeon' : (theme === 'town' ? 'town' : 'wild');
    if (!battleBgCache[key]) battleBgCache[key] = buildBattleBg(key);
    ctx.drawImage(battleBgCache[key], 0, 0);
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

  // 受击剪影闪白：按精灵 alpha 着色（SPRIS.tint 缓存），替代包围盒矩形
  function drawFlashOverlay(ctx, sprite, x, y, scale, flip, flash) {
    if (!sprite || !(flash > 0)) return;
    const tinted = global.SPRITES.tint(sprite, '#fff4d0');
    if (!tinted) return;
    ctx.save();
    ctx.globalAlpha = 0.5 * Math.min(1, flash / 0.28);
    global.SPRITES.draw(ctx, tinted, x, y, scale, !!flip);
    ctx.restore();
  }

  // 受击小幅震动（仅作用于绘制坐标，不改动任何状态/逻辑）
  function hitShake(m, seed) {
    if (!m || !(m.shake > 0)) return { x: 0, y: 0 };
    return {
      x: Math.round(Math.sin(m.shake * 58 + (seed || 0) * 1.7) * 2),
      y: Math.round(Math.cos(m.shake * 44 + (seed || 0) * 0.9))
    };
  }

  // 攻击命中瞬间的前冲量（0..max 像素，随 lunge 计时衰减）；纯表现，不影响结算
  function lungeOffset(m, max) {
    if (!m || !(m.lunge > 0)) return 0;
    return Math.round((m.lunge / 0.16) * max);
  }

  /* ---------- 战斗视觉辅助（纯表现层） ---------- */

  function enemyCenters(n) {
    if (n <= 0) return [];
    if (n === 1) return [284];
    const spacing = Math.min(72, 150 / (n - 1));
    const start = 284 - spacing * (n - 1) / 2;
    const out = [];
    for (let i = 0; i < n; i++) out.push(Math.round(start + spacing * i));
    return out;
  }

  function enemyBox(e, i) {
    const sp = global.SPRITES.get(e.sprite);
    const scale = e.enemyDef && e.enemyDef.boss ? 4 : 3;
    const w = sp ? sp.width * scale : 48;
    const h = sp ? sp.height * scale : 30;
    const centers = enemyCenters(Battle.enemies.length);
    const cx = centers[i] != null ? centers[i] : 284;
    return { cx: cx, drawX: Math.round(cx - w / 2), drawY: ENEMY_GROUND - h, w: w, h: h, scale: scale };
  }

  function enemyCenter(e) {
    const idx = Battle.enemies.indexOf(e);
    if (idx < 0) return null;
    const box = enemyBox(e, idx);
    return {
      x: box.cx,
      y: ENEMY_GROUND - Math.round(box.h * 0.55),
      top: box.drawY,
      groundY: ENEMY_GROUND
    };
  }

  function partyPos(unit) {
    const st = Battle.state;
    if (!st) return null;
    const hx = 64, hy = 104;
    const aboard = st.tank.aboard && !st.tank.broken;
    if (unit === st.dog) return { x: 34, y: hy + 30 };
    if (unit === st.hunter) {
      return aboard ? { x: hx + 17, y: hy + 26 } : { x: hx + 18, y: hy + 20 };
    }
    return { x: hx + 17, y: hy + 26 };
  }

  function tankMuzzle(slot) {
    if (slot === 'sub') return { x: 100, y: 105 };
    return { x: 118, y: 110 };
  }

  function markDead(e) {
    if (e && e.hp <= 0 && !e.gone && !(e.dead > 0)) e.dead = 0.45;
  }

  function spawnNumber(x, y, text, opts) {
    opts = opts || {};
    const jitter = ((Battle.fxSeq++ % 3) - 1) * 9;
    Battle.numbers.push({
      x: x + jitter, y: y, text: String(text), t: 0,
      dur: opts.dur || 0.78, color: opts.color || '#fff1c9', crit: !!opts.crit
    });
    if (Battle.numbers.length > 16) Battle.numbers.shift();
  }

  function spawnHitFx(x, y, color, big) {
    Battle.effects.push({
      type: 'hit', t: 0, dur: big ? 0.32 : 0.24,
      x: x, y: y, color: color || '#ffd257', big: !!big, seed: Battle.fxSeq++
    });
    if (Battle.effects.length > 12) Battle.effects.shift();
  }

  function spawnCannonFx(a, d, crit) {
    const pos = enemyCenter(a.target) || { x: 284, y: 100 };
    const slot = a.slot === 'main' ? 'main' : (a.slot === 'se' ? 'se' : 'mg');
    const from = tankMuzzle(a.slot);
    const impactAt = slot === 'mg' ? 0.13 : 0.20;
    const dur = slot === 'mg' ? 0.42 : 0.78;
    Battle.effects.push({
      type: 'cannon', kind: slot, t: 0, dur: dur, impactAt: impactAt, impactDone: false,
      from: from, to: { x: pos.x, y: pos.y }, target: a.target, dmg: d, crit: !!crit,
      seed: Battle.fxSeq++
    });
    if (Battle.effects.length > 12) Battle.effects.shift();
    // 开火后座 + 炮口烟（主炮 / SE）
    if (slot !== 'mg') {
      Battle.recoil = 0.12;
      if (global.Particles) {
        global.Particles.burst(from.x + 2, from.y, 3, {
          colors: ['#8f8676', '#bfb3a0'], speed: 7, life: 0.4, size: 2, gravity: -8, spread: 3
        });
      }
    }
  }

  function startEndFx(outcome) {
    Battle.endFx = { t: 0.85, dur: 0.85, outcome: outcome };
    if (outcome === 'win' && global.Particles) {
      Battle.enemies.forEach(function (e) {
        const pos = enemyCenter(e);
        if (!pos) return;
        global.Particles.burst(pos.x, pos.y, 10, {
          colors: ['#ffd257', '#fff1c9', '#e89a4a', '#7fb7b8'], speed: 46, life: 0.62, size: 2, gravity: 20
        });
      });
    }
  }

  function updateFx(dt) {
    for (let i = Battle.effects.length - 1; i >= 0; i--) {
      const fx = Battle.effects[i];
      fx.t += dt;
      if (fx.type === 'cannon' && !fx.impactDone && fx.t >= fx.impactAt) {
        fx.impactDone = true;
        const e = fx.target;
        if (e) { e.flash = 0.28; e.shake = 0.22; }
        spawnNumber(fx.to.x, fx.to.y - 10, String(fx.dmg), {
          crit: fx.crit, color: fx.crit ? '#ffd257' : '#fff1c9'
        });
        if (fx.crit) spawnNumber(fx.to.x, fx.to.y - 26, '暴击!', { color: '#ffb04a', dur: 0.95 });
        if (global.Particles) {
          if (fx.kind === 'mg') {
            global.Particles.burst(fx.to.x, fx.to.y, 5, {
              colors: ['#ffe3a0', '#e89a4a'], speed: 34, life: 0.28, size: 1, gravity: 50
            });
          } else {
            // 烟尘
            global.Particles.burst(fx.to.x, fx.to.y, 10, {
              colors: ['#bfb3a0', '#8f8676', '#d8cbb6', '#6b6252'],
              speed: 22, life: 0.62, size: 3, gravity: -10, spread: 12
            });
            // 残留余烬
            global.Particles.burst(fx.to.x, fx.to.y, 12, {
              colors: ['#ffd257', '#e89a4a', '#b3552a'],
              speed: 58, life: 0.46, size: 1, gravity: 70, spread: 10
            });
          }
        }
        if (e && e.hp <= 0) markDead(e);
      }
      if (fx.t >= fx.dur) Battle.effects.splice(i, 1);
    }
    for (let i = Battle.numbers.length - 1; i >= 0; i--) {
      const n = Battle.numbers[i];
      n.t += dt;
      n.y -= 20 * dt;
      if (n.t >= n.dur) Battle.numbers.splice(i, 1);
    }
    if (Battle.endFx) {
      Battle.endFx.t -= dt;
      if (Battle.endFx.t <= 0) Battle.endFx = null;
    }
  }

  /* ---------- 战斗特效绘制 ---------- */

  function drawPixelStar(ctx, cx, cy, r, color, alpha) {
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.fillStyle = color;
    const rr = Math.max(2, Math.round(r));
    ctx.fillRect(Math.round(cx - rr), Math.round(cy - 1), rr * 2, 2);
    ctx.fillRect(Math.round(cx - 1), Math.round(cy - rr), 2, rr * 2);
    const k = Math.max(1, Math.round(rr * 0.35));
    ctx.fillRect(Math.round(cx - k), Math.round(cy - k), k * 2, k * 2);
    ctx.globalAlpha = 1;
  }

  function drawPixelBlob(ctx, cx, cy, r, color, alpha) {
    if (alpha <= 0.002) return;
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.fillStyle = color;
    const rr = Math.max(1, Math.round(r));
    for (let dy = -rr; dy <= rr; dy += 2) {
      const w = Math.round(rr * Math.sqrt(Math.max(0, 1 - (dy / (rr + 0.01)) * (dy / (rr + 0.01)))));
      if (w > 0) ctx.fillRect(Math.round(cx - w), Math.round(cy + dy), w * 2, 2);
    }
    ctx.globalAlpha = 1;
  }

  function drawCannonFx(ctx, fx) {
    ctx.save();
    const t = fx.t;
    const from = fx.from, to = fx.to;
    // 1) 炮口闪光（0 ~ 0.09s）
    if (t < 0.09) {
      const k = 1 - t / 0.09;
      drawPixelStar(ctx, from.x, from.y, 4 + 7 * k, '#fff3c4', k);
      drawPixelStar(ctx, from.x + 4, from.y, 3 + 4 * k, '#ffb84a', k * 0.8);
    }
    // 2) 弹体运动（0.04s ~ 命中）
    if (t >= 0.04 && t < fx.impactAt) {
      const p = Math.max(0, Math.min(1, (t - 0.04) / (fx.impactAt - 0.04)));
      const sx = from.x + (to.x - from.x) * p;
      const sy = from.y + (to.y - from.y) * p - Math.sin(p * Math.PI) * 5;
      if (fx.kind === 'mg') {
        for (let i = 0; i < 3; i++) {
          const pp = Math.max(0, Math.min(1, p - i * 0.12));
          const bx = from.x + (to.x - from.x) * pp;
          const by = from.y + (to.y - from.y) * pp + (i - 1) * 3;
          ctx.fillStyle = 'rgba(255,227,160,.85)';
          ctx.fillRect(Math.round(bx - 5), Math.round(by), 5, 1);
          ctx.fillStyle = '#fff6d0';
          ctx.fillRect(Math.round(bx), Math.round(by), 2, 1);
        }
      } else {
        ctx.fillStyle = 'rgba(255,190,90,.55)';
        ctx.fillRect(Math.round(sx - 12), Math.round(sy - 1), 10, 2);
        ctx.fillStyle = fx.kind === 'se' ? '#7fb7b8' : '#ffc35c';
        ctx.fillRect(Math.round(sx - 3), Math.round(sy - 1), 5, 3);
        ctx.fillStyle = '#fff6d0';
        ctx.fillRect(Math.round(sx + 1), Math.round(sy - 1), 2, 2);
      }
    }
    // 3) 命中闪光 + 4) 爆炸冲击（烟雾 / 余烬由粒子池负责）
    if (t >= fx.impactAt) {
      const it = t - fx.impactAt;
      const impactDur = fx.kind === 'mg' ? 0.12 : 0.07;
      if (it < impactDur) {
        const k = 1 - it / impactDur;
        drawPixelStar(ctx, to.x, to.y, fx.kind === 'mg' ? 5 : 10, '#fff8dc', k);
      }
      // 冲击环（扩散像素点，快速消失）
      if (it < 0.22 && fx.kind !== 'mg') {
        const rp = it / 0.22;
        ctx.fillStyle = 'rgba(255,225,160,' + (0.7 * (1 - rp)).toFixed(3) + ')';
        const rr = 6 + rp * 28;
        for (let j = 0; j < 12; j++) {
          const a = (j / 12) * Math.PI * 2 + fx.seed;
          ctx.fillRect(Math.round(to.x + Math.cos(a) * rr) - 1, Math.round(to.y + Math.sin(a) * rr * 0.65) - 1, 2, 2);
        }
      }
      const expDur = fx.kind === 'mg' ? 0.22 : 0.40;
      if (it < expDur) {
        const ep = it / expDur;
        const maxR = fx.kind === 'se' ? 30 : (fx.kind === 'mg' ? 11 : 27);
        const r = 4 + ep * maxR;
        drawPixelBlob(ctx, to.x, to.y, r, '#7a3a20', 0.58 * (1 - ep));
        drawPixelBlob(ctx, to.x - 1, to.y - 1, r * 0.74, '#d97a2e', 0.90 * (1 - ep * 0.6));
        drawPixelBlob(ctx, to.x - 1, to.y - 2, r * 0.46, '#ffd257', 1 - ep);
        if (ep < 0.6) drawPixelBlob(ctx, to.x, to.y - 2, r * 0.24, '#fff8dc', 1 - ep * 1.7);
      }
    }
    ctx.restore();
  }

  function drawHitFx(ctx, fx) {
    ctx.save();
    const p = fx.t / fx.dur;
    const k = Math.max(0, 1 - p);
    const r = 3 + p * (fx.big ? 14 : 9);
    ctx.fillStyle = fx.color;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + fx.seed;
      ctx.globalAlpha = 0.72 * k;
      ctx.fillRect(Math.round(fx.x + Math.cos(a) * r) - 1, Math.round(fx.y + Math.sin(a) * r) - 1, 2, 2);
    }
    ctx.globalAlpha = 1;
    if (fx.t < 0.08) drawPixelStar(ctx, fx.x, fx.y, fx.big ? 7 : 5, '#fff8dc', 1 - fx.t / 0.08);
    ctx.restore();
  }

  function drawHealFx(ctx, fx) {
    ctx.save();
    const p = fx.t / fx.dur;
    const k = Math.max(0, 1 - p);
    ctx.fillStyle = 'rgba(143,224,160,' + (0.8 * k).toFixed(3) + ')';
    for (let i = 0; i < 6; i++) {
      const a = i * 1.047 + fx.seed;
      const yy = fx.y - 4 - p * 18 - (i % 3) * 4;
      const xx = fx.x + Math.cos(a) * (10 + p * 6);
      ctx.fillRect(Math.round(xx) - 1, Math.round(yy), 2, 6);
      ctx.fillRect(Math.round(xx) - 3, Math.round(yy) + 2, 6, 2);
    }
    ctx.restore();
  }

  function drawNumbers(ctx) {
    Battle.numbers.forEach(function (n) {
      const alpha = n.t > n.dur * 0.7 ? Math.max(0, (n.dur - n.t) / (n.dur * 0.3)) : 1;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = n.crit ? 'bold 12px sans-serif' : 'bold 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(18,14,10,.9)';
      ctx.strokeText(n.text, Math.round(n.x), Math.round(n.y));
      ctx.fillStyle = n.color;
      ctx.fillText(n.text, Math.round(n.x), Math.round(n.y));
      ctx.restore();
    });
  }

  function drawEndFx(ctx) {
    const fx = Battle.endFx;
    if (!fx) return;
    const k = Math.max(0, fx.t / fx.dur);
    ctx.save();
    if (fx.outcome === 'win') {
      ctx.fillStyle = 'rgba(255,238,190,' + (0.20 * k).toFixed(3) + ')';
      ctx.fillRect(0, 0, 384, 216);
      const r = 30 + (1 - k) * 120;
      ctx.fillStyle = 'rgba(255,214,120,' + (0.55 * k).toFixed(3) + ')';
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        ctx.fillRect(Math.round(270 + Math.cos(a) * r * 0.9) - 1, Math.round(95 + Math.sin(a) * r * 0.4) - 1, 3, 3);
      }
    } else {
      ctx.fillStyle = 'rgba(10,8,6,' + (0.40 * (1 - k)).toFixed(3) + ')';
      ctx.fillRect(0, 0, 384, 216);
    }
    ctx.restore();
  }

  function registerEffectLights() {
    if (!global.Lighting) return;
    Battle.effects.forEach(function (fx) {
      if (fx.type === 'cannon') {
        if (fx.t < 0.09) {
          const k = 1 - fx.t / 0.09;
          global.Lighting.add({ x: fx.from.x, y: fx.from.y, radius: 36, color: '#ffd884', intensity: 0.5 * k });
        }
        if (fx.t >= fx.impactAt) {
          const it = fx.t - fx.impactAt;
          const md = fx.kind === 'mg' ? 0.16 : 0.28;
          if (it < md) {
            const k = 1 - it / md;
            global.Lighting.add({
              x: fx.to.x, y: fx.to.y, radius: fx.kind === 'mg' ? 36 : 72,
              color: '#ffb055', intensity: 0.85 * k
            });
          }
        }
      } else if (fx.type === 'hit') {
        if (fx.t < 0.14) {
          const k = 1 - fx.t / 0.14;
          global.Lighting.add({ x: fx.x, y: fx.y, radius: 30, color: fx.color, intensity: 0.32 * k });
        }
      } else if (fx.type === 'heal') {
        if (fx.t < 0.4) {
          const k = 1 - fx.t / 0.4;
          global.Lighting.add({ x: fx.x, y: fx.y, radius: 36, color: '#9fe8b0', intensity: 0.34 * k });
        }
      }
    });
  }

  /* ---------- 战斗 UI ---------- */

  function panelBg(ctx, x, y, w, h, title) {
    if (global.UI) { global.UI.panel(ctx, x, y, w, h, { title: title || null, rivets: false }); return; }
    ctx.fillStyle = 'rgba(27,31,32,.94)';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = '#3d4647';
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    if (title) {
      ctx.fillStyle = '#c98d4b'; ctx.font = '10px sans-serif';
      ctx.fillText(title, x + 8, y + 13);
    }
  }

  function drawCommandArea(ctx, st) {
    const anySkill = Object.keys(global.GAME_DATA.skills).some(skillUsable);
    ctx.font = '10px sans-serif';
    function drawCell(rect, label, sel, disabled, onClick, fontSize) {
      if (global.UI) {
        global.UI.button(ctx, rect, label, { selected: sel, disabled: disabled, size: fontSize || 10 });
      } else {
        ctx.fillStyle = sel ? '#c98d4b' : (disabled ? 'rgba(45,52,53,.55)' : '#2d3435');
        ctx.fillRect(rect[0], rect[1], rect[2], rect[3]);
        ctx.strokeStyle = '#3d4647';
        ctx.strokeRect(rect[0] + 0.5, rect[1] + 0.5, rect[2] - 1, rect[3] - 1);
        ctx.fillStyle = disabled ? '#7d7563' : (sel ? '#1b1f20' : '#e8dcc4');
        ctx.font = (fontSize || 10) + 'px sans-serif';
        ctx.fillText(label, rect[0] + 8, rect[1] + Math.floor(rect[3] / 2) + 4);
      }
      Battle.buttons.push({ rect: rect, action: onClick });
    }

    if (Battle.skillOpen) {
      const ids = Object.keys(global.GAME_DATA.skills);
      const rows = ids.length + 1;
      const bh = 18, gap = 3, w = 124;
      const totalH = rows * bh + (rows - 1) * gap;
      const x = 250, y0 = 208 - totalH;
      panelBg(ctx, x - 5, y0 - 20, w + 10, totalH + 26, '技能');
      ids.forEach(function (id, i) {
        const sk = global.GAME_DATA.skills[id];
        const usable = skillUsable(id);
        const reason = skillLockReason(id);
        const rect = [x, y0 + i * (bh + gap), w, bh];
        const label = sk.name + (reason ? ' · ' + reason : '');
        drawCell(rect, label, i === Battle.skillIndex, !usable, function () {
          if (usable) { Battle.skillOpen = false; commandSkill(id); }
          else pushLog("「" + sk.name + "」" + reason + "。");
        }, 9);
      });
      const cancel = [x, y0 + ids.length * (bh + gap), w, bh];
      drawCell(cancel, '返回', false, false, function () { Battle.skillOpen = false; }, 9);
      return;
    }

    if (Battle.itemOpen) {
      const keys = usableItemKeys();
      const rows = keys.length + 1;
      const bh = 15, gap = 2, w = 124;
      const totalH = rows * bh + (rows - 1) * gap;
      const x = 250, y0 = 208 - totalH;
      panelBg(ctx, x - 5, y0 - 17, w + 10, totalH + 23, '道具');
      keys.forEach(function (k, i) {
        const def = global.GAME_DATA.items[k];
        const rect = [x, y0 + i * (bh + gap), w, bh];
        drawCell(rect, def.name + ' ×' + st.items[k], false, false, function () { commandItem(k); }, 9);
      });
      const cancel = [x, y0 + keys.length * (bh + gap), w, bh];
      drawCell(cancel, '返回', false, false, function () { Battle.itemOpen = false; }, 9);
      return;
    }

    // 主指令：2 列 × 3 行网格，5 项全部位于 384×216 内
    const colW = 68, bh = 18, gapX = 4, gapY = 4;
    const rows = Math.ceil(MENU.length / 2);
    const totalH = rows * bh + (rows - 1) * gapY;
    const x = 234, y0 = 208 - totalH;
    panelBg(ctx, x - 6, y0 - 5, colW * 2 + gapX + 12, totalH + 10, null);
    MENU.forEach(function (label, i) {
      const col = i % 2, row = Math.floor(i / 2);
      const rect = [x + col * (colW + gapX), y0 + row * (bh + gapY), colW, bh];
      const sel = i === Battle.menuIndex;
      const disabled = label === '技能' && !anySkill;
      drawCell(rect, label, sel, disabled, function () {
        Battle.menuIndex = i;
        if (label === '攻击') commandAttack();
        else if (label === '技能') openSkillMenu();
        else if (label === '防御') commandDefend();
        else if (label === '道具') {
          const items = usableItemKeys();
          if (items.length) Battle.itemOpen = true; else { pushLog("没有可用道具了。"); uiSound('error'); }
        } else commandFlee();
      }, 10);
    });
  }

  function render(ctx) {
    if (ctx.setTransform) ctx.setTransform(1, 0, 0, 1, 0, 0);
    const st = Battle.state;
    const mapTheme = global.MAPS.get(st.map).theme;
    themeBg(ctx, mapTheme);

    // 战斗背景环境粒子：荒野风沙 / 地牢浮尘；城镇炊烟位置与战斗背景不匹配，跳过
    if (global.Particles && global.Particles.drawAmbient && mapTheme !== 'town') {
      global.Particles.configure(mapTheme, st.map, global.MAPS.get(st.map));
      global.Particles.drawAmbient(ctx, mapTheme, 0, 0, Battle.elapsed);
    }

    const h = st.hunter, d = st.dog, t = st.tank;
    const hx = 64, hy = 104;
    const aboard = t.aboard && !t.broken;

    // 投影层
    if (aboard) {
      groundShadow(ctx, hx + 17, hy + 39, 38, 7, 0.20);
      groundShadow(ctx, hx + 17, hy + 39, 32, 5, 0.34);
    } else {
      groundShadow(ctx, hx + 18, hy + 40, 22, 6, 0.18);
      groundShadow(ctx, hx + 18, hy + 40, 17, 4, 0.34);
    }
    if (d.hp > 0) groundShadow(ctx, 34, hy + 42, 15, 5, 0.28);
    Battle.enemies.forEach(function (e, i) {
      if (e.gone) return;
      const box = enemyBox(e, i);
      const fade = (e.hp <= 0 && e.dead > 0) ? Math.max(0, e.dead / 0.45) : 1;
      groundShadow(ctx, box.cx, ENEMY_GROUND - 1, Math.round(box.w * 0.38), Math.max(4, Math.round(box.scale * 1.6)), 0.16 * fade);
      groundShadow(ctx, box.cx, ENEMY_GROUND - 1, Math.round(box.w * 0.30), Math.max(3, Math.round(box.scale * 1.2)), 0.28 * fade);
    });

    // 我方精灵（受击震动 + 剪影闪白；位置反馈不影响战斗结算）
    const tsh = hitShake(t, 1), hsh = hitShake(h, 2), dsh = hitShake(d, 3);
    if (aboard) {
      const tx = hx - 16 - (Battle.recoil > 0 ? 1 : 0) + tsh.x;
      const ty = hy - 11 + tsh.y;
      const tankSprite = global.SPRITES.forTank(t.chassis);
      SPRITES.draw(ctx, tankSprite, tx, ty, 3, false);
      drawFlashOverlay(ctx, tankSprite, tx, ty, 3, false, t.flash);
    } else {
      const hx2 = hx - 3 + hsh.x + lungeOffset(h, 2), hy2 = hy - 3 + hsh.y;
      const hunterSprite = SPRITES.get('hunter');
      SPRITES.draw(ctx, hunterSprite, hx2, hy2, 3, false);
      drawFlashOverlay(ctx, hunterSprite, hx2, hy2, 3, false, h.flash);
    }
    if (d.hp > 0) {
      const dx2 = 20 + dsh.x + lungeOffset(d, 1), dy2 = hy + 26 + dsh.y;
      const dogSprite = SPRITES.get('dog');
      SPRITES.draw(ctx, dogSprite, dx2, dy2, 2, false);
      drawFlashOverlay(ctx, dogSprite, dx2, dy2, 2, false, d.flash);
    }

    // 敌方精灵（1~4 个自适应站位，不重叠）
    Battle.enemies.forEach(function (e, i) {
      if (e.gone) return;
      const sp = global.SPRITES.get(e.sprite);
      if (!sp) return;
      const box = enemyBox(e, i);
      const fade = (e.hp <= 0 && e.dead > 0) ? Math.max(0, e.dead / 0.45) : 1;
      const sink = (e.hp <= 0 && e.dead > 0) ? Math.round((1 - fade) * 8) : 0;
      const shakeX = e.shake > 0 ? Math.round(Math.sin(e.shake * 55 + i * 1.3) * 2) : 0;
      const shakeY = e.shake > 0 ? Math.round(Math.cos(e.shake * 42 + i * 0.9)) : 0;
      // 待机呼吸：存活敌人 1px 上下浮动，死亡下沉时关闭
      const idleY = e.hp > 0 ? Math.round(Math.sin(Battle.elapsed * 2.3 + i * 1.9) * 1) : 0;
      // 攻击前冲：敌人朝左（玩家方向），与受击震动叠加
      const ex = box.drawX + shakeX - lungeOffset(e, 2);
      const ey = box.drawY + shakeY + sink + idleY;
      ctx.save();
      ctx.globalAlpha = fade;
      SPRITES.draw(ctx, sp, ex, ey, box.scale, true);
      ctx.restore();
      // 受击闪白：按精灵轮廓着色（不再用包围盒矩形），与震动/下沉叠加
      if (e.flash > 0 && e.hp > 0) {
        drawFlashOverlay(ctx, sp, ex, ey, box.scale, true, e.flash);
      }
    });

    // 特效：炮口闪光 / 弹体 / 命中闪光 / 爆炸 / 命中环 / 治疗
    Battle.effects.forEach(function (fx) {
      if (fx.type === 'cannon') drawCannonFx(ctx, fx);
      else if (fx.type === 'hit') drawHitFx(ctx, fx);
      else if (fx.type === 'heal') drawHealFx(ctx, fx);
    });

    // 统一光照：环境光 + 炮口 / 爆炸 / 命中 / 治疗点光源
    if (global.Lighting) {
      global.Lighting.beginFrame();
      registerEffectLights();
      global.Lighting.render(ctx, { theme: mapTheme, camX: 0, camY: 0, time: Battle.elapsed });
    }
    // 粒子池：烟尘 / 余烬 / 火花
    if (global.Particles && global.Particles.drawBurst) global.Particles.drawBurst(ctx, 0, 0);

    // 结束演出叠层（画在 UI 之前，不遮挡面板文字）
    drawEndFx(ctx);

    // UI：我方状态面板
    drawMemberPanel(ctx, h, 12, 12, 'left');
    if (d.hp > 0) drawMemberPanel(ctx, d, 12, 40, 'left');
    Battle.tanks.forEach(function (tk, i) { drawTankPanel(ctx, tk, 12, 68 + i * 28); });

    // UI：敌方名牌 + 血条（独立卡片，按敌人数量自适应宽度，不重叠）
    Battle.enemies.forEach(function (e, i) {
      // 名牌在命中淡出开始后消失；等待弹体命中（dead 尚未启动）期间保留
      if (e.gone || (e.hp <= 0 && e.dead > 0)) return;
      const box = enemyBox(e, i);
      const n = Battle.enemies.length;
      const cw = n >= 4 ? 46 : (n === 3 ? 54 : (n === 2 ? 68 : 78));
      const cx = Math.round(box.cx - cw / 2);
      const cy = Math.max(50, box.drawY - 20);
      ctx.fillStyle = 'rgba(27,31,32,.78)';
      ctx.fillRect(cx, cy, cw, 16);
      ctx.strokeStyle = 'rgba(61,70,71,.85)';
      ctx.strokeRect(cx + 0.5, cy + 0.5, cw - 1, 15);
      ctx.fillStyle = '#e8dcc4';
      ctx.font = '9px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(e.name, Math.round(box.cx), cy + 10);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#1b1f20';
      ctx.fillRect(cx + 4, cy + 12, cw - 8, 3);
      ctx.fillStyle = '#7fb7b8';
      ctx.fillRect(cx + 4, cy + 12, Math.round((cw - 8) * Math.max(0, e.hp / e.maxHp)), 3);
    });

    // 日志框
    if (global.UI) {
      global.UI.panel(ctx, 12, 150, 210, 56, { fill: 'rgba(27,31,32,.92)', rivets: false });
      Battle.log.forEach(function (line, i) { global.UI.text(ctx, line, 20, 166 + i * 14, { size: 10, color: '#e8dcc4' }); });
    } else {
      ctx.fillStyle = 'rgba(27,31,32,.92)';
      ctx.fillRect(12, 150, 210, 56);
      ctx.strokeStyle = '#3d4647'; ctx.strokeRect(12, 150, 210, 56);
      ctx.fillStyle = '#e8dcc4'; ctx.font = '10px sans-serif';
      Battle.log.forEach(function (line, i) { ctx.fillText(line, 20, 166 + i * 14); });
    }

    // 指令区（2 列网格，5 项全部可见）
    Battle.buttons = [];
    drawCommandArea(ctx, st);

    // 伤害 / 治疗数字（最上层）
    drawNumbers(ctx);
  }

  function drawMemberPanel(ctx, m, x, y) {
    const st = Battle.status[memberKey(m)];
    let mark = "";
    if (st) {
      if (st.poison > 0) mark += " 毒";
      if (st.paralyze > 0) mark += " 麻";
      if (st.defDown > 0) mark += " 破";
    }
    if (global.UI) {
      global.UI.panel(ctx, x, y, 150, 26, { fill: 'rgba(27,31,32,.86)', rivets: false });
      global.UI.text(ctx, m.name + " Lv." + m.level + mark, x + 7, y + 12, { size: 10, color: '#e8dcc4' });
      global.UI.bar(ctx, x + 70, y + 4, 72, 5, m.hp / m.maxHp, '#e89a4a');
      global.UI.text(ctx, "HP " + m.hp + "/" + m.maxHp, x + 7, y + 22, { size: 9, color: '#b3a88d' });
      return;
    }
    ctx.fillStyle = 'rgba(27,31,32,.85)';
    ctx.fillRect(x, y, 150, 26);
    ctx.strokeStyle = '#3d4647'; ctx.strokeRect(x, y, 150, 26);
    ctx.fillStyle = '#e8dcc4'; ctx.font = '10px sans-serif';
    ctx.fillText(m.name + " Lv." + m.level + mark, x + 6, y + 12);
    bar(ctx, x + 70, y + 4, 72, m.hp / m.maxHp, '#e89a4a');
    ctx.fillStyle = '#b3a88d';
    ctx.fillText("HP " + m.hp + "/" + m.maxHp, x + 6, y + 22);
  }

  function drawTankPanel(ctx, t, x, y) {
    if (global.UI) {
      global.UI.panel(ctx, x, y, 150, 26, { fill: 'rgba(27,31,32,.86)', rivets: false });
      global.UI.text(ctx, t.name, x + 7, y + 12, { size: 10, color: '#7fb7b8' });
      global.UI.bar(ctx, x + 70, y + 4, 34, 5, t.hp / t.maxHp, '#e89a4a');
      global.UI.bar(ctx, x + 108, y + 4, 34, 5, t.armor / t.maxArmor, '#7fb7b8');
      global.UI.text(ctx, "HP " + t.hp + "/" + t.maxHp + " 甲 " + t.armor + "/" + t.maxArmor, x + 7, y + 22, { size: 9, color: '#b3a88d' });
      return;
    }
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
