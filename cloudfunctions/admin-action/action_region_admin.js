// 区域联营 P0 技术遗留补齐：区域主数据/合作方绑定/区域配置中心/改派审批 admin actions
// 依据: docs/specs/region-joint-operation-p0-detailed-design-v1.0.md §2.1/§4/§5.2;
//       docs/specs/region-joint-operation-enhancement-spec.md §8.2/§9;
//       docs/specs/region-joint-operation-open-items-audit-v1.0.md P0-L1~L4.
// 口径:
//   - 区域 CRUD/状态: 平台 P_SUPER/P_OPS(能力 region.manage); draft/active/suspended/closed 状态机 + CAS + 原因 + P2 审计;
//     状态/城市变更派生写回 admin_config.global.city_enabled(仅受影响城市增量更新, 无区域文档的城市保留原值; 排除 is_test 夹具)并失效配置缓存;
//     closed 终态只读; 城市只读语义: suspended/closed 由 C 端既有 region.js 快照/路由读取, 本批不改 @VERIFIED 函数。
//   - 绑定: 一区多合作方; binding_id 主键唯一 + region+org 活跃唯一; 状态 active/suspended/terminated 状态机 + CAS;
//     支持 priority/weight/scene_whitelist/capacity_quota/quota_used/quota_period/cursor/random_seed/effective 窗口。
//   - 区域配置中心: 追加式版本(region_id+version 唯一), set→draft, publish(draft→active 归档旧 active), rollback(生成新 active 版本 + rolled_back_from);
//     版本内容不可变(只改状态元数据); 订单/对账快照经 config_version 关联; routing_config_set 仅 CAS 更新 active 版本的路由字段。
//   - 改派审批: 申请(平台/区域本机构) → 平台审批(maker≠checker 防自批); 不改已支付/已结算订单(状态/资金锁定);
//     审批通过应用 order_main/demand org_id 改派并留审计; 目标合作方须在区域有 active 绑定; 全程 P2 审计。
// 共享符号通过 ctx 注入, 禁止反向 require('./index'); 纯规则在规范源 _shared/region_admin_rules.js(本地副本 region_admin_rules.js).
const crypto = require('crypto');
const R = require('./region_admin_rules');

function toInt(v) {
  if (typeof v === 'number' && Number.isInteger(v)) return v;
  if (typeof v === 'string' && /^-?\d+$/.test(v.trim())) return parseInt(v.trim(), 10);
  return NaN;
}
function isDupKeyErr(e) {
  const s = String((e && e.errCode) || '') + ' ' + String((e && e.message) || '') + ' ' + String((e && e.errMsg) || '');
  return /duplicate|E11000|\b11000\b|DUPLICATE_KEY/i.test(s);
}
async function getDoc(ctx, name, id) {
  try {
    const r = await ctx.col(name).doc(id).get();
    const d = r && r.data;
    return d && !d.is_deleted ? d : null;
  } catch (e) {
    return null;
  }
}
async function fetchAll(ctx, name, where, maxRows) {
  const LIM = 500;
  const max = maxRows || 1000;
  const out = [];
  for (let skip = 0; skip < max; skip += LIM) {
    const r = await ctx.col(name).where(where).skip(skip).limit(LIM).get();
    const rows = (r && r.data) || [];
    for (const x of rows) out.push(x);
    if (rows.length < LIM) break;
  }
  return out.slice(0, max);
}
function actorOf(ctx) {
  return ctx.operatorAccount || ctx.operatorRole || ctx.openid || '';
}
async function findRegion(ctx, regionId) {
  const rid = R.str(regionId);
  const rows = await fetchAll(ctx, 'region', { region_id: rid, is_deleted: ctx._.neq(true) }, 5);
  return rows.find((x) => !x.is_deleted && R.str(x.region_id) === rid) || null;
}
async function findOrg(ctx, orgId) {
  const oid = R.str(orgId);
  const rows = await fetchAll(ctx, 'partner_org', { org_id: oid, is_deleted: ctx._.neq(true) }, 5);
  return rows.find((x) => !x.is_deleted && R.str(x.org_id) === oid) || null;
}
async function findBinding(ctx, event) {
  const bid = R.str(event.binding_id);
  if (bid) {
    const rows = await fetchAll(ctx, 'region_org_binding', { binding_id: bid, is_deleted: ctx._.neq(true) }, 5);
    return rows.find((x) => !x.is_deleted && x.binding_id === bid) || null;
  }
  const rid = R.str(event.region_id);
  const oid = R.str(event.org_id);
  if (!rid || !oid) return null;
  const rows = await fetchAll(ctx, 'region_org_binding', { region_id: rid, org_id: oid, is_deleted: ctx._.neq(true) }, 20);
  return rows.find((x) => !x.is_deleted && x.status !== 'terminated') || null;
}

// city_enabled 派生写回: 仅重算受影响城市(有非测试区域文档时按是否存在 active 区域决定增删; 无区域文档保留历史值)
async function syncCityEnabled(ctx, cityCodes) {
  const { col, _, now } = ctx;
  const cities = [];
  for (const c of (Array.isArray(cityCodes) ? cityCodes : [])) {
    const s = R.str(c);
    if (s && cities.indexOf(s) < 0) cities.push(s);
  }
  if (cities.length === 0) return { city_enabled: null, changed: false };
  const g = await getDoc(ctx, 'admin_config', 'global');
  let list = g && Array.isArray(g.city_enabled) ? g.city_enabled.slice() : [];
  let changed = false;
  for (const city of cities) {
    const rows = await fetchAll(ctx, 'region', { city_code: city, is_deleted: _.neq(true) }, 500);
    const docs = rows.filter((x) => x && !x.is_deleted && x.is_test !== true && R.str(x.city_code) === city);
    if (docs.length === 0) continue;
    const nx = R.nextCityEnabled(list, city, docs);
    if (nx.changed) { list = nx.list; changed = true; }
  }
  if (changed) {
    await col('admin_config').doc('global').update({ data: { city_enabled: list, updated_at: now } });
    if (typeof ctx.invalidateConfigCache === 'function') ctx.invalidateConfigCache();
  }
  return { city_enabled: list, changed };
}

