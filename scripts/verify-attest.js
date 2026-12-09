// scripts/verify-attest.js · E-6.66 盲区探针（verify 链外自证）
// 背景：check-tech-debt-header 在 verify 链内，无法自证「台账头部声明的 verify:offline EXIT=0」为真。
// 对策：verify:offline 链尾写凭证；本脚本独立（不进任何门禁链）校验凭证真伪。
// 用法：
//   node scripts/verify-attest.js --write   写「本次全链绿」凭证（仅 verify:offline 链尾调用）
//   node scripts/verify-attest.js           链外校验：凭证须 exitCode=0 / HEAD 一致 / 24h 内
// 环境变量（测试注入用）：ATTEST_FILE 凭证路径、ATTEST_HEAD 覆盖 HEAD 取值
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const FILE = process.env.ATTEST_FILE || path.join(root, '.verify-offline-status.json');
const MAX_AGE_MS = 24 * 3600 * 1000;

function head() {
  if (process.env.ATTEST_HEAD) return process.env.ATTEST_HEAD;
  try {
    return execSync('git rev-parse --short HEAD', { cwd: root, encoding: 'utf8' }).trim();
  } catch (_) {
    return '';
  }
}

if (process.argv.includes('--write')) {
  const data = { exitCode: 0, at: new Date().toISOString(), head: head() };
  fs.writeFileSync(FILE, JSON.stringify(data, null, 2));
  console.log(`ATTEST WRITE: exitCode=0 head=${data.head} at=${data.at}`);
  process.exit(0);
}

// —— 校验模式 ——
const fails = [];
let d = null;
if (!fs.existsSync(FILE)) {
  fails.push(`凭证文件不存在（${path.basename(FILE)}），未跑过完整 verify:offline`);
} else {
  try {
    d = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch (e) {
    fails.push(`凭证无法解析：${e.message}`);
  }
}

if (d) {
  if (Number(d.exitCode) !== 0) fails.push(`上次 verify:offline exitCode=${d.exitCode}（非 0，全链未绿）`);
  const age = Date.now() - new Date(d.at).getTime();
  if (!Number.isFinite(age) || age < 0 || age > MAX_AGE_MS) {
    fails.push(`凭证过期或时间非法（at=${d.at}，上限 24h），请重跑 verify:offline`);
  }
  const cur = head();
  if (!cur) fails.push('无法取得当前 HEAD（git 不可用）');
  else if (d.head !== cur) fails.push(`凭证 HEAD=${d.head} 与当前 HEAD=${cur} 不一致（提交后须重跑 verify:offline）`);
}

if (fails.length) {
  for (const f of fails) console.error('FAIL ' + f);
  process.exit(1);
}
console.log(`ATTEST OK: 上次 verify:offline 全链绿（head=${d.head}, at=${d.at}）`);
process.exit(0);
