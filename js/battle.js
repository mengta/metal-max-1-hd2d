/* battle.js — 回合制战斗：攻击 / 道具 / 逃跑；战车参战（装甲优先吸收伤害，主炮 + 副炮攻击） */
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
    elapsed: 0
  };

  const MENU = ["攻击", "道具", "逃跑"];

  function rnd(min, max) { return min + Math.random() * (max - min); }

  function pushLog(line) {
    Battle.log.push(line);
    if (Battle.log.length > 3) Battle.log.shift();
  }

  function tankUnit() {
    const t = Battle.state.tank;
    return (t && t.aboard && !t.broken) ? t : null;
  }

  function aliveParty() {
    const arr = [Battle.state.hunter, Battle.state.dog].filter(function (m) { return m.hp > 0; });
    const t = tankUnit();
    if (t) arr.push(t);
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

  function start(state, enemyIds, onEnd) {
    Battle.state = state;
    Battle.onEnd = onEnd;
    Battle.enemies = enemyIds.map(function (id) {
      const def = global.GAME_DATA.enemies[id];
      return { def: def, id: id, sprite: def.sprite, name: def.name, hp: def.hp, maxHp: def.hp, flash: 0, shake: 0, isEnemy: true };
    });
    // 战车运行时标记（不写入存档的临时字段）
    const t = state.tank;
    t.isTank = true;
    t.name = global.GAME_DATA.tankDefs[t.chassis].name;
    t.flash = 0; t.shake = 0;
    Battle.phase = 'menu';
    Battle.menuIndex = 0;
    Battle.itemOpen = false;
    Battle.log = [];
    Battle.queue = [];
    Battle.timer = 0;
    Battle.result = null;
    Battle.elapsed = 0;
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
    return global.GAME_DATA.memberAtk(a);
  }
  function effDef(d) {
    if (d.isTank) return 0;
    if (d.isEnemy) return d.def;
    return global.GAME_DATA.memberDef(d);
  }

  function damage(attacker, defender, defenderIsEnemy) {
    const raw = effAtk(attacker) - effDef(defender) / 2 + rnd(-1.5, 1.5);
    const d = Math.max(1, Math.round(raw));
    defender.hp = Math.max(0, defender.hp - d);
    defender.flash = 0.28;
    defender.shake = 0.22;
    pushLog(attacker.name + " 攻击，造成 " + d + " 点伤害！");
    if (global.Sound) Sound.hit();
    return d;
  }

  // 战车受击：伤害先扣装甲片，溢出部分再扣 HP
  function damageTank(foe, tank) {
    const raw = foe.atk - 1 + rnd(-1.5, 1.5);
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
    const h = Battle.state.hunter, d = Battle.state.dog, t = Battle.state.tank;
    if (h.hp > 0) acts.push({ type: 'attack', actor: h, target: target, delay: 0.35 });
    if (t.aboard && !t.broken) {
      const mainId = t.weapons.main;
      if (mainId) acts.push({ type: 'tankAttack', actor: t, weaponId: mainId, slot: 'main', target: target, delay: 0.55 });
      const subId = t.weapons.sub;
      if (subId) acts.push({ type: 'tankAttack', actor: t, weaponId: subId, slot: 'sub', target: target, delay: 0.8 });
    }
    if (d.hp > 0) acts.push({ type: 'attack', actor: d, target: target, delay: 1.05 });
    Battle.phase = 'player';
    enqueue(acts);
  }

  function tankAttack(a) {
    const tw = global.GAME_DATA.tankWeapons[a.weaponId];
    a.actor._weaponId = a.weaponId;
    const raw = tw.atk - effDef(a.target) / 2 + rnd(-1.5, 1.5);
    const d = Math.max(1, Math.round(raw));
    a.target.hp = Math.max(0, a.target.hp - d);
    a.target.flash = 0.28;
    a.target.shake = 0.22;
    const verb = a.slot === 'main' ? "主炮炮击" : "机枪扫射";
    pushLog(a.actor.name + " " + verb + "，造成 " + d + " 点伤害！");
    if (global.Sound) Sound.cannon();
  }

  function commandItem() {
    const items = Battle.state.items;
    const keys = Object.keys(items).filter(function (k) { return items[k] > 0; });
    if (!keys.length) { pushLog("没有可用道具了。"); return; }
    const alive = aliveParty().filter(function (m) { return !m.isTank; });
    if (!alive.length) return;
    if (alive.every(function (m) { return m.hp >= m.maxHp; })) { pushLog("队伍状态良好，无需治疗。"); return; }
    // 治疗最受伤的存活成员
    const wounded = alive.sort(function (a, b) { return a.hp / a.maxHp - b.hp / b.maxHp; })[0];
    const def = global.GAME_DATA.items[keys[0]];
    items[keys[0]] -= 1;
    const heal = Math.min(def.heal, wounded.maxHp - wounded.hp);
    wounded.hp += heal;
    pushLog(wounded.name + " 使用" + def.name + "，恢复 " + heal + " HP。");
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

  function scheduleEnemyTurn() {
    const foes = aliveEnemies();
    const focus = pickFocusTarget(aliveParty());
    const acts = [];
    foes.forEach(function (foe, i) {
      const target = (focus && focus.hp > 0) ? focus : pickFocusTarget(aliveParty());
      acts.push({ type: 'enemyAttack', actor: foe, target: target, delay: 0.4 + i * 0.6 });
    });
    enqueue(acts);
  }

  function enemyAttack(foe, target) {
    if (!target || target.hp <= 0) target = pickFocusTarget(aliveParty());
    if (!target) return;
    if (target.isTank) damageTank(foe, target);
    else damage(foe, target, false);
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
    Battle.enemies.forEach(function (e) { xp += e.def.xp; gold += e.def.gold; });
    const upsH = global.GAME_DATA.xpFor(st.hunter, xp);
    const upsD = global.GAME_DATA.xpFor(st.dog, Math.floor(xp / 2));
    st.hunter.money += gold;
    st.kills += Battle.enemies.length;
    const boss = Battle.enemies.some(function (e) { return e.def.boss; });
    if (boss) st.flags.bossDefeated = true;
    Battle.result = { outcome: 'win', xp: xp, gold: gold, upsH: upsH, upsD: upsD, boss: boss };
    Battle.phase = 'ending';
    Battle.timer = 0.9;
    pushLog("战斗胜利！获得 " + xp + " 经验、" + gold + " G。");
    if (global.Sound) Sound.victory();
  }

  function update(dt) {
    if (!Battle.active) return;
    Battle.elapsed += dt;
    Battle.enemies.forEach(function (e) {
      if (e.flash > 0) e.flash -= dt;
      if (e.shake > 0) e.shake -= dt;
    });
    const t = Battle.state.tank;
    if (t) { if (t.flash > 0) t.flash -= dt; if (t.shake > 0) t.shake -= dt; }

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
          damage(head.actor, head.target, true);
        } else if (head.type === 'tankAttack') {
          tankAttack(head);
        } else if (head.type === 'enemyAttack') {
          enemyAttack(head.actor, head.target);
        }
        Battle.queue.shift();
        if (checkEnd()) return;
        if (Battle.queue.length) Battle.timer = Battle.queue[0].delay;
        else if (Battle.phase === 'player') {
          Battle.phase = 'enemy';
          scheduleEnemyTurn();
        } else if (Battle.phase === 'enemy') {
          Battle.phase = 'menu';
          Battle.itemOpen = false;
        }
      }
      return;
    }
  }

  function handleKey(key) {
    if (!Battle.active || Battle.phase !== 'menu') return;
    if (Battle.itemOpen) {
      if (key === 'Escape') { Battle.itemOpen = false; return; }
      if (key === 'Enter' || key === ' ') { commandItem(); }
      return;
    }
    if (key === 'ArrowUp' || key === 'KeyW') Battle.menuIndex = (Battle.menuIndex + MENU.length - 1) % MENU.length;
    else if (key === 'ArrowDown' || key === 'KeyS') Battle.menuIndex = (Battle.menuIndex + 1) % MENU.length;
    else if (key === 'Enter' || key === ' ') {
      const c = MENU[Battle.menuIndex];
      if (c === '攻击') commandAttack();
      else if (c === '道具') {
        const keys = Object.keys(Battle.state.items).filter(function (k) { return Battle.state.items[k] > 0; });
        if (keys.length) Battle.itemOpen = true; else pushLog("没有可用道具了。");
      }
      else commandFlee();
    }
  }

  function click(x, y) {
    if (!Battle.active || Battle.phase !== 'menu') return;
    for (const b of Battle.buttons) {
      if (x >= b.rect[0] && x <= b.rect[0] + b.rect[2] && y >= b.rect[1] && y <= b.rect[1] + b.rect[3]) {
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

  function render(ctx) {
    const st = Battle.state;
    const mapTheme = global.MAPS.get(st.map).theme;
    themeBg(ctx, mapTheme);

    // 我方
    const h = st.hunter, d = st.dog, t = st.tank;
    const hx = 64, hy = 104;
    ctx.fillStyle = 'rgba(0,0,0,.35)';
    ctx.beginPath(); ctx.ellipse(hx + 18, hy + 40, 20, 6, 0, 0, Math.PI * 2); ctx.fill();
    if (t.aboard && !t.broken) {
      SPRITES.draw(ctx, SPRITES.get('tank'), hx - 6, hy + 12, 3, false);
    } else {
      SPRITES.draw(ctx, SPRITES.get('hunter'), hx, hy, 3, false);
    }
    if (d.hp > 0) {
      ctx.fillStyle = 'rgba(0,0,0,.3)';
      ctx.beginPath(); ctx.ellipse(36, hy + 42, 14, 5, 0, 0, Math.PI * 2); ctx.fill();
      SPRITES.draw(ctx, SPRITES.get('dog'), 24, hy + 28, 2, false);
    }
    drawMemberPanel(ctx, h, 12, 12, 'left');
    if (d.hp > 0) drawMemberPanel(ctx, d, 12, 40, 'left');
    if (t.aboard && !t.broken) drawTankPanel(ctx, t, 12, 68);

    // 敌方
    Battle.enemies.forEach(function (e, i) {
      const scale = e.def.boss ? 4 : 3;
      const ex = 268 + i * 20, ey = 66;
      if (e.shake > 0) ctx.translate(rnd(-2, 2), 0);
      ctx.fillStyle = 'rgba(0,0,0,.35)';
      ctx.beginPath(); ctx.ellipse(ex + 20, ey + 42, 22, 6, 0, 0, Math.PI * 2); ctx.fill();
      const sprite = SPRITES.get(e.sprite);
      SPRITES.draw(ctx, sprite, ex, ey, scale, true);
      if (e.flash > 0) {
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
    if (!Battle.itemOpen) {
      MENU.forEach(function (label, i) {
        const rect = [bx, by + i * (bh + gap), bw, bh];
        const sel = i === Battle.menuIndex;
        ctx.fillStyle = sel ? '#c98d4b' : '#2d3435';
        ctx.fillRect(rect[0], rect[1], rect[2], rect[3]);
        ctx.strokeStyle = '#3d4647'; ctx.strokeRect(rect[0], rect[1], rect[2], rect[3]);
        ctx.fillStyle = sel ? '#1b1f20' : '#e8dcc4';
        ctx.fillText(label, rect[0] + 10, rect[1] + 14);
        Battle.buttons.push({ rect: rect, action: function () {
          Battle.menuIndex = i;
          if (label === '攻击') commandAttack();
          else if (label === '道具') {
            const keys = Object.keys(Battle.state.items).filter(function (k) { return Battle.state.items[k] > 0; });
            if (keys.length) Battle.itemOpen = true; else pushLog("没有可用道具了。");
          } else commandFlee();
        }});
      });
    } else {
      const keys = Object.keys(st.items).filter(function (k) { return st.items[k] > 0; });
      keys.forEach(function (k, i) {
        const def = global.GAME_DATA.items[k];
        const rect = [bx, by + i * (bh + gap), bw, bh];
        ctx.fillStyle = '#2d3435'; ctx.fillRect(rect[0], rect[1], rect[2], rect[3]);
        ctx.strokeStyle = '#3d4647'; ctx.strokeRect(rect[0], rect[1], rect[2], rect[3]);
        ctx.fillStyle = '#e8dcc4';
        ctx.fillText(def.name + " ×" + st.items[k], rect[0] + 10, rect[1] + 14);
        Battle.buttons.push({ rect: rect, action: commandItem });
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
    ctx.fillText(m.name + " Lv." + m.level, x + 6, y + 12);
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
  Battle.damage = damage;
  Battle.damageTank = damageTank;
  Battle.pickFocusTarget = pickFocusTarget;
})(window);
