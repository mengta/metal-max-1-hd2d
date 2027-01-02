/* 无头冒烟测试：在 Node 中加载游戏逻辑，验证核心战斗/存档/地图/商店流程。
   运行：node test/smoke-test.js */
const path = require('path');
const fs = require('fs');
const vm = require('vm');

// 最小 DOM / Canvas / localStorage / Audio 桩，让浏览器脚本可在 Node 加载
const noop = () => {};
const ctx2d = new Proxy({}, {
  get(t, p) {
    if (p === 'createLinearGradient' || p === 'createRadialGradient') return () => ({ addColorStop: noop });
    if (p === 'measureText') return () => ({ width: 10 });
    return typeof t[p] !== 'undefined' ? t[p] : noop;
  },
  set() { return true; }
});
function makeCanvas() {
  return { width: 384, height: 216, style: {}, getContext: () => ctx2d, addEventListener: noop, removeEventListener: noop, setAttribute: noop, getBoundingClientRect: () => ({ left: 0, top: 0, width: 384, height: 216 }) };
}
const store = {};
const sandbox = {
  console,
  Math, Date, JSON, Object, Array, String, Number, Boolean, Error, parseInt, parseFloat, isNaN, setTimeout: () => 0,
  document: {
    getElementById: () => makeCanvas(),
    createElement: () => makeCanvas(),
    addEventListener: noop,
    body: { appendChild: noop }
  },
  window: {},
  localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
  requestAnimationFrame: () => 0,
  performance: { now: () => Date.now() },
  AudioContext: undefined
};
sandbox.globalThis = sandbox;
sandbox.window = sandbox;
sandbox.self = sandbox;
vm.createContext(sandbox);

const root = path.join(__dirname, '..');
function load(file) {
  const code = fs.readFileSync(path.join(root, file), 'utf8');
  vm.runInContext(code, sandbox, { filename: file });
}
['js/data.js', 'js/sprites.js', 'js/audio.js', 'js/input.js', 'js/ui.js', 'js/render/particles.js', 'js/render/lighting.js', 'js/render/environment.js', 'js/maps.js', 'js/battle.js', 'js/world.js'].forEach(load);

const G = sandbox;
let passed = 0, failed = 0;
function assert(cond, msg) {
  if (cond) { passed++; }
  else { failed++; console.error('FAIL:', msg); }
}

function initWorld() {
  G.World.newGame();
  G.World.state.hunter.level = 5;
  G.World.state.hunter.hp = 100;
  G.World.state.dog.hp = 80;
  G.World.state.tanks[0].hp = 100;
  G.World.state.tanks[0].armor = 100;
  return G.World.state;
}

function battleSetup(enemyIds) {
  const st = initWorld();
  G.Battle.start(st, enemyIds, () => {});
  return st;
}

function finishPlayerTurn() {
  // 推进队列与敌人回合直到回到菜单/结束
  for (let i = 0; i < 500; i++) {
    if (!G.Battle.active || G.Battle.phase === 'menu' || G.Battle.phase === 'ending') break;
    G.Battle.update(0.05);
  }
}

/* ---------- 1. 新游戏与基础状态 ---------- */
const st = initWorld();
assert(st.hunter.hp > 0 && st.tanks.length === 1, '新游戏应创建猎人、猎犬和一辆战车');
assert(G.World.map && G.World.map.w > 0, '地图应正确加载');
assert(typeof G.GAME_DATA.bounties.iron_king === 'object', '赏金数据应存在');

/* ---------- 2. 普通攻击造成伤害并可结束战斗 ---------- */
{
  const b = battleSetup(['wolf']);
  const before = G.Battle.enemies[0].hp;
  G.Battle.commandAttack();
  finishPlayerTurn();
  assert(G.Battle.enemies[0].hp < before || G.Battle.phase === 'ending', '攻击应减少敌人 HP');
}

/* ---------- 3. 敌人会反击 ---------- */
{
  const b = battleSetup(['bandit']);
  const hpBefore = b.hunter.hp;
  G.Battle.commandAttack();
  finishPlayerTurn();
  assert(b.hunter.hp <= hpBefore, '敌人回合可能对猎人造成伤害（含未命中时不增加）');
}

/* ---------- 4. 战车装甲优先承伤 ---------- */
{
  const b = battleSetup(['iron_worm']);
  const t = G.Battle.tankUnits()[0];
  const hp0 = t.hp, armor0 = t.armor;
  G.Battle.damageTank(G.Battle.enemies[0], t, G.GAME_DATA.enemyActions.normal);
  assert(t.armor < armor0 || t.hp < hp0, '战车受击应先扣装甲或溢出扣 HP');
}

