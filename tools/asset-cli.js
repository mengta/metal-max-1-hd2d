/* asset-cli.js — 素材库检索 / 校验 / 许可报告（零依赖，Node >= 18）
 *
 * 用法：
 *   node tools/asset-cli.js scan                    # 扫描 raw 包文件清单，校验许可文件
 *   node tools/asset-cli.js index                   # 生成 assets/index/index.json（检索索引）
 *   node tools/asset-cli.js search [--q 关键词] [--category 类别] [--style 风格]
 *                        [--license SPDX] [--min-w 最小宽] [--max-w 最大宽] [--status 状态]
 *   node tools/asset-cli.js show <assetId>          # 查看素材完整元数据
 *   node tools/asset-cli.js license-report          # 输出许可合规报告
 *   node tools/asset-cli.js validate                # 校验清单完整性（文件存在 / 许可 / 状态合法）
 *
 * 约束：本工具从不写入 assets/raw/（原始素材只读）。
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const MANIFEST = path.join(ROOT, 'assets', 'index', 'assets.manifest.json');
const INDEX = path.join(ROOT, 'assets', 'index', 'index.json');
const RAW = path.join(ROOT, 'assets', 'raw');
const STATUSES = ['raw', 'reviewed', 'validated', 'integrated', 'rejected'];

function loadManifest() {
  return JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
}

function saveManifest(m) {
  fs.writeFileSync(MANIFEST, JSON.stringify(m, null, 2) + '\n');
}

function fileExists(rel) {
  return fs.existsSync(path.join(ROOT, rel));
}

function listPackFiles(pack) {
  const dir = path.join(ROOT, 'assets', 'raw', 'kenney-' + pack.id.replace('kenney-', ''));
  if (!fs.existsSync(dir)) return [];
  const out = [];
  (function walk(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else out.push(path.relative(ROOT, p).split(path.sep).join('/'));
    }
  })(dir);
  return out;
}

function cmdScan() {
  const m = loadManifest();
  for (const pack of m.packs) {
    const files = listPackFiles(pack);
    const lic = files.find(function (f) { return /licen[cs]e\.txt$/i.test(f); });
    pack.fileCount = files.length;
    pack.files = files;
    pack.licenseFile = lic || null;
    pack.license.verifiedBy = lic ? (lic + '（包内许可文件）') : pack.license.verifiedBy;
    console.log('scan: ' + pack.id + ' files=' + files.length + ' licenseFile=' + (lic || 'MISSING'));
    if (!lic) { console.log('  !! 缺少许可文件，importStatus 一律不得越过 raw'); }
  }
  saveManifest(m);
  console.log('manifest updated -> ' + path.relative(ROOT, MANIFEST));
}

function buildIndex(m) {
  const idx = { schemaVersion: m.schemaVersion, byCategory: {}, byTag: {}, byLicense: {}, byStatus: {}, ids: {} };
  for (const a of m.assets) {
    (idx.byCategory[a.category] = idx.byCategory[a.category] || []).push(a.id);
    (idx.byLicense[a.license || packLicense(m, a).spdx] = idx.byLicense[a.license || packLicense(m, a).spdx] || []).push(a.id);
    (idx.byStatus[a.importStatus] = idx.byStatus[a.importStatus] || []).push(a.id);
    for (const t of a.tags || []) (idx.byTag[t] = idx.byTag[t] || []).push(a.id);
    idx.ids[a.id] = a;
  }
  return idx;
}

function packLicense(m, asset) {
  const pack = m.packs.find(function (p) { return p.id === asset.pack; });
  return pack ? pack.license : { spdx: 'UNKNOWN' };
}

function cmdIndex() {
  const m = loadManifest();
  fs.writeFileSync(INDEX, JSON.stringify(buildIndex(m), null, 2) + '\n');
  console.log('index written -> ' + path.relative(ROOT, INDEX));
}

function matchQuery(a, args, m) {
  const q = (args.q || '').toLowerCase();
  if (q) {
    const hay = [a.id, a.notes || '', (a.tags || []).join(' '), a.category, a.style || ''].join(' ').toLowerCase();
    if (!hay.includes(q)) return false;
  }
  if (args.category && a.category !== args.category) return false;
  if (args.style && !(a.style || '').toLowerCase().includes(args.style.toLowerCase())) return false;
  if (args.status && a.importStatus !== args.status) return false;
  const lic = packLicense(m, a);
  if (args.license && lic.spdx.toUpperCase() !== args.license.toUpperCase()) return false;
  if (args.minW && a.size.w < Number(args.minW)) return false;
  if (args.maxW && a.size.w > Number(args.maxW)) return false;
  return true;
}

function cmdSearch(args) {
  const m = loadManifest();
  const hits = m.assets.filter(function (a) { return matchQuery(a, args, m); });
  console.log('found ' + hits.length + ' asset(s):');
  for (const a of hits) {
    const lic = packLicense(m, a);
    console.log('  ' + a.id.padEnd(24) + ' [' + a.category + '] ' +
      a.size.w + 'x' + a.size.h + '  ' + lic.spdx + '  ' + a.importStatus);
    console.log('    ' + a.file);
  }
}

function cmdShow(id) {
  const m = loadManifest();
  const a = m.assets.find(function (x) { return x.id === id; });
  if (!a) { console.log('asset not found: ' + id); process.exitCode = 1; return; }
  const pack = m.packs.find(function (p) { return p.id === a.pack; });
  console.log(JSON.stringify(Object.assign({}, a, {
    license: pack.license,
    packTitle: pack.title,
    packAuthor: pack.author,
    packSource: pack.source
  }), null, 2));
}

function cmdLicenseReport() {
  const m = loadManifest();
  console.log('=== License Report ===');
  for (const p of m.packs) {
    console.log(p.id.padEnd(28) + ' ' + p.license.spdx.padEnd(9) +
      ' commercial=' + (p.license.commercial ? 'yes' : 'no ') +
      ' attribution=' + (p.license.attributionRequired ? 'required' : 'optional') +
      ' verified=' + (fileExists(p.license.verifiedBy.split('（')[0]) ? 'yes' : 'check!'));
  }
  const bad = m.assets.filter(function (a) {
    const lic = packLicense(m, a);
    return m.licensePolicy.allowedSpdx.indexOf(lic.spdx) < 0;
  });
  console.log('assets outside allowed licenses: ' + bad.length);
}

function cmdValidate() {
  const m = loadManifest();
  let problems = 0;
  for (const a of m.assets) {
    if (!fileExists(a.file)) { console.log('[FAIL] missing file: ' + a.id + ' -> ' + a.file); problems++; }
    if (STATUSES.indexOf(a.importStatus) < 0) { console.log('[FAIL] bad importStatus: ' + a.id); problems++; }
    if (!(a.tags || []).length) { console.log('[WARN] no tags: ' + a.id); }
    const lic = packLicense(m, a);
    if (m.licensePolicy.allowedSpdx.indexOf(lic.spdx) < 0) { console.log('[FAIL] license not allowed: ' + a.id); problems++; }
  }
  for (const p of m.packs) {
    const licFile = (p.license.verifiedBy || '').split('（')[0];
    if (!fileExists(licFile)) { console.log('[FAIL] pack license file missing: ' + p.id); problems++; }
  }
  console.log(problems === 0 ? 'validate: OK (' + m.assets.length + ' assets)' : 'validate: ' + problems + ' problem(s)');
  if (problems) process.exitCode = 1;
}

const [, , cmd, ...rest] = process.argv;
const args = {};
for (let i = 0; i < rest.length; i++) {
  if (rest[i].startsWith('--')) {
    const key = rest[i].slice(2).replace(/-([a-z])/g, function (_, c) { return c.toUpperCase(); });
    args[key] = rest[i + 1];
  }
}
switch (cmd) {
  case 'scan': cmdScan(); break;
  case 'index': cmdIndex(); break;
  case 'search': cmdSearch(args); break;
  case 'show': cmdShow(rest[0]); break;
  case 'license-report': cmdLicenseReport(); break;
  case 'validate': cmdValidate(); break;
  default:
    console.log('usage: node tools/asset-cli.js <scan|index|search|show|license-report|validate> [options]');
    process.exit(cmd ? 1 : 0);
}
