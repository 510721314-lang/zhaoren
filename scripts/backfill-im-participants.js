// P3-73 阶段1 历史消息回填: im_message.participants(供安全规则 auth.openid in doc.participants 鉴权)
// 用法: node scripts/backfill-im-participants.js           # 默认 dry-run, 只统计不写
//       node scripts/backfill-im-participants.js --apply   # 实际写入并回读残差
// 口径: 订单会话 = [conv.user_openid, conv.partner_openid]; 客服会话 = [conv.kefu_openid]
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

// 1) 全量会话(分页 1000)
function loadConvs() {
  const map = new Map();
  for (let skip = 0; skip < 5000; skip += 1000) {
    const docs = parseArr(run('im_conversation', { find: 'im_conversation', limit: 1000, skip }).stdout);
    for (const d of docs) {
      const parts = [d.user_openid, d.partner_openid, d.kefu_openid].filter(Boolean);
      map.set(d._id, [...new Set(parts)]);
    }
    if (docs.length < 1000) break;
  }
  return map;
}

// 2) 取缺 participants 的消息(最多 limit 条)
const fetchMissing = (limit) => parseArr(run('im_message', {
  find: 'im_message', filter: { participants: { $exists: false } }, limit
}).stdout);

(async () => {
  const convs = loadConvs();
  console.log(`[conv] total=${convs.size} vacant(no openid)=${[...convs.values()].filter((v) => !v.length).length} mode=${APPLY ? 'APPLY' : 'DRY-RUN'}`);

  for (let round = 1; round <= 20; round++) {
    const miss = fetchMissing(1000);
    const convIds = [...new Set(miss.map((m) => m.conv_id))];
    const unmapped = convIds.filter((c) => !convs.has(c) || !convs.get(c).length);
    console.log(`[round${round}] missing_docs=${miss.length}${miss.length >= 1000 ? '(capped)' : ''} convs=${convIds.length} unmapped_convs=${unmapped.length}`);
    if (!miss.length) break;
    if (!APPLY) { console.log('[dry-run] 未写入; 加 --apply 执行'); return; }
    // 按 40 个会话一批, 单次 exec 内多 update(减少调用次数)
    const batches = [];
    for (const cid of convIds) {
      const parts = convs.get(cid) || [];
      if (parts.length) batches.push({ q: { conv_id: cid, participants: { $exists: false } }, u: { $set: { participants: parts } }, multi: true });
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