/* ---------- 5. 防御减半并给下次攻击加成 ---------- */
{
  const b = battleSetup(['wolf']);
  G.Battle.commandDefend();
  assert(G.Battle.ready.hunter && G.Battle.ready.hunter.bonusAtk > 0, '防御应挂载一次性待命加成');
  const target = G.Battle.enemies[0];
  const hp0 = target.hp;
  G.Battle.commandAttack();
  finishPlayerTurn();
  assert(G.Battle.ready.hunter === undefined, '待命加成应在攻击后消耗');
  assert(target.hp <= hp0, '攻击应正常结算');
}

/* ---------- 6. 道具消耗 ---------- */
{
  const b = battleSetup(['wolf']);
  b.hunter.hp = 10;
  b.items.potion = 2;
  G.Battle.commandItem('potion');
  assert(b.items.potion === 1 && b.hunter.hp > 10, '伤药应消耗并回血');
}

/* ---------- 7. 逃跑 ---------- */
{
  const b = battleSetup(['wolf']);
  let ended = null;
  G.Battle.onEnd = r => { ended = r; };
  G.Battle.commandFlee();
  for (let i = 0; i < 30; i++) G.Battle.update(0.05);
  assert(ended && ended.outcome === 'flee', '逃跑应产生 flee 结果');
}

/* ---------- 8. 战斗胜利奖励与掉落 ---------- */
{
  const b = battleSetup(['wolf']);
  G.Battle.enemies.forEach(e => { e.hp = 1; });
  const gold0 = b.hunter.money;
  G.Battle.commandAttack();
  finishPlayerTurn();
  assert(G.Battle.result && G.Battle.result.outcome === 'win', '敌人全灭应胜利');
  assert(b.hunter.money >= gold0, '胜利应获得金币');
  assert(typeof G.Battle.result.xp === 'number', '胜利应结算经验');
}

/* ---------- 9. 赏金首击败记录 ---------- */
{
  const b = battleSetup(['iron_king']);
  G.Battle.enemies.forEach(e => { e.hp = 1; });
  G.Battle.commandAttack();
  finishPlayerTurn();
  assert(b.bounties.iron_king === true || (G.Battle.result && G.Battle.result.boss), '赏金首击败应写入记录');
}

/* ---------- 10. 存档 / 读档 ---------- */
{
  const w = G.World;
  w.state.map = 'wild';
  w.state.px = 123;
  const slot = w.save();
  assert(slot >= 0, '存档应成功');
  w.state.px = 999;
  assert(w.load(slot), '读档应成功');
  assert(w.state.px === 123 && w.state.map === 'wild', '读档应恢复位置与地图');
  assert(w.listSaves().length === 3, '应有三个存档槽');
}

/* ---------- 11. 商店买卖 ---------- */
{
  const w = G.World;
  w.state.hunter.money = 1000;
  w.state.items.potion = 0;
  w.openShop();
  w.shopTab = 'buy';
  w.panelIndex = 0;
  const price = G.GAME_DATA.items.potion.price;
  w.shopAction();
  assert(w.state.items.potion === 1 && w.state.hunter.money === 1000 - price, '购买应扣钱并增加道具');
  w.shopTab = 'sell';
  w.panelIndex = 0;
  const moneyBefore = w.state.hunter.money;
  w.shopAction();
  assert(w.state.items.potion === 0 && w.state.hunter.money > moneyBefore, '卖出应增加金币并减少道具');
}

/* ---------- 12. 车库修理 ---------- */
{
  const w = G.World;
  const t = w.activeTank();
  t.broken = true; t.hp = 1; t.armor = 0;
  w.state.hunter.money = 500;
  w.openGarage();
  const cost = G.GAME_DATA.repairCost(t);
  w.repairTank();
  assert(!t.broken && t.hp === t.maxHp && t.armor === t.maxArmor, '修理应恢复战车状态');
  assert(w.state.hunter.money === 500 - cost, '修理应扣费');
}

/* ---------- 13. 编队切换与后备车 ---------- */
{
  const w = G.World;
  w.state.tanks.push(G.GAME_DATA.makeTank('scrapper'));
  w.state.formation = [0];
  w.openFormation();
  w.toggleFormation(1);
  assert(w.state.formation.includes(1), '第二辆战车可加入编队');
  const units = G.Battle.tankUnits.call({ state: w.state }, ); // 直接验证编队过滤
  const fakeBattle = { state: w.state };
  const arr = w.state.formation.map(i => w.state.tanks[i]).filter(t => t && !t.broken && t.hp > 0);
  assert(arr.length === 2, '编队内未损坏战车应参战');
  w.toggleFormation(0);
  assert(w.state.formation.length === 1, '至少保留一辆出战车');
}

