# Agent 素材库接入文档（AI Agent 使用指南）

> 本文件说明 AI Agent 如何**查找素材、读取元数据、生成导入建议、自动创建 Sprite/Animation 配置、提出场景替换方案**，以及必须遵守的安全边界。

---

## 一、Agent 可用的资源与命令

| 能力 | 入口 | 读/写 |
|---|---|---|
| 素材清单（唯一权威） | `assets/index/assets.manifest.json` | 读（写需遵守新增流程） |
| 检索索引 | `assets/index/index.json` | 读 |
| 命令行检索 | `node tools/asset-cli.js search ...` / `show <id>` | 读 |
| 许可核验 | `node tools/asset-cli.js license-report` / `validate` | 读 |
| 预览 | `assets/previews/index.html`、`assets/previews/<id>.png` | 读 |
| 切片 / 配置生成 | `python tools/asset_slice.py --id <id>` | 写 `assets/processed/<id>/` |
| 预览生成 | `python tools/asset_preview.py [--only <id>]` | 写 `assets/previews/` |
| 接入前后对比 | `node test/visual/asset-preview-capture.js` | 写 `test/visual/screens/asset-integration/` |
| 游戏回归 | `node test/visual/run-smoke.js`、`capture.js`、`perf-check.js` | 读/写截图产物 |

**Agent 禁止直接修改** `assets/raw/`、`js/`、`index.html`、`js/maps.js`、`js/data.js`、`js/save.js` 等关键游戏资源，除非用户明确确认（见第六节）。

---

## 二、检索素材（Agent 调用示例）

### 2.1 关键词 / 类别 / 风格 / 尺寸 / 许可证

```bash
node tools/asset-cli.js search --q tank
node tools/asset-cli.js search --category desert
node tools/asset-cli.js search --style "16px"
node tools/asset-cli.js search --min-w 100 --max-w 200
node tools/asset-cli.js search --license CC0-1.0
node tools/asset-cli.js search --status validated
```

输出示例：

```
found 4 asset(s):
  tank-green               [tank] 75x70  CC0-1.0  validated
    assets/raw/kenney-top-down-tanks/PNG/Tanks/tankGreen.png
```

### 2.2 读取元数据

```bash
node tools/asset-cli.js show dungeon-tileset-16
```

返回 JSON：`id / pack / category / style / file / size / tileset / tags / commercial / importStatus / validation / notes / license（含商用与署名）/ packSource`。

或在代码中读取 `assets/index/index.json`：

```python
import json
idx = json.load(open('assets/index/index.json', encoding='utf-8'))
candidates = [idx['ids'][i] for i in idx['byTag'].get('desert', [])]
for a in candidates:
    print(a['id'], a['size'], a['commercial'], a['importStatus'])
```

### 2.3 判断可用性的四步检查（Agent 必须执行）

1. `license.spdx` 在 `manifest.licensePolicy.allowedSpdx` 内（当前仅 CC0-1.0 等 5 种白名单）。
2. `license.commercial === true` 且 `license.verifiedBy` 对应包内 License 文件存在（`asset-cli validate` 可查）。
3. `importStatus` 至少为 `reviewed`；要进入游戏必须 `validated` 且得到用户确认。
4. 尺寸检查：游戏逻辑分辨率 384×216、原生瓦片 16×16。比较 `asset.size` 与目标位置尺寸，记录是否需要缩放；**若需要缩放，必须写明倍数并选择最近邻**。

---

## 三、生成素材导入建议（Agent 输出模板）

Agent 在回答"能否用某素材替换 XX"时，按如下结构输出建议（只建议，不直接改代码）：