// ───────── 1. 区域主数据 ─────────
async function region_list(ctx) {
  const { event, adminScope, col, _, ok, fail } = ctx;
  if (!adminScope) return fail('scope_fail_closed', '账号无有效权限作用域, 已拒绝(fail-closed)');
  const where = { is_deleted: _.neq(true) };
  const rid = R.str(event.region_id);
  if (rid) where.region_id = rid;
  const city = R.str(event.city_code);
  if (city) where.city_code = city;
  const st = R.str(event.status);
  if (st) where.status = st;
  if (!adminScope.is_platform) where.region_id = _.in(adminScope.region_ids || []);
  let rows = await fetchAll(ctx, 'region', where, 1000);
  const kw = R.str(event.q).toLowerCase();
  if (kw) rows = rows.filter((x) => (R.str(x.name) + ' ' + R.str(x.region_id) + ' ' + R.str(x.city_code)).toLowerCase().indexOf(kw) >= 0);
  rows.sort((a, b) => (Number(b.created_at) || 0) - (Number(a.created_at) || 0));
  const page = Math.max(1, toInt(event.page) || 1);
  const size = Math.min(100, Math.max(1, toInt(event.size) || 20));
  const total = rows.length;
  return ok({ list: rows.slice((page - 1) * size, page * size), total, page, size });
}

async function region_create(ctx) {
  const { event, adminScope, col, now, ok, fail, openid, logEvent } = ctx;
  if (!adminScope) return fail('scope_fail_closed', '账号无有效权限作用域, 已拒绝(fail-closed)');
  const scopeErr = ctx.assertRegionScope('', '', 'region.manage');
  if (scopeErr) return scopeErr;
  if (!adminScope.is_platform) return fail('SCOPE_FORBIDDEN', '仅平台角色可创建区域');
  const v = R.validateRegionCreate(event);
  if (!v.ok) return fail(v.code, v.msg);
  const f = v.fields;
  const exists = await findRegion(ctx, f.region_id);
  if (exists) return fail('REGION_EXISTS', '区域已存在: ' + f.region_id);
  const doc = Object.assign({
    _id: f.region_id,
    created_by: actorOf(ctx), created_at: now, updated_at: now, is_deleted: false
  }, f);
  try {
    await col('region').add({ data: doc });
  } catch (e) {
    if (isDupKeyErr(e)) return fail('REGION_EXISTS', '区域已存在(并发): ' + f.region_id);
    return fail('REGION_WRITE_FAILED', '区域创建失败: ' + ((e && e.message) || e));
  }
  let cityRes = { city_enabled: null, changed: false };
  if (f.status === 'active') cityRes = await syncCityEnabled(ctx, [f.city_code]);
  await logEvent('P2', 'region_create', openid, {
    region_id: f.region_id, after: doc, city_enabled_changed: cityRes.changed, by: actorOf(ctx)
  });
  return ok({ region: doc, city_enabled: cityRes.city_enabled, city_enabled_changed: cityRes.changed });
}

async function region_update(ctx) {
  const { event, adminScope, col, _, now, ok, fail, openid, logEvent } = ctx;
  if (!adminScope) return fail('scope_fail_closed', '账号无有效权限作用域, 已拒绝(fail-closed)');
  const scopeErr = ctx.assertRegionScope('', '', 'region.manage');
  if (scopeErr) return scopeErr;
  if (!adminScope.is_platform) return fail('SCOPE_FORBIDDEN', '仅平台角色可更新区域');
  const rid = R.str(event.region_id);
  if (!R.validRegionId(rid)) return fail('REGION_BAD_FIELD', 'region_id 必填且合法');
  const old = await findRegion(ctx, rid);
  if (!old) return fail('REGION_NOT_FOUND', '区域不存在: ' + rid);
  if (old.status === 'closed') return fail('REGION_CLOSED', '区域已关闭(closed)只读, 不可更新');
  const v = R.validateRegionUpdate(event);
  if (!v.ok) return fail(v.code, v.msg);
  const cas = { _id: old._id, updated_at: old.updated_at === undefined ? _.exists(false) : old.updated_at };
  const up = await col('region').where(cas).update({ data: Object.assign({}, v.fields, { updated_at: now }) });
  if (!up || !up.stats || up.stats.updated !== 1) return fail('REGION_CONFLICT', '区域更新并发冲突, 请刷新重试');
  const cities = [old.city_code];
  if (v.fields.city_code && v.fields.city_code !== old.city_code) cities.push(v.fields.city_code);
  const cityRes = await syncCityEnabled(ctx, cities);
  const after = Object.assign({}, old, v.fields, { updated_at: now });
  await logEvent('P2', 'region_update', openid, {
    region_id: rid, change_before: { name: old.name, city_code: old.city_code, district_codes: old.district_codes, parent_region_id: old.parent_region_id, geo_policy: old.geo_policy, enforcement: old.enforcement || 'enforce' },
    change_after: v.fields, reason: R.str(event.reason), city_enabled_changed: cityRes.changed, by: actorOf(ctx)
  });
  return ok({ region: after, city_enabled: cityRes.city_enabled, city_enabled_changed: cityRes.changed });
}

