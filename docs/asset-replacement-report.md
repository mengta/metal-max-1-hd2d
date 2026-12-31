# 游戏资源替换验收报告（Kenney CC0 · 首批接入）

- 日期：2026-12-30
- 触发：用户确认「进入游戏资源替换」
- 素材来源：`assets/index/assets.manifest.json`（全部 CC0 1.0，允许商用、署名可选，核验记录见 `assets/sources/sources.md`）
- 替换前基线截图：`test/visual/screens/final/`（26 场景）
- 替换后截图：`test/visual/screens/asset-replace/`（26 场景）

---

## 一、替换清单（4 类素材已进入游戏）

| 类别 | 素材 ID | 游戏内位置 | 实现方式 | 缩放 | License |
|---|---|---|---|---|---|
| 工厂 | `factory-tileset-16` | 废弃机械工厂（`map: factory`） | 新增 `buildFactoryImported`：暖色金属地板 (0,0/1,0)、斜纹维护通道 (2,0)、钢青警示墙 (0,1/2,1)、木箱/机器道具；保留原有 B 触发机器与 X 出口叠层、顶灯与警示灯 | 1:1（16px 原生） | CC0-1.0 |
| 洞窟 | `dungeon-tileset-16` | 废矿坑道（`map: mine`，主题改为 `dungeon`） | 新增 `buildMineImported`：土色地砖 (0,4~3,4/5,4)、灰蓝石砖墙 (9,4/10,4/11,4)、火把 (5,2) + 暖光、木门出口 (9,1) + 冷光、稀疏木箱/陶罐；保留 Z 矿洞入口叠层 | 1:1（16px 原生） | CC0-1.0 |
| 建筑 | `town-tileset-16` | 边境小镇 / 边陲驿站（`buildTown` 内的客栈/车库/商店） | 整栋建筑替换：房屋 A（48×64，cols0-2,rows4-7）→ 客栈；房屋 B（32×64，cols4-5,rows4-7）→ 车库/商店（叠加原有扳手/金币招牌、遮阳篷、警示条、暖光）；空间不足时自动回退程序建筑 | 1:1（16px 原生） | CC0-1.0 |
| 荒漠 | `wild-road-tileset`（tile_05） | 风沙荒野等 `wild` 主题地图的沙土小径 | 64×64 土路瓦片按 **4:1 最近邻降采样**为 16×16 并调色（乘色 #b99a72 + 暖暗罩），作为 Canvas Pattern 沿原有小径折线连续铺设；保留原小径外形/边缘/车辙逻辑 | 4:1 最近邻（已评估） | CC0-1.0 |

### 接入前 / 接入后对比

| 场景 | 接入前 | 接入后 |
|---|---|---|
| 废弃机械工厂 | `test/visual/screens/final/factory_3x.png` | `test/visual/screens/asset-replace/factory_3x.png` |
| 废矿坑道 | `test/visual/screens/final/mine_3x.png` | `test/visual/screens/asset-replace/mine_3x.png` |
| 边境小镇 | `test/visual/screens/final/town_3x.png` | `test/visual/screens/asset-replace/town_3x.png` |
| 边陲驿站 | `test/visual/screens/final/outpost_3x.png` | `test/visual/screens/asset-replace/outpost_3x.png` |
| 风沙荒野（土路） | `test/visual/screens/final/overworld_3x.png` | `test/visual/screens/asset-replace/overworld_3x.png` |

<img src="../test/visual/screens/asset-replace/factory_3x.png" width="768" alt="接入后 废弃机械工厂">

<img src="../test/visual/screens/asset-replace/mine_3x.png" width="768" alt="接入后 废矿坑道">

<img src="../test/visual/screens/asset-replace/town_3x.png" width="768" alt="接入后 边境小镇">

<img src="../test/visual/screens/asset-replace/overworld_3x.png" width="768" alt="接入后 风沙荒野（土路纹理由导入素材替换）">

### 视觉走查结论

- **工厂**：从程序化暗色金属板升级为 Kenney 暖色旧化地板 + 斜纹通道 + 钢青警示墙 + 机器/木箱道具，房间/通道/墙体可辨识，整体经 0.16 暗罩压入地牢氛围；B 触发机器与 X 出口保持原位可读。
- **矿道**：由原「沙地 + 残垣」升级为土色地砖 + 石砖墙 + 火把暖光 + 木门出口的真实矿道感，主题切换为 dungeon 后获得冷色环境光与暗角，同时保留沙土暖调地砖与废土色板协调。
- **城镇 / 驿站**：客栈/车库/商店替换为 Kenney 16px 整栋建筑（坡屋顶、门窗、砖木墙），并保留原有功能招牌（床铺/扳手/金币）、遮阳篷、警示条、暖色点光与接触阴影；建筑高度依赖地图空间，驿站内位于顶行的客栈自动回退原程序建筑，避免裁切。
- **荒野土路**：土路瓦片作为 Pattern 铺入原小径，路面更细腻（碎石颗粒、车辙感），颜色经调色与沙地协调，不影响移动与碰撞。

---

## 二、评估后未替换的资源（记录原因）

| 素材 | 评估结论 | 原因 |
|---|---|---|
| `tank-green` / `tank-red` / `tank-beige` / `tank-dark`（75×70） | 不替换玩家战车，`importStatus: rejected`（保留为参考/可选皮肤备选） | Kenney 坦克为扁平卡通色块（矩形车体 + 圆炮塔 + 方舱盖，4 色），缺少现有三底盘自绘战车的炮塔/履带/焊线/铆钉/主副炮细节与 1px 描边层级；世界内 0.5× 后仍 37×35 大于 16px 瓦片网格，替换会降低像素精细度并破坏三底盘辨识度。 |
| `desert-sand-ground` / `desert-dirt-ground`（128×128 无缝） | 不替换沙地底纹，`importStatus: rejected` | 大块扁平多边形图案，与现有沙丘抖动/残骸/建筑暖沙色板不统一，替换会显著降低现有沙地层次；荒漠类改以土路瓦片（tile_05）接入。 |

