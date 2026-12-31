# 游戏素材资源库使用说明

> 面向美术 / 技术 / AI Agent 的本地素材库。当前已接入 **Kenney CC0 1.0** 开放素材 7 个包、14 条索引素材，覆盖荒漠、坦克、建筑、洞窟、工厂、角色单位六类。

---

## 一、目录结构

```
assets/
├── raw/                        # 原始素材（只读，保留原始压缩包 + 官方解压内容与包内 License 文件）
│   ├── kenney-top-down-tanks/  #   坦克 5 色 + 油桶 + 沙地/泥土/草地/树（94 文件）
│   ├── kenney-top-down-shooter/#   公路/沙地瓦片 524 块 + 角色/武器（602 文件）
│   ├── kenney-tiny-town/       #   16px 城镇图集 + 132 单块（142 文件）
│   ├── kenney-tiny-city/       #   16px 城市图集 + 132 单块
│   ├── kenney-tiny-dungeon/    #   16px 地下城图集 + 132 单块
│   ├── kenney-tiny-factory/    #   16px 工厂图集 + 132 单块
│   └── kenney-tiny-battle/     #   16px 战斗单位/建筑/载具图集 + 198 单块
├── filtered/                   # 筛选素材（从 raw 复制出的候选，按类别分目录：tank/desert/building/cave）
├── processed/                  # AI 或工具处理产物（切片、生成的 Sprite/Animation 配置等）
│   └── dungeon-tileset-16/     #   示例：132 帧切片 + sprite-config.json/.js
├── previews/                   # 预览图
│   ├── <asset-id>.png          #   单素材最近邻放大预览（最长边 ≤ 160px）
│   ├── sheet-<category>.png    #   分类拼图（含 id 标注）
│   └── index.html              #   ★ 预览画廊（打开即看全部素材、许可与来源）
├── sources/
│   └── sources.md              #   来源与许可记录（逐包核验依据）
└── index/
    ├── assets.manifest.json    # ★ Asset Manifest 标准（素材元数据/许可/状态/验证记录）
    └── index.json              # 检索索引（byCategory / byTag / byLicense / byStatus / ids）
```

配套工具：

```
tools/
├── asset-cli.js                # 零依赖 CLI：scan / index / search / show / license-report / validate
├── asset_preview.py            # 预览图 + 分类拼图 + 画廊 HTML（Pillow，最近邻）
└── asset_slice.py              # 图集切片 + Sprite/Animation 配置生成（Pillow，最近邻）
test/
├── asset-preview.html          # 接入前后对比页（Mockup harness）
└── visual/asset-preview-capture.js   # 自动生成对比截图
test/visual/screens/asset-integration/  # 接入前后对比截图产物
```

---

## 二、Asset Manifest 标准

文件：`assets/index/assets.manifest.json`（schemaVersion 1）。字段定义：

| 字段 | 说明 |
|---|---|
| `id` | 素材唯一 ID（kebab-case） |
| `pack` | 所属素材包 ID（对应 `packs[]`） |
| `category` | 类别：`tank` / `desert` / `building` / `cave` / `factory` / `character` / `decoration` |
| `style` | 风格描述（如 `top-down pixel 16px`） |
| `file` | 原始文件相对路径（相对仓库根） |
| `size` | `{ w, h }` 像素尺寸（原图，非缩放后） |
| `frames` | 角色/动画帧信息数组（当前为空的素材无帧定义） |
| `tileset` | Tileset 信息：`tileSize`、`columns`、`rows`、`files`、`layoutNote`、`individualTiles` |
| `tags` | 检索标签（关键词） |
| `commercial` | 是否允许商用（取自包级许可，非网站 Free 标签） |
| `importStatus` | `raw` → `reviewed` → `validated` → `integrated` / `rejected` |
| `validation` | 接入验证记录：类别、阶段、接入前/后截图路径、备注 |
| `notes` | 美术/技术备注（尺寸适配建议、替换风险等） |
| `packs[].source` | 原始页面 URL、本地 zip 路径、下载日期 |
| `packs[].license` | SPDX、许可名称/URL、商用、署名要求、核验依据（包内 License 文件路径） |

状态定义（见 manifest `statusDefs`）：`raw` 未审阅；`reviewed` 来源/许可/尺寸已核验；`validated` 接入验证（mockup 对比）通过、待用户确认；`integrated` 已接入游戏（须经确认 + 视觉回归）；`rejected` 不采用。

---

## 三、素材检索

### 3.1 CLI（推荐）

```bash
# 按关键词
node tools/asset-cli.js search --q desert
# 按类别
node tools/asset-cli.js search --category tank
# 按风格
node tools/asset-cli.js search --style "16px"
# 按尺寸（最小宽度）
node tools/asset-cli.js search --min-w 100
# 按许可证
node tools/asset-cli.js search --license CC0-1.0
# 按导入状态
node tools/asset-cli.js search --status validated
# 查看单项完整元数据
node tools/asset-cli.js show tank-green
# 许可合规报告
node tools/asset-cli.js license-report
# 清单完整性校验
node tools/asset-cli.js validate
```

### 3.2 索引 JSON

`assets/index/index.json` 提供 `byCategory` / `byTag` / `byLicense` / `byStatus` / `ids` 五个映射，便于程序或 Agent 直接读取。
示例（Python）：