async function region_set_status(ctx) {
  const { event, adminScope, col, _, now, ok, fail, openid, logEvent } = ctx;
  if (!adminScope) return fail('scope_fail_closed', '账号无有效权限作用域, 已拒绝(fail-closed)');
  const scopeErr = ctx.assertRegionScope('', '', 'region.pause');
  if (scopeErr) return scopeErr;
  if (!adminScope.is_platform) return fail('SCOPE_FORBIDDEN', '仅平台角色可变更区域状态');
  const rid = R.str(event.region_id);
  if (!R.validRegionId(rid)) return fail('REGION_BAD_FIELD', 'region_id 必填且合法');
  const target = R.str(event.status);
  const reason = R.str(event.reason);
  if (reason.length < 2 || reason.length > 200) return fail('REGION_STATUS_REASON_REQUIRED', '状态变更须填写原因(2~200 字)');
  const old = await findRegion(ctx, rid);
  if (!old) return fail('REGION_NOT_FOUND', '区域不存在: ' + rid);
  const tr = R.canTransitionRegion(old.status, target);
  if (!tr.ok) return fail(tr.code, tr.msg);
  const cas = { _id: old._id, status: old.status, updated_at: old.updated_at === undefined ? _.exists(false) : old.updated_at };
  const up = await col('region').where(cas).update({
    data: { status: target, status_reason: reason, status_changed_by: actorOf(ctx), status_changed_at: now, updated_at: now }
  });
  if (!up || !up.stats || up.stats.updated !== 1) return fail('REGION_CONFLICT', '区域状态并发冲突, 请刷新重试');
  const cityRes = await syncCityEnabled(ctx, [old.city_code]);
  await logEvent('P2', 'region_set_status', openid, {
    region_id: rid, change_before: { status: old.status }, change_after: { status: target },
    reason, city_enabled_changed: cityRes.changed, by: actorOf(ctx)
  });
  return ok({ region_id: rid, previous_status: old.status, status: target, city_enabled: cityRes.city_enabled, city_enabled_changed: cityRes.changed });
}

// ───────── 2. 区域合作方绑定 ─────────
async function region_org_bind(ctx) {
  const { event, adminScope, col, now, ok, fail, openid, logEvent } = ctx;
  if (!adminScope) return fail('scope_fail_closed', '账号无有效权限作用域, 已拒绝(fail-closed)');
  const scopeErr = ctx.assertRegionScope('', '', 'region.manage');
  if (scopeErr) return scopeErr;
  if (!adminScope.is_platform) return fail('SCOPE_FORBIDDEN', '仅平台角色可绑定区域合作方');
  const v = R.validateBindingFields(event, true);
  if (!v.ok) return fail(v.code, v.msg);
  const f = v.fields;
  const region = await findRegion(ctx, f.region_id);
  if (!region) return fail('REGION_NOT_FOUND', '区域不存在: ' + f.region_id);
  if (region.status === 'closed') return fail('REGION_CLOSED', '区域已关闭(closed)只读, 不可新增绑定');
  const org = await findOrg(ctx, f.org_id);
  if (!org) return fail('ORG_NOT_FOUND', '合作方不存在: ' + f.org_id);
  if (org.status === 'terminated') return fail('ORG_TERMINATED', '合作方已终止, 不可绑定');
  if (f.status === 'active' && org.status !== 'active') return fail('ORG_NOT_ACTIVE', '合作方未处于 active, 不可直接设为 active 绑定');
  const bindingId = f.binding_id || ('BIND_' + Date.now().toString(36).toUpperCase() + '_' + crypto.randomBytes(3).toString('hex').toUpperCase());
  if (f.binding_id) {
    const dupId = await fetchAll(ctx, 'region_org_binding', { binding_id: bindingId, is_deleted: ctx._.neq(true) }, 5);
    if (dupId.some((x) => !x.is_deleted)) return fail('REGION_ORG_CONFLICT', 'binding_id 已存在: ' + bindingId);
  }
  const same = await fetchAll(ctx, 'region_org_binding', { region_id: f.region_id, org_id: f.org_id, is_deleted: ctx._.neq(true) }, 20);
  if (same.some((x) => !x.is_deleted && x.status !== 'terminated')) {
    return fail('REGION_ORG_CONFLICT', '该区域与合作方已存在活跃绑定');
  }
  const doc = Object.assign({
    _id: bindingId, binding_id: bindingId,
    created_by: actorOf(ctx), created_at: now, updated_at: now, is_deleted: false
  }, f);
  try {
    await col('region_org_binding').add({ data: doc });
  } catch (e) {
    if (isDupKeyErr(e)) return fail('REGION_ORG_CONFLICT', '绑定已存在(并发)');
    return fail('REGION_ORG_WRITE_FAILED', '绑定创建失败: ' + ((e && e.message) || e));
  }
  await logEvent('P2', 'region_org_bind', openid, {
    binding_id: bindingId, region_id: f.region_id, org_id: f.org_id, after: doc, by: actorOf(ctx)
  });
  return ok({ binding: doc });
}

