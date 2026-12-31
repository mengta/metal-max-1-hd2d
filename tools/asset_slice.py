# asset_slice.py — Sprite / Tileset 切片与动画配置生成（依赖 Pillow，最近邻）
#
# 用法：
#   python tools/asset_slice.py --id <assetId> [--out 输出目录] [--fps 8]
#
# 行为：
#   读取 assets/index/assets.manifest.json 中对应素材的 tileset.frameSize/tileSize，
#   将打包图集按网格切片，输出：
#     assets/processed/<id>/tile_<col>_<row>.png   （或 frame_<n>.png）
#     assets/processed/<id>/sprite-config.json     （帧元数据 + 建议动画）
#     assets/processed/<id>/sprite-config.js       （可直接引用的 JS 配置片段）
#
# 约束：只读 raw/；切片不做任何缩放与平滑；输出写 processed/。
import argparse
import json
import os

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MANIFEST = os.path.join(ROOT, 'assets', 'index', 'assets.manifest.json')

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--id', required=True)
    ap.add_argument('--out', default=None)
    ap.add_argument('--fps', type=int, default=8)
    args = ap.parse_args()

    with open(MANIFEST, 'r', encoding='utf-8') as f:
        m = json.load(f)
    a = next((x for x in m['assets'] if x['id'] == args.id), None)
    if not a:
        raise SystemExit('asset not found: ' + args.id)
    ts = (a.get('tileset') or {}).get('tileSize') or (a.get('frameSize') or {}).get('w')
    if not ts:
        raise SystemExit('asset has no tileSize/frameSize: ' + args.id)

    src = os.path.join(ROOT, a['file'])
    im = Image.open(src).convert('RGBA')
    cols = im.width // ts
    rows = im.height // ts
    out_dir = args.out or os.path.join(ROOT, 'assets', 'processed', a['id'])
    os.makedirs(out_dir, exist_ok=True)

    frames = []
    n = 0
    for r in range(rows):
        for c in range(cols):
            tile = im.crop((c * ts, r * ts, (c + 1) * ts, (r + 1) * ts))
            bbox = tile.getbbox()
            if not bbox:
                continue  # 跳过完全透明块
            name = 'frame_%03d.png' % n
            tile.save(os.path.join(out_dir, name))
            frames.append({'index': n, 'col': c, 'row': r, 'file': name, 'x': c * ts, 'y': r * ts})
            n += 1

    pack = next(p for p in m['packs'] if p['id'] == a['pack'])
    config = {
        'id': a['id'],
        'source': {'pack': a['pack'], 'license': pack['license']['spdx'],
                   'sourceUrl': pack['source']['page'], 'file': a['file']},
        'frameSize': {'w': ts, 'h': ts},
        'frameCount': n,
        'animations': [
            {'name': 'idle', 'frames': list(range(n)), 'fps': args.fps, 'loop': True}
        ],
        'note': '帧序仅为切片顺序；实际动画帧序需人工在 frames 里挑选后覆写 animations。'
    }
    with open(os.path.join(out_dir, 'sprite-config.json'), 'w', encoding='utf-8') as f:
        json.dump(config, f, ensure_ascii=False, indent=2)

    js = ('// 自动生成（tools/asset_slice.py）：' + a['id'] + ' 许可 ' + pack['license']['spdx'] + '\n' +
          '// 接入游戏前需经用户确认；本片段不直接修改游戏代码。\n' +
          '(function (g) {\n' +
          "  g.ASSET_SPRITE_CONFIGS = g.ASSET_SPRITE_CONFIGS || {};\n" +
          '  g.ASSET_SPRITE_CONFIGS[' + json.dumps(a['id']) + '] = ' + json.dumps(config, ensure_ascii=False) + ';\n' +
          '})(window);\n')
    with open(os.path.join(out_dir, 'sprite-config.js'), 'w', encoding='utf-8') as f:
        f.write(js)

    print('sliced: ' + a['id'] + ' frames=' + str(n) + ' tileSize=' + str(ts) + ' -> ' + os.path.relpath(out_dir, ROOT))
    print('license: ' + pack['license']['spdx'] + ' (commercial=' + str(pack['license']['commercial']) + ')')

if __name__ == '__main__':
    main()
