# 素材与合规清单（visual-polish-20261231 轮次）

> 本文件记录本仓库引入的图片/音频等二进制素材来源、作者、许可证与用途。
> 权威来源台账：[`assets/sources/sources.md`](../assets/sources/sources.md)；
> 每个 Kenney 素材包原始许可证位于 `assets/raw/<pack>/License.txt`（或 `license.txt`），**不重复声称来源**。

## 2026-12-31 至 2027-01-01 视觉打磨新增素材

**无新增二进制图片、音频或第三方字体。**

本轮全部视觉增强均为**原创程序化绘制 / 运行时生成的像素画布**，不下载、不内联任何外部图片：

| 实现位置 | 内容 | 来源/许可 |
|---|---|---|
| `js/sprites.js` | 猎犬行走第二帧 `dog_step`（由既有原创像素矩阵改绘腿部）、受击剪影着色缓存 `SPRITES.tint()`（运行时按精灵 alpha 生成单色离屏画布） | 原创代码，项目内可自由使用；不含任何第三方素材 |
| `js/world.js` | 角色/猎犬/战车朝向水平翻转、行走扬尘、待机呼吸、真实走门切图淡入（确定性像素点/遮罩，无图片） | 原创程序化绘制 |
| `js/battle.js` | 敌人待机呼吸、攻击者前冲、受击剪影闪白、我方受击震动/闪白、战斗环境粒子（复用既有粒子系统） | 原创程序化绘制；粒子系统本身为项目原创代码 |
| `js/render/particles.js` | 抽出 `updateAmbient()` / `drawAmbient()` 供战斗复用，无新素材 | 原创代码 |
| `js/render/environment.js` | 城镇/荒野地面磨损、裂缝、风蚀坑、路缘侵蚀与连续土路车辙，均烘焙进既有地面缓存 | 原创程序化绘制 |

因此本轮不存在需要登记的“文件名 / 来源 URL / 作者 / 许可证 / 下载日期”新资源。

## 既有 Kenney CC0 素材（沿用，不重复声明来源）

以下素材包均为 **CC0-1.0（公有领域）**，作者 **Kenney（www.kenney.nl）**，
许可证原文保留在各包目录内；详细核验（官方页面、下载方式、压缩包）见
[`assets/sources/sources.md`](../assets/sources/sources.md)。

| 素材包 | 用途（本项目） | 许可证文件 |
|---|---|---|
| `kenney-top-down-tanks` | 战车/坦克相关参考与处理后素材（`assets/processed`、`assets/filtered`、`assets/previews`） | `assets/raw/kenney-top-down-tanks/license.txt` |
| `kenney-top-down-shooter` | 战斗/射击相关参考素材 | `assets/raw/kenney-top-down-shooter/License.txt` |
| `kenney-tiny-town` | 边境小镇等城镇场景参考 | `assets/raw/kenney-tiny-town/License.txt` |
| `kenney-tiny-city` | 城市/堡垒类场景参考 | `assets/raw/kenney-tiny-city/License.txt` |
| `kenney-tiny-dungeon` | 地牢/掩体场景参考 | `assets/raw/kenney-tiny-dungeon/License.txt` |
| `kenney-tiny-factory` | 工厂/机械场景参考 | `assets/raw/kenney-tiny-factory/License.txt` |
| `kenney-tiny-battle` | 战斗 UI/图标参考 | `assets/raw/kenney-tiny-battle/License.txt` |

说明：

- 游戏内实际显示的角色、战车、敌人、场景主体均为**原创程序化像素绘制**；
  Kenney 素材用于参考、处理后贴图与预览（见 `docs/asset-library.md`），
  原始压缩包保留在 `assets/raw/`，未做覆盖修改。
- 本项目**未使用** SFC《重装机兵》原作的 ROM 截图、原图、音乐、商标或任何来源不明的商业游戏素材；
  未引入需要联网加载的 CDN、网络字体或远程图片。所有资源均为本地相对路径，加载失败有程序化降级。

## 后续新增素材的登记要求

若未来引入新的二进制资源，须在本表追加：文件名、相对路径、来源 URL、作者、许可证（须明确允许商用与再分发，如 CC0 / 公共领域 / MIT / Apache-2.0）、用途、下载日期；
无法确认授权的素材一律改用原创程序化绘制或 SVG，不进入 `assets/`。