async function region_org_unbind(ctx) {
  const { event, adminScope, col, _, now, ok, fail, openid, logEvent } = ctx;
  if (!adminScope) return fail('scope_fail_closed', '账号无有效权限作用域, 已拒绝(fail-closed)');
  const scopeErr = ctx.assertRegionScope('', '', 'region.manage');
  if (scopeErr) return scopeErr;
  if (!adminScope.is_platform) return fail('SCOPE_FORBIDDEN', '仅平台角色可解绑区域合作方');
  const reason = R.str(event.reason);
  if (reason.length < 2 || reason.length > 200) return fail('REGION_ORG_REASON_REQUIRED', '解绑须填写原因(2~200 字)');
  const old = await findBinding(ctx, event);
  if (!old) return fail('REGION_ORG_NOT_FOUND', '绑定不存在');
  const tr = R.canTransitionBinding(old.status, 'terminated');
  if (!tr.ok) return fail(tr.code, tr.msg);
  const cas = { _id: old._id, status: old.status, updated_at: old.updated_at === undefined ? _.exists(false) : old.updated_at };
  const up = await col('region_org_binding').where(cas).update({
    data: { status: 'terminated', terminate_reason: reason, terminated_by: actorOf(ctx), terminated_at: now, updated_at: now }
  });
  if (!up || !up.stats || up.stats.updated !== 1) return fail('REGION_ORG_CONFLICT', '解绑并发冲突, 请刷新重试');
  await logEvent('P2', 'region_org_unbind', openid, {
    binding_id: old.binding_id, region_id: old.region_id, org_id: old.org_id,
    change_before: { status: old.status }, change_after: { status: 'terminated' }, reason, by: actorOf(ctx)
  });
  return ok({ binding_id: old.binding_id, region_id: old.region_id, org_id: old.org_id, status: 'terminated' });
}

async function region_org_set_status(ctx) {
  const { event, adminScope, col, _, now, ok, fail, openid, logEvent } = ctx;
  if (!adminScope) return fail('scope_fail_closed', '账号无有效权限作用域, 已拒绝(fail-closed)');
  const scopeErr = ctx.assertRegionScope('', '', 'region.manage');
  if (scopeErr) return scopeErr;
  if (!adminScope.is_platform) return fail('SCOPE_FORBIDDEN', '仅平台角色可变更绑定状态');
  const target = R.str(event.status);
  const reason = R.str(event.reason);
  if (reason.length < 2 || reason.length > 200) return fail('REGION_ORG_REASON_REQUIRED', '状态变更须填写原因(2~200 字)');
  const old = await findBinding(ctx, event);
  if (!old) return fail('REGION_ORG_NOT_FOUND', '绑定不存在');
  const tr = R.canTransitionBinding(old.status, target);
  if (!tr.ok) return fail(tr.code, tr.msg);
  if (target === 'active') {
    const org = await findOrg(ctx, old.org_id);
    if (!org) return fail('ORG_NOT_FOUND', '合作方不存在');
    if (org.status !== 'active') return fail('ORG_NOT_ACTIVE', '合作方未处于 active, 绑定不可启用');
  }
  const cas = { _id: old._id, status: old.status, updated_at: old.updated_at === undefined ? _.exists(false) : old.updated_at };
  const patch = { status: target, status_reason: reason, updated_at: now };
  if (target === 'terminated') {
    patch.terminate_reason = reason;
    patch.terminated_by = actorOf(ctx);
    patch.terminated_at = now;
  }
  const up = await col('region_org_binding').where(cas).update({ data: patch });
  if (!up || !up.stats || up.stats.updated !== 1) return fail('REGION_ORG_CONFLICT', '绑定状态并发冲突, 请刷新重试');
  await logEvent('P2', 'region_org_set_status', openid, {
    binding_id: old.binding_id, region_id: old.region_id, org_id: old.org_id,
    change_before: { status: old.status }, change_after: { status: target }, reason, by: actorOf(ctx)
  });
  return ok({ binding_id: old.binding_id, region_id: old.region_id, org_id: old.org_id, previous_status: old.status, status: target });
}

async function routing_config_set(ctx) {
  const { event, adminScope, col, _, now, ok, fail, openid, logEvent } = ctx;
  if (!adminScope) return fail('scope_fail_closed', '账号无有效权限作用域, 已拒绝(fail-closed)');
  const scopeErr = ctx.assertRegionScope('', '', 'region.manage');
  if (scopeErr) return scopeErr;
  if (!adminScope.is_platform) return fail('SCOPE_FORBIDDEN', '仅平台角色可更新区域路由配置');
  const rid = R.str(event.region_id);
  if (!R.validRegionId(rid)) return fail('REGION_BAD_FIELD', 'region_id 必填且合法');
  const reason = R.str(event.reason);
  if (reason.length < 2 || reason.length > 200) return fail('REGION_CONFIG_REASON_REQUIRED', '路由配置更新须填写原因(2~200 字)');
  const v = R.validateRoutingPatch(event);
  if (!v.ok) return fail(v.code, v.msg);
  const region = await findRegion(ctx, rid);
  if (!region) return fail('REGION_NOT_FOUND', '区域不存在: ' + rid);
  if (region.status === 'closed') return fail('REGION_CLOSED', '区域已关闭(closed)只读, 不可更新路由配置');
  const rows = await fetchAll(ctx, 'region_config', { region_id: rid, status: 'active', is_deleted: _.neq(true) }, 50);
  const active = rows.filter((x) => !x.is_deleted && x.status === 'active').sort((a, b) => (Number(b.version) || 0) - (Number(a.version) || 0))[0];
  if (!active) return fail('REGION_CONFIG_NOT_FOUND', '该区域暂无 active 配置版本, 请先创建并发布区域配置');
  const beforeOv = R.isPlainObject(active.overrides) ? active.overrides : {};
  const merged = Object.assign({}, beforeOv, v.fields);
  const cas = { _id: active._id, updated_at: active.updated_at === undefined ? _.exists(false) : active.updated_at };
  const up = await col('region_config').where(cas).update({ data: { overrides: merged, updated_at: now } });
  if (!up || !up.stats || up.stats.updated !== 1) return fail('REGION_CONFIG_CONFLICT', '路由配置并发冲突, 请刷新重试');
  await logEvent('P2', 'region_routing_config_set', openid, {
    region_id: rid, version: active.version,
    change_before: { routing_mode: beforeOv.routing_mode, capacity_quota_period: beforeOv.capacity_quota_period },
    change_after: { routing_mode: merged.routing_mode, capacity_quota_period: merged.capacity_quota_period },
    reason, by: actorOf(ctx)
  });
  return ok({ region_id: rid, version: active.version, overrides: merged });
}