说明：这两项在上一阶段已完成 Mockup 接入验证；本阶段基于「是否真正提升/不破坏统一像素美术」的验收标准决定不进入游戏，记录在 manifest `rejection` 字段。

---

## 三、可回退开关（设置 → 素材）

- 设置项：`声音`（设置）页面新增「**素材：导入 / 原创**（回车切换）」。
- 默认：`imported`（使用导入素材）。
- 切换为 `原创` 时：立即清空 ENV 地面缓存，工厂/矿道/城镇/荒野土路全部回退到替换前的程序化绘制（已验证两种模式均可正常构建并渲染）。
- 持久化：`SAVE.getSettings().assetsSkin`（`'imported' | 'classic'`），旧设置自动补齐默认值，存档结构不受影响。

---

## 四、修改文件

| 文件 | 修改内容 |
|---|---|
| `js/render/imported-assets.js`（新增） | 预加载 Kenney CC0 素材（tiny-factory / tiny-town / tiny-dungeon / 土路 tile_05），全部最近邻绘制；提供 `isReady / enabled / refresh / getRoadPatternTile`；加载完成后自动使 ENV 缓存失效重建 |
| `js/render/environment.js` | 新增 `importedImg` / `drawKenneyHouse`；新增 `buildFactoryImported`（工厂）与 `buildMineImported`（矿道）；`drawInn/drawGarage/drawShop` 增加 Kenney 房屋分支并保留灯光/招牌叠层与程序回退；`drawWildRoadTiles` 主路面支持导入土路 Pattern；新增 `invalidateCache`；`getGround` 按 mapId 分派导入/回退构建器 |
| `js/maps.js` | `mine` 地图 `theme: "wild"` → `"dungeon"`（仅视觉主题：光照/后处理/战斗背景；地图 rows/碰撞/transitions/遭遇不变） |
| `js/save.js` | 新增全局设置 `assetsSkin: 'imported' \| 'classic'`（归一化、旧设置兼容） |
| `js/world.js` | 设置页新增「素材：导入/原创」条目与切换处理（键盘+点击），切换时刷新 ENV 缓存；新增 `assetSkin()` |
| `index.html` / `test/smoke.html` | 引入 `js/render/imported-assets.js` |
| `test/visual/capture.js` / `perf-check.js` | 采集/性能测量前等待导入素材加载完成 |
| `assets/index/assets.manifest.json` / `index.json` | 4 项素材状态更新为 `integrated`（记录 target/note），2 项评估未采用标记 `rejected` + 原因；重建索引 |
| `test/visual/screens/asset-replace/*` | 替换后 26 个固定场景截图 |
| `docs/asset-replacement-report.md` | 本报告 |

未改动：玩家/敌人/Boss 精灵（`js/sprites.js`）、战斗逻辑（`js/battle.js`）、地下掩体/城镇/营地/堡垒的非建筑程序绘制、碰撞表、任务触发、存档槽结构、移动/输入/全屏逻辑。

---

## 五、回归与性能

| 回归项 | 结果 |
|---|---|
| 功能冒烟 `run-smoke.js` | **58/59 PASS**（唯一失败为既有 `1e` 用例，与本次替换无关） |
| 场景衔接 `check-transitions.js` | **21/21 PASS** |
| 自适应/全屏 `check-fullscreen.js` | **7/7 PASS** |
| 皮肤切换验证 | 默认导入 ✓ / classic 关闭导入并回退渲染工厂+矿道 ✓ / 切回导入 ✓ |
| 素材清单 `asset-cli validate` | OK（14 assets，4 integrated / 2 rejected / 其余 reviewed） |
| 视觉回归截图 | 26 场景全部采集成功（`screens/asset-replace`） |

性能（`perf-check.js`，无头 Chrome 软件光栅）：

| 指标 | 数值 |
|---|---|
| 地面缓存构建 | 城镇 ~19ms / 荒野 ~40ms / 工厂 ~2.4ms（导入瓦片绘制更快）/ 掩体 ~13ms |
| 单帧渲染 Medium | 城镇 ~3.4ms / 荒野 ~2.1ms / 工厂 ~5.2ms / 掩体 ~3.3ms |
| 粒子上限 / Boss 战峰值 | 不变（环境 28 / 爆发池 64；特效 2 / 飘字 2 / 粒子 25） |

所有导入素材绘制均为 `imageSmoothingEnabled=false` 的最近邻，无模糊缩放；替素材全部烘焙进原有一次性地面缓存，渲染架构仍为 Canvas 2D + 384×216 逻辑分辨率。

---

## 六、约束遵守

- 未复制《重装机兵》原版素材；仅使用已核验 CC0 1.0 的 Kenney 素材。
- 原始素材 `assets/raw/**` 未被修改；游戏源码中的原有程序化绘制全部保留为回退路径。
- 未改变地图 rows/碰撞/任务触发/存档兼容/角色移动/战斗数值。
- 像素清晰：16px 原生 1:1；土路 4:1 最近邻降采样已在替换前评估。
- Agent 未经确认未发现自己替换：本次替换仅在用户明确确认「进入游戏资源替换」后实施。
