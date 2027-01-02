// admin-action · 云端恢复导入（config_restore / import_collection）
// 用途: 配合 .predeploy/restore.ps1 从三层备份回灌云端数据（此前 restore.ps1 仅能恢复 admin_config）。
// 安全: ① 两个 action 均需 confirm:true 二次确认; ② import_collection 仅接受白名单集合;
//       ③ 未在 ROLE_GRANTS 声明 → 默认仅 R1 超管可执行; ④ 全部写入 P1 审计事件。
// ⚠️ 破坏性: import_collection 默认 mode='replace'，会先清空目标集合再回灌，慎用。
// 注: 备份为「展示级脱敏」产物，回灌的是脱敏值；admin_config 含密钥，请走 config_restore 且用未脱敏快照。

// 与 action_export.js 的 EXPORT_COLLECTIONS 保持同一白名单（39 集合）
const IMPORT_COLLECTIONS = new Set([
  // 2027-01-01 TP-1 主数据（区域联营 P0a）11 项，与 canonical 同步
  'region', 'partner_org', 'partner_qualification', 'region_org_binding', 'region_assignment_override',
  'region_config', 'region_settlement_rule', 'settlement_ledger', 'settlement_statement',
  'settlement_adjustment', 'region_data_policy',
  // 2027-01-02 TP-7 看板/导出/工单: export_task(异步导出任务), 与 canonical 51 项同步
  'export_task',
  'admin_config', 'admin_web_sessions', 'config_history',
  'user_account', 'partner_profile',
  'demand', 'demand_draft',
  'order_main', 'order_confirmations', 'order_status_log',
  'pay_transaction', 'settlement',
  'emergency_contact', 'credit_score_log',
  'platform_event', 'audit_log', 'admin_accounts',
  'system_notice', 'disclaimer_signature', 'evaluation',
  'safety_report', 'insurance_record',
  'withdraw_record', 'withdraw_lock',
  'complaint', 'no_show_report',
  'im_conversation', 'im_message',
  'blog_post', 'blog_like', 'blog_comment', 'legal_doc',
  'exam_bank', 'questions', 'exam_sessions', 'certificates',
  'study_records', 'study_content',
  'service_sop'
]);

const INSERT_CHUNK = 500; // 云端单次 add 批量上限内

async function config_restore(ctx) {
  const { event, col, openid, logEvent, ok, fail } = ctx;
  if (event.confirm !== true) return fail('restore_need_confirm', '恢复需 confirm:true 二次确认');
  const src = event.config;
  if (!src || typeof src !== 'object' || Array.isArray(src)) {
    return fail('restore_bad_config', 'config 缺失或非对象');
  }
  const data = Object.assign({}, src);
  delete data._id; // doc('global') 的 _id 由 set 固定，剔除避免冲突
  await col('admin_config').doc('global').set({ data });
  await logEvent('P1', 'config_restore', openid, { keys: Object.keys(data).length });
  return ok({ restored: true, keys: Object.keys(data).length });
}

async function import_collection(ctx) {
  const { event, col, _, openid, logEvent, ok, fail } = ctx;
  if (event.confirm !== true) return fail('restore_need_confirm', '恢复需 confirm:true 二次确认');
  const collection = String(event.collection || '').trim();
  if (!IMPORT_COLLECTIONS.has(collection)) {
    return fail('restore_bad_collection', `不在导入白名单: ${collection}`);
  }
  const docs = Array.isArray(event.docs) ? event.docs : null;
  if (!docs) return fail('restore_bad_docs', 'docs 必须为数组');
  const mode = event.mode === 'append' ? 'append' : 'replace';

  // R3(2026-11-18 双专家评审 §43 四件套): replace 擦除前先 count 取得待删文档数, 支持 dry_run 预览(不执行破坏性擦除/回灌)
  // 兼容测试 mock(无 count 方法): 守卫式调用, 缺失时 willRemove 保持 0 不改变既有行为
  let willRemove = 0;
  try {
    const collRef = col(collection);
    if (collRef && typeof collRef.count === 'function') {
      const c = await collRef.count();
      willRemove = (c && c.total) || 0;
    }
  } catch (e) { /* count 失败不阻断恢复主流程 */ }
  if (event.dry_run === true) {
    await logEvent('P1', 'import_collection_dry_run', openid, { collection, mode, will_remove: willRemove, docs_len: docs.length });
    return ok({ dry_run: true, collection, mode, will_remove: willRemove, docs_len: docs.length });
  }

  let removed = 0;
  if (mode === 'replace') {
    await logEvent('P1', 'import_collection_wipe_start', openid, { collection, will_remove: willRemove, docs_len: docs.length });
    // 分页清空（每次 remove 有内部上限，循环至无可删）
    for (let i = 0; i < 200; i++) {
      const r = await col(collection).where({ _id: _.exists(true) }).remove();
      const n = (r && r.stats && r.stats.removed) || 0;
      removed += n;
      if (n === 0) break;
    }
  }

  let inserted = 0;
  let skipped_conflict = 0;   // C2 修复(2026-11-14): append 模式冲突单不再整块丢失
  for (let i = 0; i < docs.length; i += INSERT_CHUNK) {
    const chunk = docs.slice(i, i + INSERT_CHUNK).map((d) => Object.assign({}, d));
    try {
      await col(collection).add({ data: chunk });
      inserted += chunk.length;
    } catch (e) {
      // append 允许与库内已有 _id 并存: 整块 add 撞唯一键(E11000)时降级逐条, 冲突单跳过并如实计数;
      // replace 模式已先清空, 冲突属异常, 保持整块抛错原语义
      if (mode !== 'append') throw e;
      for (const d of chunk) {
        try {
          await col(collection).add({ data: Object.assign({}, d) });
          inserted += 1;
        } catch (e2) {
          skipped_conflict += 1;
        }
      }
    }
  }

  await logEvent('P1', 'import_collection', openid, { collection, mode, removed, inserted, skipped_conflict });
  return ok({ collection, mode, removed, inserted, skipped_conflict });
}

module.exports = { config_restore, import_collection };