// ───────── 3. 区域配置中心(版本化) ─────────
async function region_config_get(ctx) {
  const { event, adminScope, ok, fail, _ } = ctx;
  if (!adminScope) return fail('scope_fail_closed', '账号无有效权限作用域, 已拒绝(fail-closed)');
  const rid = R.str(event.region_id);
  if (!R.validRegionId(rid)) return fail('REGION_BAD_FIELD', 'region_id 必填且合法');
  const scopeErr = ctx.assertRegionScope(rid, '', 'region.config.read');
  if (scopeErr) return scopeErr;
  const where = { region_id: rid, is_deleted: _.neq(true) };
  const rows = await fetchAll(ctx, 'region_config', where, 200);
  let list = rows.filter((x) => !x.is_deleted && x.region_id === rid);
  const ver = event.version !== undefined && event.version !== null && event.version !== '' ? toInt(event.version) : NaN;
  if (Number.isInteger(ver)) {
    list = list.filter((x) => Number(x.version) === ver);
    if (list.length === 0) return fail('REGION_CONFIG_VERSION_NOT_FOUND', '配置版本不存在: v' + ver);
  }
  const st = R.str(event.status);
  if (st) list = list.filter((x) => x.status === st);
  list.sort((a, b) => (Number(b.version) || 0) - (Number(a.version) || 0));
  const all = rows.filter((x) => !x.is_deleted && x.region_id === rid).sort((a, b) => (Number(b.version) || 0) - (Number(a.version) || 0));
  const active = all.find((x) => x.status === 'active') || null;
  return ok({ region_id: rid, active, list, total: list.length });
}

async function region_config_set(ctx) {
  const { event, adminScope, col, _, now, ok, fail, openid, logEvent } = ctx;
  if (!adminScope) return fail('scope_fail_closed', '账号无有效权限作用域, 已拒绝(fail-closed)');
  const rid = R.str(event.region_id);
  if (!R.validRegionId(rid)) return fail('REGION_BAD_FIELD', 'region_id 必填且合法');
  const scopeErr = ctx.assertRegionScope(rid, '', 'region.config.write');
  if (scopeErr) return scopeErr;
  if (!adminScope.is_platform) return fail('SCOPE_FORBIDDEN', '仅平台角色可写入区域配置');
  const reason = R.str(event.reason);
  if (reason.length < 2 || reason.length > 200) return fail('REGION_CONFIG_REASON_REQUIRED', '配置写入须填写原因(2~200 字)');
  const region = await findRegion(ctx, rid);
  if (!region) return fail('REGION_NOT_FOUND', '区域不存在: ' + rid);
  if (region.status === 'closed') return fail('REGION_CLOSED', '区域已关闭(closed)只读, 不可写入配置');
  const ov = R.validateOverrides(event.overrides);
  if (!ov.ok) return fail(ov.code, ov.msg);
  const win = R.validateEffectiveWindow(event.effective_from, event.effective_to);
  if (!win.ok) return fail(win.code, win.msg);
  const rows = await fetchAll(ctx, 'region_config', { region_id: rid, is_deleted: _.neq(true) }, 500);
  const version = R.nextConfigVersion(rows);
  const docId = R.configDocId(rid, version);
  const doc = {
    _id: docId, region_id: rid, version, overrides: ov.value,
    status: 'draft', effective_from: win.effective_from, effective_to: win.effective_to,
    change_reason: reason, created_by: actorOf(ctx), created_at: now, updated_at: now, is_deleted: false
  };
  try {
    await col('region_config').add({ data: doc });
  } catch (e) {
    if (isDupKeyErr(e)) return fail('REGION_CONFIG_VERSION_CONFLICT', '配置版本已存在(并发), 请重试');
    return fail('REGION_CONFIG_WRITE_FAILED', '配置写入失败: ' + ((e && e.message) || e));
  }
  await logEvent('P2', 'region_config_set', openid, {
    region_id: rid, version, overrides: ov.value, reason, by: actorOf(ctx)
  });
  return ok({ config: doc });
}

