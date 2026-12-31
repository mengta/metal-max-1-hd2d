/* maps.js — 五张原创瓦片地图：城镇、荒野、废弃工厂、边陲驿站、西北废墟（布局重新设计，不复刻原作地图） */
(function (global) {
  'use strict';

  const townRows = [
    "######################",
    "#..........o.........#",
    "#.i..............T...#",
    "#.i..................#",
    "#....E.....R.........#",
    "#.o............K.o...#",
    "#.........V..........#",
    "#.......R...........#",
    "#..................o.#",
    "#.S........C.........#",
    "#...............R...#",
    "#....................#",
    "#........G...........#",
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

  // 边陲驿站（安全区小镇）：巡逻队员 P、流动商人 Q、车库 V、商店 S、客栈 i
  const outpostRows = [
    "######################",
    "#..........i.........#",
    "#.P..................#",
    "#....................#",
    "#....................#",
    "#.........V......Q..#",
    "#................S...#",
    "#....................#",
    "#....................#",
    "#.........X..........#",
    "######################"
  ];

  // 边境关隘（荒野通道，普通档遇敌）：哨长 N、瞭望兵 L、通往掩体的出口 X
  const gateRows = [
    "##########################",
    "#........................#",
    "#..N..............L......#",
    "#........................#",
    "#....R.......T...........#",
    "#....R.......T...........#",
    "#........................#",
    "#........................#",
    "#........................#",
    "#..........X.............#",
    "#........................#",
    "#..........X.............#",
    "#........................#",
    "##########################"
  ];

  // 地下掩体（旧时代机械设施，精英档遇敌）：隔墙 F / 墙 W、守卫触发 Z、入口 X
  const bunkerRows = [
    "WWWWWWWWWWWWWWWWWWWWWW",
    "WFF..........FFW....FFW",
    "WFF..........FFW....FFW",
    "WFFFFFWFFFFFW....FFFW",
    "WFF..........FFW....FFW",
    "WFF..........FFW....FFW",
    "WFFFFFFFWFFFFFFFWFFFW",
    "WFF..........FFW.....W",
    "WFF.....Z....FFW.....W",
    "WFF..........FFW.....W",
    "WXFFFFFFFFFFFFFFFWFFW",
    "WWWWWWWWWWWWWWWWWWWWWW"
  ];

  // 西北废墟（小型废墟区域，随机遇敌）：残垣 R、断墙 T、入口 X
  const ruinsRows = [
    "..............................",
    ".....RR....TT.................",
    "....RRRR....T.................",
    "..............................",
    "...R..R..........R..R........",
    "..RRRR..R..R....RRRR.R........",
    "...R..RR...R...R...RR.........",
    "....RR.....R.....R..R.........",
    ".....R.....RRRR.....R.........",
    "...........R.................",
    "..T........R.......RR........",
    "...T.......R.....RRRR........",
    "...........R.................",
    "..............................",
    "..........XX...................",
    ".............................."
  ];

  // 商队营地（安全区小镇）：营地护卫 A、营地向导 M、通往荒野的出口 X
  const campRows = [
    "######################",
    "#..........A.........#",
    "#....................#",
    "#.....M..............#",
    "#....................#",
    "#....................#",
    "#....................#",
    "#....................#",
    "#....................#",
    "#.........X..........#",
    "######################"
  ];

  // 风蚀瞭望台（荒野高台，普通档遇敌）：残垣 R、断墙 T、台顶侦察点、通往关隘的出口 X
  const watchRows = [
    "..............................",
    ".....RR....TT.................",
    "....RRRR....T.................",
    "..............................",
    "...R..R..........R..R........",
    "..RRRR..R..R....RRRR.R........",
    "...R..RR...R...R...RR.........",
    "....RR.....R.....R..R.........",
    ".....R.....RRRR.....R.........",
    "...........R.................",
    "..T........R.......RR........",
    "...T.......R.....RRRR........",
    "...........R.................",
    "..........XX..................."
  ];

  // 边境堡垒（安全区据点）：堡垒队长 H、矿道向导 J、通往废矿坑道的出口 X
  const fortRows = [
    "######################",
    "#..........J.........#",
    "#....................#",
    "#.H..................#",
    "#....................#",
    "#....................#",
    "#....................#",
    "#....................#",
    "#....................#",
    "#.........X..........#",
    "######################"
  ];

  // 废矿坑道（荒野废墟区域，精英档遇敌）：残垣 R、断墙 T、深处 Boss 触发 Z、回堡垒出口 X
  const mineRows = [
    "..............................",
    "..........X...................",
    ".....RR....TT.................",
    "....RRRR....T.................",
    "..............................",
    "...R..R..........R..R........",
    "..RRRR..R..R....RRRR.R........",
    "...R..RR...R...R...RR.........",
    "....RR.....R.....R..R.........",
    ".....R.....RRRR.....R.........",
    "...........R.................",
    "..T........R.......RR........",
    "...T.......R.....RRRR........",
    "...........R......Z.........."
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
        { x: 9, y: 17, to: "town", tx: 9, ty: 10 },
        { x: 23, y: 4, to: "factory", tx: 2, ty: 12 },
        { x: 24, y: 5, to: "factory", tx: 2, ty: 12 },
        { x: 8, y: 13, to: "outpost", tx: 10, ty: 9 },
        { x: 16, y: 10, to: "ruins", tx: 10, ty: 14 },
        { x: 20, y: 17, to: "gate", tx: 11, ty: 11 },
        { x: 5, y: 18, to: "camp", tx: 10, ty: 9 },
        { x: 26, y: 9, to: "fort", tx: 10, ty: 9 }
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
    },
    outpost: {
      name: "边陲驿站",
      theme: "town",
      rows: normalize(outpostRows),
      spawn: { x: 10, y: 9 },
      transitions: [
        { x: 10, y: 9, to: "overworld", tx: 8, ty: 13 }
      ],
      encounters: null
    },
    ruins: {
      name: "西北废墟",
      theme: "wild",
      rows: normalize(ruinsRows),
      spawn: { x: 10, y: 14 },
      transitions: [
        { x: 10, y: 14, to: "overworld", tx: 16, ty: 10 }
      ],
      encounters: "ruins"
    },
    gate: {
      name: "边境关隘",
      theme: "wild",
      rows: normalize(gateRows),
      spawn: { x: 11, y: 11 },
      transitions: [
        { x: 11, y: 11, to: "overworld", tx: 20, ty: 17 },
        { x: 11, y: 9, to: "bunker", tx: 1, ty: 10 },
        { x: 20, y: 5, to: "watch", tx: 10, ty: 13 }
      ],
      encounters: "gate"
    },
    bunker: {
      name: "地下掩体",
      theme: "dungeon",
      rows: normalize(bunkerRows),
      spawn: { x: 1, y: 10 },
      transitions: [
        { x: 1, y: 10, to: "gate", tx: 11, ty: 9 }
      ],
      encounters: "bunker"
    },
    camp: {
      name: "商队营地",
      theme: "town",
      rows: normalize(campRows),
      spawn: { x: 10, y: 9 },
      transitions: [
        { x: 10, y: 9, to: "overworld", tx: 5, ty: 18 }
      ],
      encounters: null
    },
    watch: {
      name: "风蚀瞭望台",
      theme: "wild",
      rows: normalize(watchRows),
      spawn: { x: 10, y: 13 },
      transitions: [
        { x: 10, y: 13, to: "gate", tx: 20, ty: 5 }
      ],
      encounters: "watch"
    },
    fort: {
      name: "边境堡垒",
      theme: "town",
      rows: normalize(fortRows),
      spawn: { x: 10, y: 9 },
      transitions: [
        { x: 10, y: 9, to: "overworld", tx: 26, ty: 9 },
        { x: 10, y: 1, to: "mine", tx: 10, ty: 1 }
      ],
      encounters: null
    },
    mine: {
      name: "废矿坑道",
      theme: "dungeon",
      rows: normalize(mineRows),
      spawn: { x: 10, y: 1 },
      transitions: [
        { x: 10, y: 1, to: "fort", tx: 10, ty: 9 }
      ],
      encounters: "mine"
    }
  };

  MAPS.get = function (id) { return MAPS[id]; };
  MAPS.tileAt = function (map, x, y) {
    if (x < 0 || y < 0 || y >= map.rows.length || x >= map.rows[0].length) return '#';
    return map.rows[y][x];
  };

  global.MAPS = MAPS;
})(window);
