# 第四轮实施报告：其他地图统一升级（工厂 / 地下掩体 / 驿站 / 营地 / 堡垒 / 废墟 / 关隘 / 瞭望台 / 矿道）

- 日期：2026-12-30
- 范围：为 `dungeon` 主题（废弃机械工厂、地下掩体）建立完整缓存渲染；补齐 `town` / `wild` 主题其余地图的地标与交互提示（商队营地、边境堡垒、边境关隘、风蚀瞭望台、废矿坑道、西北废墟、边陲驿站）；修复第 1~3 轮遗留的荒野 NPC 不显示、矿道 Boss 触发点不可见、关隘双出口叠压、无字符出口不可见等问题；新增 dungeon 飘尘与玩家环光。
- 不改变地图 `rows`、碰撞表 `SOLID`、transitions 坐标、任务触发与存档。
- 上一轮：`docs/round-3-report.md`（提交 `84c8efa`）
- 对比截图：改造前 `test/visual/screens/round4_before/`，改造后 `test/visual/screens/round4/`（固定场景由 18 个扩充至 23 个，新增 `gate / watch / camp / fort / mine`）

---

## 一、修改清单

| 文件 | 修改内容 |
|---|---|
| `js/render/environment.js` | 新增 `buildDungeon`：金属地板缓存（噪声基底 + 网格接缝 + 铆钉/油渍）、墙体顶面/侧面/投影分色、机柜/油桶/货箱、Boss 机器与掩体核心触发点、出口楼梯、顶灯/应急灯点光源；`getGround` 接入 `dungeon` 主题；新增 dungeon 远景背景；新增荒野 NPC 绘制（修复 N/L 等 NPC 不可见）、瞭望台 `drawWatchtower`、矿洞入口 `drawMineVent`、矿车轨道与矿车、荒野地下入口 `drawWildBunkerEntrance`、小型路标 `drawTrailSign`、按 transition 目标区分出口样式；城镇侧新增 `drawTownHatch`、营地帐篷/篝火/货堆/旗帜、堡垒哨塔/沙袋/补给/旗帜、营地与堡垒内部便道及路灯；修复堡垒→矿道出口提示并对相邻出口去重 |
| `js/render/particles.js` | 新增 `dungeon` 主题环境粒子：少量冷色上浮尘埃（Medium 8 / High 14 / Low 0），数量受限 |
| `js/world.js` | `dungeon` 主题注册玩家周身弱环光（统一走 Lighting），保障暗处角色可读 |
| `test/visual/capture.js` | 新增 5 个固定地图场景：`gate (11,7)`、`watch (10,8)`、`camp (10,6)`、`fort (10,6)`、`mine (10,8)`，共 23 个场景 |
| `test/visual/perf-check.js` | 增加工厂/地下掩体缓存构建耗时与单帧渲染耗时检查 |
| `test/visual/screens/round4_before/*` | 其余地图改造前对照截图 |
| `test/visual/screens/round4/*` | 第四轮 23 个固定场景截图 |
| `docs/round-4-report.md` | 本报告 |

未改动：`js/maps.js`、`js/data.js`、`js/save.js`、`js/battle.js`、`js/sprites.js`、`js/render/lighting.js`、`js/render/post-processing.js`、`style.css`。

---

## 二、改造前问题与修复

### 2.1 废弃机械工厂 / 地下掩体（dungeon 主题）

- 改造前（`round4_before/factory_3x.png`、`bunker_3x.png`）：仍沿用旧瓦片渲染——地面是每格一个 2×2 点的纯色平面；`W` 墙体与背景同色，读作黑洞；`B` 只是橙框双色方块；`X` 是青色方块；右侧/底部露出纯黑；无光照、无粒子、无道具。
- 改造后（`round4/factory_3x.png`、`bunker_3x.png`）：
  - 金属地板：大尺度明暗 + 网格接缝 + 铆钉 + 油渍/锈斑，`F` 房间与 `.` 通道有细微区分；
  - 墙体：顶面亮 / 面向通道的立面暗 + 横缝 + 底部投影，按相邻关系生成边缘高光/暗边，形成体积；
  - 工厂：顶灯暖色光池、机柜/油桶/板条箱、双列 Boss 机器触发点（带橙色警示灯）；
  - 掩体：冷色应急灯、掩体核心触发点（金属基座 + 红色核心 + 管线 + 警示地垫）、青色出口楼梯；
  - 视口外由暗色岩面背景 + 地台边缘投影衔接，不再出现纯黑空洞；
  - 新增冷色上浮飘尘与玩家周身弱环光，暗处角色仍可辨认。