/* ---------- 14. 弹药消耗与补给 ---------- */
{
  const w = G.World;
  const t = w.activeTank();
  G.GAME_DATA.refillAmmo(t);
  const main0 = t.ammo.main;
  t.ammo.main = Math.max(1, main0);
  // 模拟一次主炮攻击结算
  const b = battleSetup(['wolf']);
  const bt = G.Battle.tankUnits()[0];
  bt.weapons.main = 'rustyCannon';
  const before = bt.ammo.main;
  G.Battle.tankAttack({ actor: bt, target: G.Battle.enemies[0], weaponId: 'rustyCannon', slot: 'main' });
  assert(bt.ammo.main === before - 1, '主炮攻击应消耗一发弹药');
  w.refillAmmo();
  assert(t.ammo.main === t.ammoCap.main && t.ammo.se === t.ammoCap.se, '补给应补满弹药');
}

/* ---------- 15. 残骸持久化与车库修理 ---------- */
{
  const w = G.World;
  const t = w.activeTank();
  t.broken = true;
  const slot = w.save();
  const raw = JSON.parse(store['metal-max-hd2d-save-v1']);
  assert(raw[slot].data.tanks[0].broken === true, '损坏残骸状态应写入存档');
  w.load(slot);
  assert(w.activeTank().broken === true, '读档后残骸仍为损坏状态');
  w.state.hunter.money = 9999;
  w.repairTank();
  assert(!w.activeTank().broken, '修理后残骸恢复');
}

/* ---------- 16. 集火 AI：残血 / 步行目标优先 ---------- */
{
  const w = G.World;
  const st = initWorld();
  const tank = st.tanks[0];
  tank.hp = tank.maxHp;
  const hunter = st.hunter; hunter.hp = 10;
  const target = G.Battle.pickFocusTarget([hunter, tank]);
  assert(target === hunter, '残血步行猎人应优先于满血战车被集火');
}

/* ---------- 17. 猎犬协同补刀目标 ---------- */
{
  const st = initWorld();
  G.Battle.enemies = [
    { name: '狼A', hp: 2, maxHp: 10, isEnemy: true },
    { name: '狼B', hp: 10, maxHp: 10, isEnemy: true }
  ];
  const target = G.Battle.pickDogTarget(G.Battle.enemies[1]);
  assert(target === G.Battle.enemies[0], '猎犬应优先选择残血敌人');
}

/* ---------- 18. 异常状态：中毒回合扣血、麻痹跳过行动 ---------- */
{
  const st = initWorld();
  G.Battle.start(st, ['wolf'], () => {});
  G.Battle.applyStatus(st.hunter, 'poison', 3);
  const hp0 = st.hunter.hp;
  G.Battle.endRound();
  assert(st.hunter.hp < hp0, '中毒应在回合结束扣血');
  G.Battle.applyStatus(st.hunter, 'paralyze', 1);
  assert(G.Battle.isParalyzed(st.hunter), '麻痹状态应可查询');
}

/* ---------- 19. 装备被动与技能解锁 ---------- */
{
  const st = initWorld();
  st.hunter.level = 1;
  assert(G.GAME_DATA.skillPassive(1).bonusAtk === 0, '1 级无技能被动攻击');
  st.hunter.level = 3;
  assert(G.GAME_DATA.skillPassive(3).bonusAtk > 0, '3 级应解锁攻击被动');
}

/* ---------- 20. 地图碰撞与切换 ---------- */
{
  const w = G.World;
  w.state.map = 'town'; w.map = G.MAPS.get('town');
  const blocked = w.map.solidAt(0, 0);
  assert(typeof blocked === 'boolean', '碰撞查询应返回布尔值');
  const entrance = (w.map.structures || []).find(o => o.type === 'entrance');
  if (entrance && entrance.to) {
    const oldMap = w.state.map;
    w.tryEnter(entrance);
    assert(w.state.map !== oldMap || w.state.px === entrance.to.x, '入口应切换地图或移动到目标点');
  }
}

console.log('\n' + (failed === 0 ? 'PASS' : 'FAIL') + ': ' + passed + '/' + (passed + failed) + ' passed');
process.exit(failed ? 1 : 0);
