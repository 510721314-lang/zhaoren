// P3-73 阶段1' 历史消息回填: im_message.p0 / p1 标量双字段(供安全规则 doc.p0==auth.openid||doc.p1==auth.openid 鉴权)
// 用法: node scripts/backfill-im-p0p1.js           # 默认 dry-run, 只统计不写
//       node scripts/backfill-im-p0p1.js --apply   # 实际写入并回读残差
// 口径: 订单会话 p0=conv.user_openid / p1=conv.partner_openid; 客服会话 conv.user_openid=用户本人 / partner_openid='' (与 participants 同源)
const { execTcbCommands } = require('./tcb-exec');

const APPLY = process.argv.includes('--apply');
const run = (tbl, body) => execTcbCommands([{ TableName: tbl, CommandType: 'COMMAND', Command: JSON.stringify(body) }]);
const parseArr = (s) => {
  const t = String(s || '');
  const i = t.indexOf('[');
  const j = t.lastIndexOf(']');
  if (i < 0 || j < i) return [];
  try { return JSON.parse(t.slice(i, j + 1)); } catch (e) { return []; }
};

// 1) 全量会话(分页 1000) → conv_id => { p0, p1 }
function loadConvs() {
  const map = new Map();
  for (let skip = 0; skip < 5000; skip += 1000) {
    const docs = parseArr(run('im_conversation', { find: 'im_conversation', limit: 1000, skip }).stdout);
    for (const d of docs) {
      map.set(d._id, { p0: d.user_openid || '', p1: d.partner_openid || '' });
    }
    if (docs.length < 1000) break;
  }
  return map;
}

// 2) 取缺 p0 的消息(最多 limit 条)
const fetchMissing = (limit) => parseArr(run('im_message', {
  find: 'im_message', filter: { p0: { $exists: false } }, limit
}).stdout);

(async () => {
  const convs = loadConvs();
  console.log(`[conv] total=${convs.size} mode=${APPLY ? 'APPLY' : 'DRY-RUN'}`);

  for (let round = 1; round <= 20; round++) {
    const miss = fetchMissing(1000);
    const convIds = [...new Set(miss.map((m) => m.conv_id))];
    const unmapped = convIds.filter((c) => !convs.has(c));
    console.log(`[round${round}] missing_docs=${miss.length}${miss.length >= 1000 ? '(capped)' : ''} convs=${convIds.length} unmapped_convs=${unmapped.length}`);
    if (!miss.length) break;
    if (!APPLY) { console.log('[dry-run] 未写入; 加 --apply 执行'); return; }
    // 按 40 个会话一批, 单次 exec 内多 update(减少调用次数)
    const batches = [];
    for (const cid of convIds) {
      const m = convs.get(cid);
      if (m) batches.push({ q: { conv_id: cid, p0: { $exists: false } }, u: { $set: { p0: m.p0, p1: m.p1 } }, multi: true });
    }
    for (let i = 0; i < batches.length; i += 40) {
      run('im_message', { update: 'im_message', updates: batches.slice(i, i + 40) });
    }
    if (miss.length < 1000) break;
  }

  if (APPLY) {
    const residual = fetchMissing(1000).length;
    console.log(`[verify] residual_missing=${residual}${residual >= 1000 ? '(capped)' : ''}`);
    process.exit(residual === 0 ? 0 : 1);
  }
})();
