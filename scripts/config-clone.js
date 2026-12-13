// scripts/config-clone.js · P3-60 阶段3 步骤5：admin_config 单向克隆 prod → dev
// 设计口径（docs/specs/env-isolation-spec.md §4）：
//   ① 只允许 prod → dev 单向（方向硬编码，脚本不提供反向参数）；
//   ② 敏感键（/key|secret|token/i）不克隆，dev 侧保留自己的值；
//   ③ 默认 dry-run（只读 prod + 读 dev 现值 + 打印逐键 diff），需显式 --apply 才写；
//   ④ dev 环境 ID 由 DEV_ENV_ID 提供（tcb-exec findEnvId('dev')），缺失即报错，防误落 prod。
// 用法：
//   node scripts/config-clone.js            # dry-run（dev 未建时会报 env 缺失，可只看 prod 侧计划）
//   $env:DEV_ENV_ID='xxx'; node scripts/config-clone.js --apply
const { execTcbCommands } = require('./tcb-exec');

const SENSITIVE = /key|secret|token/i;
const SKIP = new Set(['_id', 'updated_at']);

function query(env, command) {
  const cmd = [{ TableName: 'admin_config', CommandType: 'COMMAND', Command: JSON.stringify(command) }];
  const r = execTcbCommands(cmd, [], { target: env });
  if (r.status !== 0) {
    throw new Error(`[${env}] tcb 执行失败 status=${r.status} ${(r.stderr || '').slice(0, 200)}`);
  }
  return Array.isArray(r.parsed) ? r.parsed : [];
}

function readGlobal(env) {
  const rows = query(env, { find: 'admin_config', filter: { _id: 'global' }, limit: 1 });
  return rows[0] || null;
}

function plan(prodDoc, devDoc) {
  const clone = {};
  const kept = [];
  Object.keys(prodDoc).forEach((k) => {
    if (SKIP.has(k)) return;
    if (SENSITIVE.test(k)) { kept.push(k); return; }
    clone[k] = prodDoc[k];
  });
  const diffs = [];
  Object.keys(clone).forEach((k) => {
    const a = JSON.stringify(clone[k]);
    const b = devDoc ? JSON.stringify(devDoc[k]) : '<dev 无此键>';
    if (a !== b) diffs.push({ key: k, prod: a, dev: b });
  });
  return { clone, kept, diffs };
}

function applyToDev(clone, devDoc) {
  if (devDoc) {
    const cmd = { update: 'admin_config', updates: [{ q: { _id: 'global' }, u: { $set: clone }, multi: false }] };
    const r = execTcbCommands([{ TableName: 'admin_config', CommandType: 'COMMAND', Command: JSON.stringify(cmd) }], [], { target: 'dev' });
    return r;
  }
  const cmd = { insert: 'admin_config', documents: [Object.assign({ _id: 'global' }, clone)] };
  const r = execTcbCommands([{ TableName: 'admin_config', CommandType: 'COMMAND', Command: JSON.stringify(cmd) }], [], { target: 'dev' });
  return r;
}

(function main() {
  const doApply = process.argv.indexOf('--apply') >= 0;
  const prod = readGlobal('prod');
  if (!prod) { console.error('FAIL: prod admin_config/global 读取为空'); process.exit(1); }
  let dev = null;
  try { dev = readGlobal('dev'); } catch (e) { console.log('NOTE: dev 读取失败（未建环境时属预期）: ' + e.message.slice(0, 160)); }

  const { clone, kept, diffs } = plan(prod, dev);
  console.log(`PLAN keys=${Object.keys(clone).length} 敏感跳过=${kept.length}(${kept.join(',') || '-'}) diff=${diffs.length}`);
  diffs.forEach((d) => {
    console.log(`  ~ ${d.key}\n    prod: ${String(d.prod).slice(0, 120)}\n    dev : ${String(d.dev).slice(0, 120)}`);
  });

  if (!doApply) { console.log('DRY-RUN ONLY（加 --apply 且设 DEV_ENV_ID 才写入 dev）'); return; }

  const r = applyToDev(clone, dev);
  console.log('APPLY status=' + r.status);
  if (r.stdout) console.log(r.stdout.slice(0, 800));
  if (r.status !== 0) { console.error((r.stderr || '').slice(0, 400)); process.exit(1); }

  const back = readGlobal('dev');
  const backDiffs = Object.keys(clone).filter((k) => JSON.stringify(back && back[k]) !== JSON.stringify(clone[k]));
  console.log('READBACK 不一致键=' + backDiffs.length + (backDiffs.length ? ': ' + backDiffs.join(',') : '（全部一致）'));
  process.exit(backDiffs.length ? 1 : 0);
})();
