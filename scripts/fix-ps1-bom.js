// .ps1 BOM 批量修复工具（P3-48 配套，2026-12-06）
// 作用：幂等给缺 UTF-8 BOM 的 .ps1 补 EF BB BF（只加 BOM，不改内容）。
// 用法：node scripts/fix-ps1-bom.js            → 直接修补
//       node scripts/fix-ps1-bom.js --check    → 只报告缺失，有缺失时 exit 1
// 定位：TOOL（不入门禁链）；门禁为 scripts/check-ps1-bom.js
const fs = require('fs');
const path = require('path');

const root = process.env.RULES_ROOT ? path.resolve(process.env.RULES_ROOT) : path.resolve(__dirname, '..');
const SKIP_DIR = /node_modules|\.git|[/\\]dist[/\\]|[/\\]public[/\\]|\.backup-lark|\.tmp-tcb/;
const CHECK_ONLY = process.argv.includes('--check');

const files = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    const rel = path.relative(root, p).replace(/\\/g, '/');
    if (SKIP_DIR.test(rel)) continue;
    if (e.isDirectory()) walk(p);
    else if (/\.ps1$/i.test(e.name)) files.push(p);
  }
})(root);

const missing = [];
for (const f of files) {
  const b = fs.readFileSync(f);
  const hasBom = b.length >= 3 && b[0] === 0xEF && b[1] === 0xBB && b[2] === 0xBF;
  if (hasBom) continue;
  missing.push(f);
  if (!CHECK_ONLY) {
    fs.writeFileSync(f, Buffer.concat([Buffer.from([0xEF, 0xBB, 0xBF]), b]));
  }
}

if (CHECK_ONLY) {
  if (missing.length) {
    missing.forEach((f) => console.log('MISSING-BOM ' + path.relative(root, f).replace(/\\/g, '/')));
    console.error(`PS1-BOM-FIX CHECK: ${missing.length} 个缺 BOM（运行 node scripts/fix-ps1-bom.js 修补）`);
    process.exit(1);
  }
  console.log(`PS1-BOM-FIX CHECK OK: ${files.length} 个 .ps1 均带 BOM`);
  process.exit(0);
}

console.log(`PS1-BOM-FIX OK: 扫描 ${files.length} 个 .ps1，补 BOM ${missing.length} 个`);
missing.forEach((f) => console.log('  + ' + path.relative(root, f).replace(/\\/g, '/')));
process.exit(0);