async function region_config_publish(ctx) {
  const { event, adminScope, col, _, now, ok, fail, openid, logEvent } = ctx;
  if (!adminScope) return fail('scope_fail_closed', '账号无有效权限作用域, 已拒绝(fail-closed)');
  const rid = R.str(event.region_id);
  if (!R.validRegionId(rid)) return fail('REGION_BAD_FIELD', 'region_id 必填且合法');
  const scopeErr = ctx.assertRegionScope(rid, '', 'region.config.write');
  if (scopeErr) return scopeErr;
  if (!adminScope.is_platform) return fail('SCOPE_FORBIDDEN', '仅平台角色可发布区域配置');
  const reason = R.str(event.reason);
  if (reason.length < 2 || reason.length > 200) return fail('REGION_CONFIG_REASON_REQUIRED', '配置发布须填写原因(2~200 字)');
  const region = await findRegion(ctx, rid);
  if (!region) return fail('REGION_NOT_FOUND', '区域不存在: ' + rid);
  if (region.status === 'closed') return fail('REGION_CLOSED', '区域已关闭(closed)只读, 不可发布配置');
  const rows = await fetchAll(ctx, 'region_config', { region_id: rid, is_deleted: _.neq(true) }, 500);
  const ver = event.version !== undefined && event.version !== null && event.version !== '' ? toInt(event.version) : NaN;
  let target;
  if (Number.isInteger(ver)) {
    target = rows.find((x) => !x.is_deleted && Number(x.version) === ver);
    if (!target) return fail('REGION_CONFIG_VERSION_NOT_FOUND', '配置版本不存在: v' + ver);
  } else {
    const drafts = rows.filter((x) => !x.is_deleted && x.status === 'draft').sort((a, b) => (Number(b.version) || 0) - (Number(a.version) || 0));
    target = drafts[0];
    if (!target) return fail('REGION_CONFIG_NOT_FOUND', '无 draft 配置可发布');
  }
  if (target.status === 'active') {
    return ok({ region_id: rid, version: Number(target.version), status: 'active', archived_versions: [], idempotent: true });
  }
  if (target.status !== 'draft') return fail('REGION_CONFIG_BAD_STATUS', '仅 draft 配置可发布(归档版本只读)');
  const ov = R.validateOverrides(target.overrides);
  if (!ov.ok) return fail(ov.code, ov.msg);
  const win = R.validateEffectiveWindow(
    event.effective_from !== undefined ? event.effective_from : target.effective_from,
    event.effective_to !== undefined ? event.effective_to : target.effective_to
  );
  if (!win.ok) return fail(win.code, win.msg);
  const cas = { _id: target._id, status: 'draft' };
  if (target.updated_at !== undefined) cas.updated_at = target.updated_at;
  const pub = await col('region_config').where(cas).update({
    data: {
      status: 'active', published_by: actorOf(ctx), published_at: now, publish_reason: reason,
      effective_from: win.effective_from, effective_to: win.effective_to, updated_at: now
    }
  });
  if (!pub || !pub.stats || pub.stats.updated !== 1) return fail('REGION_CONFIG_VERSION_CONFLICT', '配置发布并发冲突, 请重试');
  const archived = [];
  const prevActives = rows.filter((x) => !x.is_deleted && x.status === 'active' && x._id !== target._id);
  for (const p of prevActives) {
    const ar = await col('region_config').where({ _id: p._id, status: 'active' }).update({
      data: { status: 'archived', archived_at: now, updated_at: now }
    });
    if (ar && ar.stats && ar.stats.updated === 1) archived.push(Number(p.version));
  }
  await logEvent('P2', 'region_config_publish', openid, {
    region_id: rid, version: Number(target.version), archived_versions: archived, reason, by: actorOf(ctx)
  });
  return ok({ region_id: rid, version: Number(target.version), status: 'active', archived_versions: archived });
}

async function region_config_rollback(ctx) {
  const { event, adminScope, col, _, now, ok, fail, openid, logEvent } = ctx;
  if (!adminScope) return fail('scope_fail_closed', '账号无有效权限作用域, 已拒绝(fail-closed)');
  const rid = R.str(event.region_id);
  if (!R.validRegionId(rid)) return fail('REGION_BAD_FIELD', 'region_id 必填且合法');
  const scopeErr = ctx.assertRegionScope(rid, '', 'region.config.write');
  if (scopeErr) return scopeErr;
  if (!adminScope.is_platform) return fail('SCOPE_FORBIDDEN', '仅平台角色可回滚区域配置');
  const toVer = toInt(event.to_version);
  if (!Number.isInteger(toVer) || toVer <= 0) return fail('REGION_CONFIG_VERSION_NOT_FOUND', 'to_version 非法');
  const reason = R.str(event.reason);
  if (reason.length < 2 || reason.length > 200) return fail('REGION_CONFIG_REASON_REQUIRED', '配置回滚须填写原因(2~200 字)');
  const region = await findRegion(ctx, rid);
  if (!region) return fail('REGION_NOT_FOUND', '区域不存在: ' + rid);
  if (region.status === 'closed') return fail('REGION_CLOSED', '区域已关闭(closed)只读, 不可回滚配置');
  const rows = await fetchAll(ctx, 'region_config', { region_id: rid, is_deleted: _.neq(true) }, 500);
  const target = rows.find((x) => !x.is_deleted && Number(x.version) === toVer);
  if (!target) return fail('REGION_CONFIG_VERSION_NOT_FOUND', '回滚目标版本不存在: v' + toVer);
  const ov = R.validateOverrides(target.overrides);
  if (!ov.ok) return fail(ov.code, ov.msg);
  const version = R.nextConfigVersion(rows);
  const docId = R.configDocId(rid, version);
  const doc = {
    _id: docId, region_id: rid, version, overrides: ov.value,
    status: 'active', rolled_back_from: toVer,
    effective_from: target.effective_from === undefined ? null : target.effective_from,
    effective_to: target.effective_to === undefined ? null : target.effective_to,
    change_reason: reason, created_by: actorOf(ctx), created_at: now, updated_at: now, is_deleted: false
  };
  try {
    await col('region_config').add({ data: doc });
  } catch (e) {
    if (isDupKeyErr(e)) return fail('REGION_CONFIG_VERSION_CONFLICT', '配置回滚版本已存在(并发), 请重试');
    return fail('REGION_CONFIG_WRITE_FAILED', '配置回滚写入失败: ' + ((e && e.message) || e));
  }
  const archived = [];
  const prevActives = rows.filter((x) => !x.is_deleted && x.status === 'active');
  for (const p of prevActives) {
    const ar = await col('region_config').where({ _id: p._id, status: 'active' }).update({
      data: { status: 'archived', archived_at: now, updated_at: now }
    });
    if (ar && ar.stats && ar.stats.updated === 1) archived.push(Number(p.version));
  }
  await logEvent('P2', 'region_config_rollback', openid, {
    region_id: rid, version, rolled_back_from: toVer, archived_versions: archived, reason, by: actorOf(ctx)
  });
  return ok({ region_id: rid, version, rolled_back_from: toVer, status: 'active', archived_versions: archived });
}

