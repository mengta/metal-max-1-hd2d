/* maps.js — 三张原创瓦片地图：城镇、荒野、废弃工厂（布局重新设计，不复刻原作地图） */
(function (global) {
  'use strict';

  const townRows = [
    "######################",
    "#..........o.........#",
    "#.i..............T...#",
    "#.i..................#",
    "#..........R.........#",
    "#.o..............o...#",
    "#.........V..........#",
    "#.......R...........#",
    "#..................o.#",
    "#.S..................#",
    "#...............R...#",
    "#....................#",
    "#.........G..........#",
    "######################"
  ];

  const overRows = [
    "..............................",
    ".....RR....TT.................",
    "....RRRR....T.................",
    "..............................",
    "...g..g...s...s.....D........",
    "..gggg..g..s..ss...g.D.......",
    "...g..gg...s...s...ggg.......",
    "....gg.....s.....g.g.........",
    ".....g.....ssss.....g........",
    "...........s.................",
    "..T........s.......RR........",
    "...T.......s.....RRRR........",
    "...........s.................",
    "....g......s......g.........",
    "...gg....g.s.g...gg.........",
    "....g......s.....g..........",
    "..............................",
    ".........GG...................",
    "..............................",
    ".............................."
  ];

  const factoryRows = [
    "WWWWWWWWWWWWWWWWWWWW",
    "WFFFFFFWFFFFWFFFFFFW",
    "WFFFFFFWFFFFWFFFFFFW",
    "WFF..............FFW",
    "WFFFFFWFFFFFWFFFFFW",
    "WFFFFFWFFFFFWFFFFFW",
    "WFFFFFFFBBFFFFFFFFW",
    "WFFFFFWFFFFFWFFFFFW",
    "WFFFFFWFFFFFWFFFFFW",
    "WFF..............FFW",
    "WFFFFFWFFFFFWFFFFFW",
    "WFFFFFFF.........FFW",
    "WXFFFFFWFFFFFFFFFFFW",
    "WWWWWWWWWWWWWWWWWWWW"
  ];

  function normalize(rows) {
    const w = Math.max.apply(null, rows.map(function (r) { return r.length; }));
    return rows.map(function (r) { return (r + '#'.repeat(w)).slice(0, w); });
  }

  const MAPS = {
    town: {
      name: "边境小镇",
      theme: "town",
      rows: normalize(townRows),
      spawn: { x: 6, y: 6 },
      transitions: [
        { x: 9, y: 12, to: "overworld", tx: 12, ty: 17 }
      ],
      encounters: null
    },
    overworld: {
      name: "风沙荒野",
      theme: "wild",
      rows: normalize(overRows),
      spawn: { x: 12, y: 17 },
      transitions: [
        { x: 9, y: 17, to: "town", tx: 9, ty: 11 },
        { x: 23, y: 4, to: "factory", tx: 2, ty: 12 },
        { x: 24, y: 5, to: "factory", tx: 2, ty: 12 }
      ],
      encounters: "overworld"
    },
    factory: {
      name: "废弃机械工厂",
      theme: "dungeon",
      rows: normalize(factoryRows),
      spawn: { x: 2, y: 12 },
      transitions: [
        { x: 1, y: 12, to: "overworld", tx: 23, ty: 5 }
      ],
      encounters: "factory"
    }
  };

  MAPS.get = function (id) { return MAPS[id]; };
  MAPS.tileAt = function (map, x, y) {
    if (x < 0 || y < 0 || y >= map.rows.length || x >= map.rows[0].length) return '#';
    return map.rows[y][x];
  };

  global.MAPS = MAPS;
})(window);