```python
import json
idx = json.load(open('assets/index/index.json', encoding='utf-8'))
print(idx['byCategory']['tank'])          # 坦克类素材 id 列表
print(idx['ids']['desert-sand-ground'])   # 完整元数据
```

### 3.3 预览图筛选

用浏览器打开 **`assets/previews/index.html`**（预览画廊）：每张卡片含像素放大预览、类别、尺寸、许可 SPDX、是否商用、来源包；分类拼图 `sheet-<category>.png` 适合快速人工筛选。

---

## 四、四类资源接入验证（已完成）

| 类别 | 代表素材 | 许可 | 验证方式 | 接入前（游戏实机） | 接入后（Mockup） |
|---|---|---|---|---|---|
| 坦克 | `tank-green`（Kenney Top-down Tanks, 75×70） | CC0-1.0 商用✓ | 0.5× 最近邻降采样至 37×35 放入 384×216 荒漠场景 | `test/visual/screens/asset-integration/before_programmatic_overworld.png` | `.../after_imported_wild_tank.png` |
| 荒漠 | `desert-sand-ground`（128×128 无缝）+ `wild-road-tileset`（tile_05 土路） | CC0-1.0 商用✓ | 沙地无缝平铺 + 土路带 + 树/油桶 | 同上 | 同上 |
| 建筑 | `town-tileset-16`（192×176 图集，16px 瓦片 1:1） | CC0-1.0 商用✓ | 384×216 画布 3× 最近邻展示图集 | `.../before_programmatic_town.png` | `.../after_imported_town_tilemap.png` |
| 洞窟 | `dungeon-tileset-16`（192×176 图集，16px） | CC0-1.0 商用✓ | 同上；另已切片 132 帧生成 sprite-config | `.../before_programmatic_bunker.png` | `.../after_imported_cave_tilemap.png` |

整体对比页截图：`test/visual/screens/asset-integration/comparison_full.png`。
复现命令：`node test/visual/asset-preview-capture.js`（需本机 Chrome/Edge，零 npm 依赖）。

> 状态更新：上述 4 类接入验证已完成并已按用户确认进入游戏替换（工厂/矿道/城镇建筑/荒野土路），详见 `docs/asset-replacement-report.md`；Manifest 中对应素材状态为 `integrated`，评估后未采用的坦克/无缝沙地标记为 `rejected` 并附原因。设置页可一键切换「素材：导入/原创」。

> 说明：接入后画面为 **Mockup 验证**（用导入素材在相同 384×216 逻辑分辨率下组合），**未替换游戏内现有资源**；`importStatus` 标记为 `validated`（接入验证通过，待确认）。正式替换需用户确认后走视觉回归流程。

---

## 五、新增素材流程

1. 下载原始包到 `assets/raw/<pack-id>/`（保留 zip 与解压内容，不覆盖）。
2. 核对包内 `License.txt` / `LICENSE` 全文与官方页面，登记到 `assets/sources/sources.md` 与 manifest `packs[]`（禁止仅凭网页 Free 标签判定商用）。
3. 在 manifest `assets[]` 增加条目（类别/尺寸/tileset/标签/状态 `reviewed`）。
4. `node tools/asset-cli.js scan` → `node tools/asset-cli.js index` → `python tools/asset_preview.py` → `node tools/asset-cli.js validate`。
5. 如需切片/动画：`python tools/asset_slice.py --id <assetId>`，检查 `assets/processed/<id>/sprite-config.json`。
6. 变更游戏资源必须经用户确认，并在 `test/visual/screens/` 生成修改前后对比 + 跑 `run-smoke.js` 等回归。

---

## 六、许可与合规

- 已接入 7 个 Kenney 包全部为 **CC0 1.0**（公共领域贡献，允许个人/教育/商业使用，署名可选），核验依据为包内 `License.txt` 与官方预览图 `PUBLIC DOMAIN` 徽标，详见 `assets/sources/sources.md`。
- 未引入任何《重装机兵》原版受版权保护的素材；现有游戏自绘素材为原创程序化像素。
- OpenGameArt / itch.io / GitHub 合集 / Pixel Atlas 的调研结论与未引入原因已记录在 `sources.md`（许可混杂，需要逐素材核对）。

---

## 七、约束遵守说明

| 约束 | 执行情况 |
|---|---|
| 不复制《重装机兵》原版素材 | ✅ 仅 Kenney CC0 素材 + 项目原创自绘 |
| 不凭 Free 标签判商用 | ✅ 逐包核对包内 License 文件 |
| 每个素材记录来源与授权 | ✅ manifest `packs[].source/license` + `sources.md` |
| 原始素材不覆盖 | ✅ 全部只写入 `assets/raw/` 新目录；工具只读 raw |
| 像素清晰、无未评估模糊缩放 | ✅ 全部工具使用最近邻；导入评估标注缩放倍数（tank 0.5× 评估、road 4:1 标注） |
| 不破坏 Canvas 2D 架构 | ✅ 未改动任何游戏源码（js/、index.html 均未改） |
| 不随意改玩法/碰撞/移动/存档 | ✅ 同上 |
| Agent 不得未经确认替换关键资源 | ✅ 状态止于 `validated`，仅在 mockup harness 验证 |