// ───────── 4. 改派审批 ─────────
async function region_override_request(ctx) {
  const { event, adminScope, col, _, now, ok, fail, openid, logEvent } = ctx;
  if (!adminScope) return fail('scope_fail_closed', '账号无有效权限作用域, 已拒绝(fail-closed)');
  const v = R.validateOverrideRequest(event);
  if (!v.ok) return fail(v.code, v.msg);
  const f = v.fields;
  const scopeErr = ctx.assertRegionScope(f.region_id, '', '');
  if (scopeErr) return scopeErr;
  if (!adminScope.is_platform && adminScope.org_id !== f.from_org_id) {
    return fail('SCOPE_FORBIDDEN', '区域角色仅可为本科合方订单申请改派');
  }
  const region = await findRegion(ctx, f.region_id);
  if (!region) return fail('REGION_NOT_FOUND', '区域不存在: ' + f.region_id);
  if (region.status === 'closed') return fail('REGION_CLOSED', '区域已关闭(closed)只读, 不可改派');
  const toBind = await fetchAll(ctx, 'region_org_binding', { region_id: f.region_id, org_id: f.to_org_id, status: 'active', is_deleted: _.neq(true) }, 10);
  if (!toBind.some((x) => !x.is_deleted && x.status === 'active')) {
    return fail('REGION_ORG_NOT_FOUND', '目标合作方在该区域无有效 active 绑定');
  }
  let order = null;
  if (f.order_id) {
    order = await getDoc(ctx, 'order_main', f.order_id);
    if (!order) return fail('ORDER_NOT_FOUND', '订单不存在: ' + f.order_id);
    if (order.region_id && order.region_id !== f.region_id) return fail('OVERRIDE_REGION_MISMATCH', '订单归属区域与申请区域不一致');
    if (order.org_id && order.org_id !== f.from_org_id) return fail('OVERRIDE_FROM_MISMATCH', 'from_org_id 与订单当前归属不一致');
    const lock = R.overrideOrderLock(order);
    if (!lock.ok) return fail(lock.code, lock.msg);
  }
  let demand = null;
  if (f.demand_id) {
    demand = await getDoc(ctx, 'demand', f.demand_id);
    if (!demand) return fail('DEMAND_NOT_FOUND', '需求不存在: ' + f.demand_id);
    if (demand.region_id && demand.region_id !== f.region_id) return fail('OVERRIDE_REGION_MISMATCH', '需求归属区域与申请区域不一致');
    if (demand.org_id && demand.org_id !== f.from_org_id) return fail('OVERRIDE_FROM_MISMATCH', 'from_org_id 与需求当前归属不一致');
  }
  const pendWhere = { region_id: f.region_id, status: 'pending', is_deleted: _.neq(true) };
  if (f.order_id) pendWhere.order_id = f.order_id;
  else pendWhere.demand_id = f.demand_id;
  const pend = await fetchAll(ctx, 'region_assignment_override', pendWhere, 10);
  if (pend.some((x) => !x.is_deleted && x.status === 'pending')) return fail('OVERRIDE_PENDING_EXISTS', '该订单/需求已有待审批改派单');
  const overrideId = 'OVR_' + Date.now().toString(36).toUpperCase() + '_' + crypto.randomBytes(3).toString('hex').toUpperCase();
  const doc = {
    _id: overrideId, override_id: overrideId,
    order_id: f.order_id || '', demand_id: f.demand_id || '',
    region_id: f.region_id, from_org_id: f.from_org_id, to_org_id: f.to_org_id,
    reason: f.reason, applicant: actorOf(ctx), approver: '',
    status: 'pending', created_at: now, updated_at: now, is_deleted: false
  };
  try {
    await col('region_assignment_override').add({ data: doc });
  } catch (e) {
    return fail('OVERRIDE_WRITE_FAILED', '改派申请写入失败: ' + ((e && e.message) || e));
  }
  await logEvent('P2', 'region_override_request', openid, {
    override_id: overrideId, region_id: f.region_id, order_id: doc.order_id, demand_id: doc.demand_id,
    from_org_id: f.from_org_id, to_org_id: f.to_org_id, reason: f.reason, by: actorOf(ctx)
  });
  return ok({ override: doc });
}