```markdown
### 素材导入建议
- 目标：js/render/environment.js · 荒野沙地纹理 / js/sprites.js · scout 战车
- 候选素材：desert-sand-ground（id），128×128，CC0-1.0，商用✓，状态 validated
- 来源：https://kenney.nl/assets/top-down-tanks（包内 license.txt 核验通过）
- 尺寸适配：128×128 无缝平铺，无需缩放（或：75×70 → 目标 26×18，需 0.35× 最近邻，会丢失细节，不推荐）
- 视觉影响：更扁平卡通、与现有烘焙沙地色系差异大；建议作为可选主题
- 风险：可能破坏统一像素语言 / 需重新调色
- 建议接入方式：新增可选主题资源路径，不改现有 groundCache 主流程
- 是否需要用户确认：是（关键资源替换）
```

**尺寸红线**（当前游戏约束）：玩家/战车精灵约 14×16 / 26×18；敌人 12×8 左右；瓦片 16×16。Kenney 16px 图集（tiny-town/city/dungeon/factory/battle）为 1:1 原生匹配；75×70 坦克需要约 0.4~0.5× 降采样（评估过 mockup 后才可用）；64×64 公路瓦片需要 4:1 降采样复查。

---

## 四、自动创建 Sprite / Animation 配置

```bash
python tools/asset_slice.py --id dungeon-tileset-16 --fps 8
```

产出（写入 `assets/processed/dungeon-tileset-16/`）：

- `frame_000.png … frame_131.png`：按 `tileset.tileSize` 网格最近邻切片（跳过全透明块）
- `sprite-config.json`：
  ```json
  {
    "id": "dungeon-tileset-16",
    "source": {"pack":"kenney-tiny-dungeon","license":"CC0-1.0","sourceUrl":"https://kenney.nl/assets/tiny-dungeon","file":"..."},
    "frameSize": {"w":16,"h":16},
    "frameCount": 132,
    "animations": [{"name":"idle","frames":[0,1,...],"fps":8,"loop":true}]
  }
  ```
- `sprite-config.js`：可直接 `<script>` 引入的配置片段（不自动注入游戏）

**Agent 完善动画映射的步骤**：
1. 读取 `sprite-config.json` 与预览拼图 `assets/previews/sheet-<category>.png`（或 `assets/previews/<id>.png`）。
2. 目视/读图挑出目标动画帧（如 2 帧行走：相邻两列），在 `animations` 中写入明确帧序，如 `{"name":"walk","frames":[14,15],"fps":6,"loop":true}`。
3. 修改后重新校验帧索引不越界；在回复中给出配置片段和帧序依据。
4. 不直接改动 `js/sprites.js` 或游戏逻辑。

---

## 五、场景替换方案（Agent 提案格式）

Agent 提出"某场景可用某素材替换"时，必须给出**对比证据**和**可回退方案**：

1. 运行对比 harness 生成截图：`node test/visual/asset-preview-capture.js` → `test/visual/screens/asset-integration/`（含 `before_*` / `after_*` / `comparison_full.png`）。
2. 提案表格：

| 场景 | 当前实现 | 候选素材 | 缩放 | 视觉收益 | 风险 | 建议 |
|---|---|---|---|---|---|---|
| 荒漠地表 | `environment.js` 确定性烘焙沙地 | `desert-sand-ground` 128×128 | 1:1 平铺 | 无缝纹理、更干净 | 风格偏卡通，与现有暖沙色板不一致 | 可选主题；不改默认 |
| 废弃工厂/掩体 | `buildDungeon` 程序化 | `factory-tileset-16` / `dungeon-tileset-16` | 1:1 | 结构更丰富 | 需重排地图拼装、验证碰撞/触发 | 待确认后试点单地图 |
| 战车 | 3 套自绘 24×16 | `tank-green` 75×70 | 0.5× 最近邻（37×35） | 机械细节多 | 尺寸大于瓦片、丢失像素细节 | 暂不替换，保留自绘 |

3. 若用户确认采用，再进入实施（单独提交、保留旧资源与开关、跑冒烟/出口/全屏/性能/截图回归）。

---

## 六、硬性安全边界（Agent 必须遵守）