### 2.2 商队营地

- 改造前（`round4_before/camp_3x.png`）：只有空旷沙地和 2 个 NPC、1 个出口牌，缺乏“营地”识别度。
- 改造后（`round4/camp_3x.png`）：3 顶帆布帐篷、石圈篝火（带闪烁暖光点源）、木箱/油桶货堆、两面旗杆、内部便道、出口两侧路灯；NPC、玩家与出口保持在中心区域，不被遮挡。

### 2.3 边境堡垒

- 改造前（`round4_before/fort_3x.png`）：同样为空旷沙地 + 2 个 NPC + 出口牌；通往矿道的出口（坐标 (10,1)，无 X 字符）完全无提示。
- 改造后（`round4/fort_3x.png`）：混凝土哨塔（射击孔 + 沙袋护墙 + 天线 + 旗帜 + 红色警示灯）、顶部通往矿道的金属阶梯入口、底部出口两侧沙袋防线、补给箱堆、双旗、内部便道与路灯。

### 2.4 边境关隘 / 风蚀瞭望台 / 废矿坑道 / 西北废墟 / 边陲驿站 / 风沙荒野

- **修复荒野 NPC 不可见**：第 1 轮的主题构建器未绘制 NPC 字符；本轮补齐后，关隘的哨长 N、瞭望兵 L 等 NPC 正常显示，头顶交互菱形提示一致。
- **边境关隘**：新增瞭望台木塔地标（与瞭望兵 L 同区域）、通往掩体的混凝土入口（冷光 + 台阶 + 警示条纹）、通往荒野/瞭望台的小型路标，修复原先两个 X 出口叠压成双招牌的问题。
- **风蚀瞭望台**：新增地图中部主瞭望塔（木架、平台、铁皮顶棚、侦察镜、爬梯、冷色镜片微光）。
- **废矿坑道**：新增横向矿车轨道、枕木、矿车、支护木架；Boss 触发点 Z 改为矿洞入口造型（支护木架 + 洞内红光 + 矿车），与地牢风格保持同一像素语言。
- **西北废墟 / 边陲驿站**：沿用第 1 轮主题构建器，本轮补齐实际 transition 位置的出口提示，画面风格与其他地图保持一致。
- **风沙荒野**：为全部 8 个实际 transition 位置补充提示——通往工厂为地下入口，通往荒野地点为小型路标，通往城镇/据点为小房顶图标路标；相邻同目标出口（如工厂双格）只保留一个主标记，避免视觉噪声。

### 2.5 出口/提示系统修正

- 荒野与城镇地图统一按 `map.transitions` 判定出口样式：
  - 目标为 `dungeon` → 地下入口 / 阶梯；
  - 目标为 `town` → 城镇/据点路牌；
  - 目标为 `wild` → 小型荒野路标；
  - 同一出口的伴格只绘制地面磨损痕迹。
- 城镇中无 G/X 字符的 transition（如堡垒→矿道）在紧邻已有 X 出口时复用原标记，否则补一个石砌地下阶梯入口。

---

## 三、截图验证

| 场景 | 改造前 | 改造后 |
|---|---|---|
| 废弃机械工厂 | `screens/round4_before/factory_3x.png` | `screens/round4/factory_3x.png` |
| 地下掩体 | `round4_before/bunker_3x.png` | `round4/bunker_3x.png` |
| 商队营地 | `round4_before/camp_3x.png` | `round4/camp_3x.png` |
| 边境堡垒 | `round4_before/fort_3x.png` | `round4/fort_3x.png` |
| 边境关隘 | `round4_before/gate_3x.png` | `round4/gate_3x.png` |
| 风蚀瞭望台 | `round4_before/watch_3x.png` | `round4/watch_3x.png` |
| 废矿坑道 | `round4_before/mine_3x.png` | `round4/mine_3x.png` |
| 风沙荒野 | `round3/overworld_3x.png` | `round4/overworld_3x.png` |

<img src="../test/visual/screens/round4/factory_3x.png" width="768" alt="第四轮 废弃机械工厂">

<img src="../test/visual/screens/round4/bunker_3x.png" width="768" alt="第四轮 地下掩体">

<img src="../test/visual/screens/round4/camp_3x.png" width="768" alt="第四轮 商队营地">

