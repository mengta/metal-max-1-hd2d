# asset_preview.py — 素材预览图 / 分类 contact sheet 生成（依赖 Pillow，最近邻放大）
#
# 用法：
#   python tools/asset_preview.py                 # 生成全部预览 + 分类 contact sheet + 画廊 HTML
#   python tools/asset_preview.py --only <id>     # 只生成指定素材
#
# 输出：
#   assets/previews/<id>.png          单素材预览（最近邻放大，最长边 <= 160px）
#   assets/previews/sheet-<category>.png   分类拼图（含 id 标注）
#   assets/previews/index.html        预览画廊（含许可与来源）
#
# 约束：只读 raw/，输出一律写 previews/；不做平滑缩放。
import argparse
import json
import math
import os

from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MANIFEST = os.path.join(ROOT, 'assets', 'index', 'assets.manifest.json')
PREVIEWS = os.path.join(ROOT, 'assets', 'previews')
MAX_SIDE = 160

def load_manifest():
    with open(MANIFEST, 'r', encoding='utf-8') as f:
        return json.load(f)

def nearest_scale(im, max_side):
    w, h = im.size
    factor = max(1, round(max_side / max(w, h)))
    if factor == 1:
        return im.convert('RGB').copy()
    return im.resize((w * factor, h * factor), Image.NEAREST).convert('RGB')

def make_preview(rel_path, out_path):
    src = os.path.join(ROOT, rel_path)
    im = Image.open(src).convert('RGBA')
    bg = Image.new('RGBA', im.size, (58, 48, 38, 255))
    bg.alpha_composite(im)
    preview = nearest_scale(bg, MAX_SIDE)
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    preview.save(out_path)
    return preview.size

def make_sheets(assets, pack_lic):
    by_cat = {}
    for a in assets:
        by_cat.setdefault(a['category'], []).append(a)
    for cat, items in sorted(by_cat.items()):
        tiles = []
        for a in items:
            p = os.path.join(PREVIEWS, a['id'] + '.png')
            if os.path.exists(p):
                tiles.append((a['id'], Image.open(p)))
        if not tiles:
            continue
        cell_w = max(t[1].width for t in tiles) + 12
        cell_h = max(t[1].height for t in tiles) + 26
        cols = min(6, len(tiles))
        rows = math.ceil(len(tiles) / cols)
        sheet = Image.new('RGB', (cols * cell_w, rows * cell_h), (40, 36, 30))
        d = ImageDraw.Draw(sheet)
        for i, (aid, im) in enumerate(tiles):
            cx, cy = (i % cols) * cell_w, (i // cols) * cell_h
            sheet.paste(im, (cx + 6, cy + 4))
            d.text((cx + 6, cy + cell_h - 20), aid[:30], fill=(232, 220, 196))
        out = os.path.join(PREVIEWS, 'sheet-%s.png' % cat)
        sheet.save(out)
        print('sheet:', os.path.relpath(out, ROOT), '(category=%s)' % cat, 'license=%s' % pack_lic(items[0]))

def pack_license(m, a):
    for p in m['packs']:
        if p['id'] == a['pack']:
            return p['license']
    return {'spdx': 'UNKNOWN'}

def make_gallery(m, assets):
    rows = []
    for a in assets:
        lic = pack_license(m, a)
        rows.append(
            '<figure><a href="../{file}"><img src="{id}.png" alt="{id}"></a>'
            '<figcaption><b>{id}</b><br>{category} · {w}x{h}<br>{spdx} · 商用:{comm}<br>'
            '<a href="{page}" rel="noopener">{page_short}</a></figcaption></figure>'.format(
                file=a['file'], id=a['id'], category=a['category'],
                w=a['size']['w'], h=a['size']['h'],
                spdx=lic['spdx'], comm='是' if lic['commercial'] else '否',
                page=lic.get('url', ''), page_short=a['pack']))
    html = ('<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8">'
            '<title>素材预览画廊</title><style>'
            'body{background:#1b1f20;color:#e8dcc4;font-family:sans-serif;margin:16px}'
            'main{display:flex;flex-wrap:wrap;gap:14px}'
            'figure{margin:0;border:1px solid #3d4647;border-radius:8px;padding:8px;background:#242a2b}'
            'img{image-rendering:pixelated;display:block;margin-bottom:6px;max-width:220px}'
            'figcaption{font-size:12px;line-height:1.5;color:#b3a88d}'
            'a{color:#e89a4a}'
            '</style></head><body><h1>素材预览画廊 · ' + str(len(assets)) + ' 项</h1>'
            '<p>许可均为包级核验（详见 assets/index/assets.manifest.json）；商用标注为包许可结论。</p>'
            '<main>' + ''.join(rows) + '</main></body></html>')
    out = os.path.join(PREVIEWS, 'index.html')
    with open(out, 'w', encoding='utf-8') as f:
        f.write(html)
    print('gallery:', os.path.relpath(out, ROOT))

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--only', dest='only')
    args = ap.parse_args()
    m = load_manifest()
    assets = [a for a in m['assets'] if (not args.only or a['id'] == args.only)]
    os.makedirs(PREVIEWS, exist_ok=True)
    for a in assets:
        if not os.path.splitext(a['file'])[1].lower() in ('.png',):
            print('skip (not png):', a['id'])
            continue
        size = make_preview(a['file'], os.path.join(PREVIEWS, a['id'] + '.png'))
        print('preview:', a['id'], size)
    make_sheets(assets, lambda a: pack_license(m, a))
    make_gallery(m, assets)

if __name__ == '__main__':
    main()