1. **不得未经用户确认直接替换关键游戏资源**：包括 `js/sprites.js`、`js/render/environment.js` 的现有精灵/地形、`js/battle.js`、`js/maps.js`、`js/data.js`、`js/save.js`、`index.html`。素材库阶段只允许写入 `assets/` 与 `tools/`/文档/测试对比产物。
2. **不得改写原始素材**：`assets/raw/**` 只读；处理产物写入 `assets/filtered/` 或 `assets/processed/`。
3. **不得使用模糊缩放**：所有图片处理使用最近邻（`Image.NEAREST` / `imageSmoothingEnabled=false`）；若必须缩放，在建议中写明倍数与预期像素损失。
4. **不得仅凭网站"Free"标签判定商用**：必须核对包内 License 文件与官方页面，记录 SPDX 与核验依据；未知许可一律视为不可商用。
5. **不得引入受版权保护的原作素材**（《重装机兵》原版图像/音频等）。
6. **不得破坏现有架构与玩法**：Canvas 2D、384×216 逻辑分辨率、地图碰撞、任务触发、存档兼容、移动端布局、性能预算（单帧 <16.6ms）。
7. 每个素材操作后运行 `node tools/asset-cli.js validate`（检查文件存在/许可/状态），必要时重新 `index` 与 `asset_preview.py`。

---

## 七、典型 Agent 对话流程示例

**用户**：「找一张 CC0 可商用的沙漠地面，适合当前 16px 像素风。」

**Agent**：
1. 执行 `node tools/asset-cli.js search --category desert --license CC0-1.0`
2. 读取 `desert-sand-ground` 元数据 → 128×128、CC0、`validated`
3. 检查尺寸：128 是 16 的 8 倍 → 可 1:1 平铺无需缩放
4. 读取预览 `assets/previews/desert-sand-ground.png` 与对比图 `after_imported_wild_tank.png`
5. 回复建议 + 风险（风格偏卡通、需与现有色板协调）+ 询问是否确认试点

**用户**：「把洞窟图集切成可用帧并给我的战斗场景用。」

**Agent**：
1. `python tools/asset_slice.py --id dungeon-tileset-16` 生成 132 帧与配置（写 `assets/processed/`）
2. 读取 `sprite-config.json`，说明帧数/尺寸/许可
3. 说明战斗场景当前使用自绘敌人/Boss，替换关键资源需用户确认；先给 Mockup 对比与提案，不直接改 `js/`

---

## 八、当前已验证素材速查

| id | 类别 | 尺寸 | 许可 | 状态 | 说明 |
|---|---|---|---|---|---|
| `tank-green` / `tank-red` / `tank-beige` / `tank-dark` | tank | 75×70 | CC0-1.0 | validated / reviewed | 坦克 5 色 + 描边版；0.5× 评估通过（tank-green） |
| `tank-fuel-barrels` | tank/装饰 | 16×50 | CC0-1.0 | reviewed | 油桶障碍 |
| `desert-sand-ground` / `desert-dirt-ground` | desert | 128×128 | CC0-1.0 | validated / reviewed | 无缝地面 |
| `wild-road-tileset` | desert | 64×64（524 块） | CC0-1.0 | validated | 土路代表块 tile_05 |
| `decoration-tree-large` | decoration | 98×107 | CC0-1.0 | reviewed | 树冠遮挡装饰 |
| `town-tileset-16` / `city-tileset-16` | building | 192×176（16px×12×11） | CC0-1.0 | validated / reviewed | 城镇/城市图集 |
| `dungeon-tileset-16` | cave | 192×176（16px×12×11） | CC0-1.0 | validated | 地下城图集（已切片 132 帧） |
| `factory-tileset-16` | factory | 192×176 | CC0-1.0 | reviewed | 工厂图集 |
| `battle-units-tileset` | character | 288×176（16px×18×11） | CC0-1.0 | reviewed | 士兵/建筑/载具 |