async function region_override_approve(ctx) {
  const { event, adminScope, col, _, now, ok, fail, openid, logEvent } = ctx;
  if (!adminScope) return fail('scope_fail_closed', '账号无有效权限作用域, 已拒绝(fail-closed)');
  if (!adminScope.is_platform) return fail('SCOPE_FORBIDDEN', '仅平台角色可审批改派单');
  const scopeErr = ctx.assertRegionScope('', '', '');
  if (scopeErr) return scopeErr;
  const overrideId = R.str(event.override_id);
  if (!R.validId(overrideId)) return fail('OVERRIDE_BAD_FIELD', 'override_id 必填');
  const dv = R.validateOverrideDecision(event.decision, event.reason);
  if (!dv.ok) return fail(dv.code, dv.msg);
  const old = await getDoc(ctx, 'region_assignment_override', overrideId);
  if (!old) return fail('OVERRIDE_NOT_FOUND', '改派单不存在: ' + overrideId);
  if (old.status !== 'pending') return fail('OVERRIDE_CONFLICT', '改派单已处理(非 pending): ' + old.status);
  const actor = actorOf(ctx);
  if (old.applicant && actor && old.applicant === actor) return fail('OVERRIDE_SELF_APPROVAL', '申请人不可自批改派单');
  if (dv.decision === 'rejected') {
    const cas = { _id: old._id, status: 'pending' };
    if (old.updated_at !== undefined) cas.updated_at = old.updated_at;
    const up = await col('region_assignment_override').where(cas).update({
      data: { status: 'rejected', approver: actor, approve_reason: dv.reason, decided_at: now, updated_at: now }
    });
    if (!up || !up.stats || up.stats.updated !== 1) return fail('OVERRIDE_CONFLICT', '改派审批并发冲突, 请刷新重试');
    await logEvent('P2', 'region_override_approve', openid, {
      override_id: overrideId, region_id: old.region_id, decision: 'rejected', reason: dv.reason, by: actor
    });
    return ok({ override_id: overrideId, status: 'rejected', region_id: old.region_id });
  }
  // approved: 复核区域/绑定/订单资金锁定
  const region = await findRegion(ctx, old.region_id);
  if (!region) return fail('REGION_NOT_FOUND', '区域不存在: ' + old.region_id);
  if (region.status === 'closed') return fail('REGION_CLOSED', '区域已关闭(closed)只读, 不可审批改派');
  const bind = await fetchAll(ctx, 'region_org_binding', { region_id: old.region_id, org_id: old.to_org_id, status: 'active', is_deleted: _.neq(true) }, 10);
  if (!bind.some((x) => !x.is_deleted && x.status === 'active')) {
    return fail('REGION_ORG_NOT_FOUND', '目标合作方在该区域无有效 active 绑定');
  }
  let order = null;
  if (old.order_id) {
    order = await getDoc(ctx, 'order_main', old.order_id);
    if (!order) return fail('ORDER_NOT_FOUND', '订单不存在: ' + old.order_id);
    const lock = R.overrideOrderLock(order);
    if (!lock.ok) return fail(lock.code, lock.msg);
  }
  let demand = null;
  if (old.demand_id) {
    demand = await getDoc(ctx, 'demand', old.demand_id);
    if (!demand) return fail('DEMAND_NOT_FOUND', '需求不存在: ' + old.demand_id);
  }
  const cas = { _id: old._id, status: 'pending' };
  if (old.updated_at !== undefined) cas.updated_at = old.updated_at;
  const up = await col('region_assignment_override').where(cas).update({
    data: { status: 'approved', approver: actor, approve_reason: dv.reason, decided_at: now, updated_at: now, applied_at: now }
  });
  if (!up || !up.stats || up.stats.updated !== 1) return fail('OVERRIDE_CONFLICT', '改派审批并发冲突, 请刷新重试');
  if (order) {
    await col('order_main').doc(order._id).update({ data: { org_id: old.to_org_id, region_override_id: overrideId, updated_at: now } });
  }
  if (demand) {
    await col('demand').doc(demand._id).update({ data: { org_id: old.to_org_id, region_override_id: overrideId, updated_at: now } });
  }
  await logEvent('P2', 'region_override_approve', openid, {
    override_id: overrideId, region_id: old.region_id, decision: 'approved',
    order_id: old.order_id, demand_id: old.demand_id,
    change_before: { org_id: old.from_org_id }, change_after: { org_id: old.to_org_id },
    reason: dv.reason, by: actor
  });
  return ok({ override_id: overrideId, status: 'approved', region_id: old.region_id, order_id: old.order_id, demand_id: old.demand_id, from_org_id: old.from_org_id, to_org_id: old.to_org_id });
}

async function region_override_list(ctx) {
  const { event, adminScope, _, ok, fail } = ctx;
  if (!adminScope) return fail('scope_fail_closed', '账号无有效权限作用域, 已拒绝(fail-closed)');
  const where = { is_deleted: _.neq(true) };
  const rid = R.str(event.region_id);
  if (rid) {
    const scopeErr = ctx.assertRegionScope(rid, '', '');
    if (scopeErr) return scopeErr;
    where.region_id = rid;
  } else if (!adminScope.is_platform) {
    where.region_id = _.in(adminScope.region_ids || []);
  }
  const st = R.str(event.status);
  if (st) where.status = st;
  const oid = R.str(event.order_id);
  if (oid) where.order_id = oid;
  const did = R.str(event.demand_id);
  if (did) where.demand_id = did;
  const rows = await fetchAll(ctx, 'region_assignment_override', where, 500);
  const list = rows.filter((x) => !x.is_deleted).sort((a, b) => (Number(b.created_at) || 0) - (Number(a.created_at) || 0));
  const page = Math.max(1, toInt(event.page) || 1);
  const size = Math.min(100, Math.max(1, toInt(event.size) || 20));
  const total = list.length;
  return ok({ list: list.slice((page - 1) * size, page * size), total, page, size });
}

module.exports = {
  region_list, region_create, region_update, region_set_status,
  region_org_bind, region_org_unbind, region_org_set_status, routing_config_set,
  region_config_get, region_config_set, region_config_publish, region_config_rollback,
  region_override_request, region_override_approve, region_override_list
};