<img src="../test/visual/screens/round4/fort_3x.png" width="768" alt="第四轮 边境堡垒">

<img src="../test/visual/screens/round4/gate_3x.png" width="768" alt="第四轮 边境关隘">

<img src="../test/visual/screens/round4/mine_3x.png" width="768" alt="第四轮 废矿坑道">

---

## 四、逐项回答（问题 / 原因 / 截图验证 / 像素风格 / 性能 / 玩法）

| 改动 | 原画面问题 | 为什么能改善 | 截图验证 | 损害像素风格？ | 性能影响 | 影响玩法？ |
|---|---|---|---|---|---|---|
| dungeon 地面/墙体缓存 | 纯色平面 + 墙体与背景同色读作黑洞 + 视口外黑边 | 地板网格/铆钉/油渍 + 墙体顶侧分色投影 + 主题背景延伸 | 是 | 否：全部硬边像素绘制 | 首次构建 7.5ms / 5.2ms（一次性），每帧 1 次 drawImage | 否：瓦片语义不变 |
| 工厂/掩体点光源 + 飘尘 + 玩家环光 | 无光照、无粒子，整体过暗 | 统一 Lighting 注册顶灯/应急灯/触发点灯；粒子池上限 8~14；玩家弱环光保证可读 | 是 | 否 | 每帧 1~2ms 渲染（见下） | 否：Lighting 仅绘制 |
| 营地/堡垒地标 | 空旷沙地，无安全区氛围 | 帐篷/篝火/哨塔/沙袋/旗帜 + 内部便道 + 路灯统一 town 语言 | 是 | 否 | 烘焙进缓存 | 否：装饰不占碰撞格 |
| 荒野 NPC / 触发点 / 瞭望塔 / 矿道 / 入口与路标 | NPC 不可见、Boss 触发点不可见、X 双牌叠压、无字符出口无提示 | 补齐 NPC 与触发点绘制；按 transition 目标区分入口/路牌，小地图小标记避免噪声 | 是 | 否 | 烘焙进缓存；每张图至多 1~2 个额外点光 | 否：交互仍由原瓦片字符与 transitions 判定 |

---

## 五、性能影响

复测命令：`node test/visual/perf-check.js`（无头 Chrome，软件光栅，384×216）

| 指标 | 本轮实测 |
|---|---|
| 地面缓存一次性构建 | 城镇 ~18.8ms / 荒野 ~32ms / 工厂 ~7.5ms / 掩体 ~5.2ms |
| 单帧渲染 Medium | 城镇 ~1.02ms / 荒野 ~2.15ms / 工厂 ~2.08ms / 掩体 ~1.97ms |
| 荒野 High | ~1.32ms |
| 环境粒子（20 秒模拟） | 28（风沙中档固定上限内） |
| 连续 200 次爆发 | 92（环境 28 + 爆发池上限 64），静置后回 28 |
| Boss 战 180 帧峰值 | 特效 2、飘字 2、爆发粒子 22 |

所有地图缓存均为首次进入时一次性构建，之后逐帧仅 1 次 `drawImage`；未新增每帧离屏 Canvas 或逐像素运行时计算；Low 画质关闭粒子/光照/后处理时逻辑正常。

---

## 六、测试与回归

- 语法检查：`node --check` 全部修改脚本通过。
- 冒烟测试：`node test/visual/run-smoke.js` → **58/59 PASS**，与审计基线一致；唯一失败仍为既有 `1e` 用例（`se:null` 期望未同步），本轮未引入新失败。
- 视觉截图：`node test/visual/capture.js test/visual/screens/round4` → 23 个固定场景全部采集成功（新增 gate/watch/camp/fort/mine）。
- 对照：`round4_before/` 保留改造前画面，`round1~3` 保留此前各轮，可逐场景对比。

---

## 七、尚未解决的问题（第五轮）

1. **主菜单**：面板底边 228 > 216，`返回`不可见；缺少背景压暗与像素面板风格。
2. **商店**：底部提示文字压在第 5/6 行商品上；缺少图标与价格对齐。
3. **车库**：提示文字与“底盘租赁/离开车库”重叠且末项裁切；缺少战车预览。
4. **标题画面**：文字压落日、对比不足、无远景层次与动态。
5. **UI 整体像素化**：当前面板为纯色矩形 + 系统无衬线字体，未复用九宫格像素面板与统一选中/禁用状态；后处理可补充统一调色/暗角微调。
