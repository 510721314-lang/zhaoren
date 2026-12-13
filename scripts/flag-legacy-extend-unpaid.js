// scripts/flag-legacy-extend-unpaid.js — P3-72 存量「未补付加时」标记回填（默认 dry-run）
// 判定：total_fen > fund.paid_fen 且无未补付 pending_extend_pay（即历史加时抬高了总额但无补付流水）
// 用法：
//   node scripts/flag-legacy-extend-unpaid.js                  # 只读预览
//   node scripts/flag-legacy-extend-unpaid.js --apply --ids <id1,id2>  # 显式 ID 白名单落库（软标记）
// 纪律：禁按 is_test 全量；必须 _id 点名 + 单次上限 50；写入后回读。
const { execTcbCommands } = require('./tcb-exec');

function runOnce(cmd) {
  const r = execTcbCommands([cmd]);
  const p = r.parsed || [];
  if (Array.isArray(p) && p[0] && p[0].results) return p[0].results;
  if (Array.isArray(p)) return p;
  return [];
}
function num(v) {
  if (v && typeof v === 'object' && v.$numberLong) return Number(v.$numberLong);
  if (v && typeof v === 'object' && v.$numberInt) return Number(v.$numberInt);
  if (v && typeof v === 'object' && v.$numberDouble) return Number(v.$numberDouble);
  return Number(v) || 0;
}

const argv = process.argv.slice(2);
const APPLY = argv.indexOf('--apply') >= 0;
const idsIdx = argv.indexOf('--ids');
const IDS = idsIdx >= 0 ? String(argv[idsIdx + 1] || '').split(',').map((s) => s.trim()).filter(Boolean) : [];

const orders = runOnce({
  TableName: 'order_main',
  CommandType: 'COMMAND',
  Command: JSON.stringify({
    find: 'order_main',
    filter: { is_deleted: false, 'fund.paid_fen': { $exists: true } },
    projection: { _id: 1, order_no: 1, status: 1, total_fen: 1, fund: 1, pending_extend_pay: 1, legacy_extend_unpaid: 1 },
    limit: 200
  })
});

const candidates = [];
// 一次拉 extend_pay 流水订单集合（避免 N+1 次 tcb 调用）
const extendTxs = runOnce({
  TableName: 'pay_transaction',
  CommandType: 'COMMAND',
  Command: JSON.stringify({
    find: 'pay_transaction',
    filter: { type: 'extend_pay', status: 'success', is_deleted: false },
    projection: { order_id: 1 },
    limit: 1000
  })
});
const hasExtendPay = new Set(extendTxs.map((t) => t.order_id));
for (const o of orders) {
  const paid = num(o.fund && o.fund.paid_fen);
  const total = num(o.total_fen);
  const pe = o.pending_extend_pay;
  const unpaid = pe && pe.status === 'unpaid' ? num(pe.amount_fen) : 0;
  if (o.legacy_extend_unpaid === true) continue;
  if (unpaid > 0) continue;          // 有待补付的走流程, 不算 legacy
  if (hasExtendPay.has(o._id)) continue; // 已有补付流水的不算 legacy
  if (total > paid) candidates.push({ _id: o._id, order_no: o.order_no, total, paid, diff: total - paid });
}

console.log(`SCAN orders=${orders.length} legacy_candidates=${candidates.length}`);
candidates.slice(0, 20).forEach((c) => console.log('CAND', JSON.stringify(c)));
if (!APPLY) {
  console.log('DRY_RUN：未写入。确认后使用 --apply --ids <白名单>（单次 ≤50）。');
  process.exit(0);
}

const valid = IDS.filter((id) => /^[a-f0-9]{32}$/i.test(id));
if (!valid.length) { console.error('拒绝：--apply 必须提供 --ids 显式 _id 白名单'); process.exit(2); }
if (valid.length > 50) { console.error('拒绝：单次最多 50 个 _id'); process.exit(2); }
const allow = new Set(candidates.map((c) => c._id));
const targets = valid.filter((id) => allow.has(id));
if (!targets.length) { console.log('没有命中候选集的 ID，未写入。'); process.exit(0); }
const now = Date.now();
const res = runOnce({
  TableName: 'order_main',
  CommandType: 'COMMAND',
  Command: JSON.stringify({
    update: 'order_main',
    updates: targets.map((id) => ({ q: { _id: id }, u: { $set: { legacy_extend_unpaid: true, legacy_flagged_at: now } } }))
  })
});
console.log('APPLIED', JSON.stringify(res));
const back = targets.map((id) => runOnce({
  TableName: 'order_main',
  CommandType: 'COMMAND',
  Command: JSON.stringify({
    find: 'order_main',
    filter: { _id: id },
    projection: { _id: 1, legacy_extend_unpaid: 1 },
    limit: 1
  })
})[0]).filter(Boolean);
console.log('READBACK', JSON.stringify(back));
