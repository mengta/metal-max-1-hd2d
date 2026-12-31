# 素材来源与许可记录

> 许可判定原则：**不依据网站"Free"标签**。每个素材包均下载官方压缩包并核对包内 License 文件与官方资源页，方可记入 `commercial: true`。

| 素材包 ID | 名称 | 作者 | 原始页面 | 本地原始压缩包 | License（SPDX） | 商用 | 署名 | 核验依据 |
|---|---|---|---|---|---|---|---|---|
| `kenney-top-down-tanks` | Top-down Tanks | Kenney (www.kenney.nl) | https://kenney.nl/assets/top-down-tanks | `assets/raw/kenney-top-down-tanks/kenney_topdowntanks.zip` | CC0-1.0 | 是 | 可选 | 包内 `license.txt` + 官方 `preview.png` 含 PUBLIC DOMAIN 徽标 |
| `kenney-top-down-shooter` | Top-down Shooter | Kenney (www.kenney.nl) | https://kenney.nl/assets/top-down-shooter | `assets/raw/kenney-top-down-shooter/kenney_topdownshooter.zip` | CC0-1.0 | 是 | 可选 | 包内 `License.txt` |
| `kenney-tiny-town` | Tiny Town (1.1) | Kenney (www.kenney.nl) | https://kenney.nl/assets/tiny-town | `assets/raw/kenney-tiny-town/kenney_tinytown.zip` | CC0-1.0 | 是 | 可选 | 包内 `License.txt`（CC0 全文） |
| `kenney-tiny-city` | Tiny City | Kenney (www.kenney.nl) | https://kenney.nl/assets/tiny-city | `assets/raw/kenney-tiny-city/kenney_tinycity.zip` | CC0-1.0 | 是 | 可选 | 包内 `License.txt` |
| `kenney-tiny-dungeon` | Tiny Dungeon | Kenney (www.kenney.nl) | https://kenney.nl/assets/tiny-dungeon | `assets/raw/kenney-tiny-dungeon/kenney_tinydungeon.zip` | CC0-1.0 | 是 | 可选 | 包内 `License.txt` |
| `kenney-tiny-factory` | Tiny Factory | Kenney (www.kenney.nl) | https://kenney.nl/assets/tiny-factory | `assets/raw/kenney-tiny-factory/kenney_tinyfactory.zip` | CC0-1.0 | 是 | 可选 | 包内 `License.txt` |
| `kenney-tiny-battle` | Tiny Battle | Kenney (www.kenney.nl) | https://kenney.nl/assets/tiny-battle | `assets/raw/kenney-tiny-battle/kenney_tinybattle.zip` | CC0-1.0 | 是 | 可选 | 包内 `License.txt` |

CC0 1.0 官方文本：https://creativecommons.org/publicdomain/zero/1.0/

## 其他调研平台说明（本次未下载，原因记录）

| 平台 | 调研结论 | 处理 |
|---|---|---|
| OpenGameArt | 素材许可混杂（CC0 / CC-BY / CC-BY-SA / GPL / 自定义），单个素材需逐一核对许可 | 未批量下载；如后续需要，按"单个素材 → 核对页面许可 + 作者 → 写入 manifest"流程逐项接入 |
| itch.io 免费素材 | 多数为作者自定义免费许可（常禁止再分发/商用），仅标注 Free 不能作为商用依据 | 未下载；需逐项目核对 itch 页面的 License 字段 |
| GitHub CC0 2D 合集 | 仓库聚合许可常与素材原始许可不同 | 未直接引入；本库以包内 License 文件为准 |
| Pixel Atlas | 未检索到可核验的官方开放许可资源 | 未引入 |

## 下载方式记录

Kenney 官方下载需通过页面内 `data-download-id` → `https://kenney.nl/download-link/<hexId>` 换取带签名的 zip 地址（2026-12-30 抓取时有效）。原始 zip 均保留在 `assets/raw/<pack>/`，解压内容亦保留，**原始素材不做任何覆盖修改**。
