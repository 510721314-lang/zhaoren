// admin-action · 后台账号管理（admin_account_list/create/set_status，从 index.js 物理抽出，行为逐字不变）
// 共享符号通过 ctx 注入，禁止反向 require('./index')。
// 2027-01-01 TP-2(区域联营): 账号模型双轨扩展 —— 传 scope_role 走新作用域(P_* 平台级全平台 /
//   R_* 区域级必须绑 org_id+region_ids, 校验在规范源 _shared/admin_scope.js validateScopeAccount);
//   不传走旧 R1/R2/R3(行为不变)。scope_role 与旧 role 互斥: 有 scope_role 时旧 role 置空(读取优先级见方案 §5.2)。

async function admin_account_list(ctx) {
  const { col, _, ok } = ctx;
  const r = await col('admin_accounts').where({ is_deleted: _.neq(true) }).limit(100).get().catch(() => ({ data: [] }));
  return ok({ list: (r.data || []).map((a) => ({
    account: a.account, role: a.role, display_name: a.display_name || '',
    status: a.status || 'active', created_at: a.created_at,
    // TP-2: 作用域字段透出(旧账号为空串/空数组)
    scope_role: a.scope_role || '', org_id: a.org_id || '', region_ids: a.region_ids || []
  })) });
}

async function admin_account_create(ctx) {
  const { event, ensureAdminColls, col, _, ADMIN_ROLES, crypto, hashAdminPassword, openid, operatorAccount, logEvent, ok, fail, validateScopeAccount } = ctx;
  await ensureAdminColls();
  const acc = String(event.account || '').trim();
  const password = String(event.password || '').trim(); // C-P2-8: 创建密码 trim, 与登录口径统一
  const { role, display_name } = event;
  if (!/^[a-zA-Z0-9_]{3,20}$/.test(acc)) return fail('acc_bad_account', '登录名需 3-20 位字母/数字/下划线');
  if (!password || String(password).length < 8) return fail('acc_bad_pwd', '密码至少 8 位');
  // TP-2 双轨校验: scope_role 优先; 未传 scope_role 保持旧 R1/R2/R3 校验(逐字不变)
  let scopeFields = null;
  const scopeRole = String(event.scope_role || '').trim();
  if (scopeRole) {
    const v = validateScopeAccount({ scope_role: scopeRole, org_id: event.org_id, region_ids: event.region_ids });
    if (!v.ok) return fail(v.code, v.msg);
    scopeFields = v.fields; // {scope_role, org_id, region_ids}
  } else {
    if (!ADMIN_ROLES.includes(role)) return fail('acc_bad_role', '角色只能是 R1/R2/R3');
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const effRole = scopeFields ? scopeFields.scope_role : role;
  try {
    await col('admin_accounts').add({ data: Object.assign({
      account: acc, password_hash: hashAdminPassword(password, salt), password_salt: salt,
      role: scopeFields ? '' : role, // 双轨互斥: scope 账号不落旧 role(防 resolveScope 旧链路旁路)
      display_name: String(display_name || '').slice(0, 30),
      status: 'active', created_at: Date.now(), updated_at: Date.now(), is_deleted: false
    }, scopeFields || {}) });
    await logEvent('P2', 'admin_account_create', openid, { account: acc, role: effRole, by: operatorAccount });
    return ok({ account: acc, role: effRole });
  } catch (e) { return fail('acc_fail', '创建失败: ' + ((e && e.errCode) || (e && e.message) || e)); }
}

async function admin_account_set_status(ctx) {
  const { event, col, _, openid, operatorAccount, logEvent, log, ok, fail } = ctx;
  const { account, status } = event;
  const acc = String(account || '').trim();
  if (!['active', 'disabled'].includes(status)) return fail('acc_bad_status', '状态只能是 active/disabled');
  if (acc === operatorAccount && status === 'disabled') return fail('acc_self', '不能禁用自己');
  const r = await col('admin_accounts').where({ account: acc, is_deleted: _.neq(true) }).limit(1).get().catch(() => ({ data: [] }));
  if (!(r.data && r.data[0])) return fail('acc_not_found', '账号不存在');
  // 评审修复(2026-10-13, P4#1): 重新启用须清零防爆破锁定残留 — 否则历史 pwd_lock_until/pwd_fail_count
  // 会让启用后的账号被 login_locked 直接拒绝(禁用期间无法输错密码, 残留必为陈旧值)
  const patch = { status, updated_at: Date.now() };
  if (status === 'active') { patch.pwd_fail_count = 0; patch.pwd_lock_until = 0; }
  await col('admin_accounts').doc(r.data[0]._id).update({ data: patch });
  if (status === 'disabled') {
    await col('admin_web_sessions').where({ account: acc, is_deleted: _.neq(true) }).update({
      data: { is_deleted: true, updated_at: Date.now() }
    }).catch((e) => log.d(`admin sessions revoke fail: account=${acc} ${(e && e.message) || e}`));
  }
  await logEvent('P2', 'admin_account_set_status', openid, { account: acc, status, by: operatorAccount });
  return ok({ account: acc, status });
}

module.exports = { admin_account_list, admin_account_create, admin_account_set_status };
