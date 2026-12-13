// scripts/reconcile-funds.js — P3-72 资金对账（只读）
// 口径：paid_fen == Σ(pay+extend_pay)；refunded_fen == Σ(refund)；total_fen == paid_fen + 未补付加时
// 用法：node scripts/reconcile-funds.js [--limit 200] [--strict]
// 退出码：默认 0（纯报告）；--strict 时存在异常返回 1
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
const limitIdx = argv.indexOf('--limit');
const LIMIT = limitIdx >= 0 ? Number(argv[limitIdx + 1]) || 200 : 200;
const STRICT = argv.indexOf('--strict') >= 0;

const orders = runOnce({
  TableName: 'order_main',
  CommandType: 'COMMAND',
  Command: JSON.stringify({
    find: 'order_main',
    filter: { is_deleted: false, 'fund.paid_fen': { $exists: true } },
    projection: { _id: 1, order_no: 1, status: 1, total_fen: 1, fund: 1, pending_extend_pay: 1, legacy_extend_unpaid: 1 },
    limit: LIMIT
  })
});
// 一次拉全量成功流水（避免 N+1 次 tcb CLI 调用），内存按 order_id 归组
const txs = runOnce({
  TableName: 'pay_transaction',
  CommandType: 'COMMAND',
  Command: JSON.stringify({
    find: 'pay_transaction',
    filter: { is_deleted: false, status: 'success' },
    projection: { order_id: 1, type: 1, amount_fen: 1 },
    limit: 1000
  })
});
const agg = {};
txs.forEach((t) => {
  const g = agg[t.order_id] || (agg[t.order_id] = { sumIn: 0, sumRefund: 0, hasExtendPay: false, n: 0 });
  const a = num(t.amount_fen);
  g.n += 1;
  if (t.type === 'pay' || t.type === 'extend_pay') g.sumIn += a;
  if (t.type === 'extend_pay') g.hasExtendPay = true;
  if (t.type === 'refund') g.sumRefund += a;
});

console.log(`SCAN orders=${orders.length} (limit=${LIMIT}) txs=${txs.length}`);
let badPaid = 0, badTotal = 0, badRefund = 0, legacy = 0;
const issues = [];
for (const o of orders) {
  const g = agg[o._id] || { sumIn: 0, sumRefund: 0, hasExtendPay: false, n: 0 };
  const paid = num(o.fund && o.fund.paid_fen);
  const refunded = num(o.fund && o.fund.refunded_fen);
  const total = num(o.total_fen);
  const pe = o.pending_extend_pay;
  const unpaid = pe && pe.status === 'unpaid' ? num(pe.amount_fen) : 0;
  const expectTotal = paid + unpaid;
  if (g.n > 0 && g.sumIn !== paid) {
    badPaid++;
    issues.push({ id: o._id, no: o.order_no, kind: 'PAID_MISMATCH', paid, sumIn: g.sumIn, sumRefund: g.sumRefund });
  }
  if (o.fund && o.fund.refunded_fen !== undefined && g.sumRefund !== refunded) {
    badRefund++;
    issues.push({ id: o._id, no: o.order_no, kind: 'REFUND_MISMATCH', refunded, sumRefund: g.sumRefund });
  }
  if (unpaid > 0 && expectTotal !== total) {
    badTotal++;
    issues.push({ id: o._id, no: o.order_no, kind: 'TOTAL_MISMATCH', total, expectTotal, unpaid });
  }
  if (!g.hasExtendPay && total > paid && o.legacy_extend_unpaid !== true) legacy++;
}
issues.slice(0, 20).forEach((x) => console.log('ISSUE', JSON.stringify(x)));
console.log(`SUMMARY paid_mismatch=${badPaid} refund_mismatch=${badRefund} total_mismatch=${badTotal} legacy_candidates=${legacy}`);
if (!orders.length) console.log('提示：无 fund.paid_fen 订单，或 tcb 凭据不可用。');
process.exit(STRICT && (badPaid || badRefund || badTotal) ? 1 : 0);
