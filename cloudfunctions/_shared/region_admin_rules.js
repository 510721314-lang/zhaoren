// 区域联营 · 区域主数据/绑定/配置中心/改派审批 纯规则(规范源 _shared/region_admin_rules.js)
// 2027-01-02 P0 技术遗留补齐(P0-L1~L4)：零 DB、零 wx-server-sdk、确定性、可单测。
// 约定：所有校验失败返回 { ok:false, code, msg }；成功返回 { ok:true, ... }；不抛异常。
'use strict';

const REGION_STATUSES = ['draft', 'active', 'suspended', 'closed'];
const REGION_ENFORCEMENT_MODES = ['shadow', 'enforce'];
const REGION_TRANSITIONS = {
  draft: ['active', 'closed'],
  active: ['suspended', 'closed'],
  suspended: ['active', 'closed'],
  closed: []
};
const BINDING_STATUSES = ['active', 'suspended', 'terminated'];
const BINDING_TRANSITIONS = {
  active: ['suspended', 'terminated'],
  suspended: ['active', 'terminated'],
  terminated: []
};
const CONFIG_STATUSES = ['draft', 'active', 'archived'];
const ROUTING_MODES = ['priority', 'weighted', 'manual'];
const QUOTA_PERIODS = ['month', 'week', 'custom'];
const OVERRIDE_STATUSES = ['pending', 'approved', 'rejected'];
// 已支付/已结算(含履约中/已完成/退款/争议)订单归属不可人工改派；仅未支付前置态允许
const OVERRIDE_LOCKED_STATUSES = ['S2', 'S2_6', 'S3', 'S3_6', 'S4', 'S5', 'S6', 'S7', 'S8', 'S9', 'S10'];
const ID_RE = /^[A-Za-z0-9_\-:.]{1,96}$/;
const REGION_ID_RE = /^[A-Za-z0-9_\-]{2,64}$/;

function str(v) { return typeof v === 'string' ? v.trim() : ''; }
function toInt(v) { const n = Number(v); return Number.isInteger(n) ? n : NaN; }
function isPlainObject(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
function validId(v) { const s = str(v); return !!s && ID_RE.test(s); }
function validRegionId(v) { const s = str(v); return !!s && REGION_ID_RE.test(s); }

function sanitizeStringArray(arr, maxItems, maxLen) {
  if (!Array.isArray(arr)) return null;
  const out = [];
  for (const raw of arr) {
    const s = str(raw);
    if (!s || s.length > (maxLen || 64)) return null;
    if (out.indexOf(s) < 0) out.push(s);
    if (out.length > (maxItems || 100)) return null;
  }
  return out;
}

function validateGeoPolicy(v) {
  if (v === null || v === undefined || v === '') return { ok: true, value: null };
  if (!isPlainObject(v)) return { ok: false, code: 'REGION_BAD_FIELD', msg: 'geo_policy 须为对象或空' };
  let s = '';
  try { s = JSON.stringify(v); } catch (e) { return { ok: false, code: 'REGION_BAD_FIELD', msg: 'geo_policy 非法' }; }
  if (s.length > 2000) return { ok: false, code: 'REGION_BAD_FIELD', msg: 'geo_policy 过大(≤2000 字符)' };
  return { ok: true, value: v };
}

// ───────── 区域主数据校验 ─────────
function validateRegionCreate(input) {
  const inp = input || {};
  const regionId = str(inp.region_id);
  if (!validRegionId(regionId)) return { ok: false, code: 'REGION_BAD_FIELD', msg: 'region_id 须为 2~64 位字母/数字/下划线/连字符' };
  const name = str(inp.name);
  if (!name || name.length > 60) return { ok: false, code: 'REGION_BAD_FIELD', msg: 'name 必填且 ≤60 字' };
  const cityCode = str(inp.city_code);
  if (!cityCode || cityCode.length > 32) return { ok: false, code: 'REGION_BAD_FIELD', msg: 'city_code 必填且 ≤32 字' };
  const districts = inp.district_codes === undefined || inp.district_codes === null
    ? [] : sanitizeStringArray(inp.district_codes, 100, 64);
  if (districts === null) return { ok: false, code: 'REGION_BAD_FIELD', msg: 'district_codes 须为字符串数组(≤100 项, 每项 ≤64 字)' };
  let parentRegionId = null;
  if (inp.parent_region_id !== undefined && inp.parent_region_id !== null && inp.parent_region_id !== '') {
    parentRegionId = str(inp.parent_region_id);
    if (!validRegionId(parentRegionId)) return { ok: false, code: 'REGION_BAD_FIELD', msg: 'parent_region_id 非法' };
    if (parentRegionId === regionId) return { ok: false, code: 'REGION_BAD_FIELD', msg: 'parent_region_id 不能指向自身' };
  }
  const gp = validateGeoPolicy(inp.geo_policy);
  if (!gp.ok) return gp;
  const status = inp.status === undefined || inp.status === null || inp.status === '' ? 'draft' : str(inp.status);
  if (['draft', 'active'].indexOf(status) < 0) {
    return { ok: false, code: 'REGION_BAD_FIELD', msg: '新建区域 status 仅支持 draft/active(缺省 draft)' };
  }
  const enforcement = inp.enforcement === undefined || inp.enforcement === null || inp.enforcement === '' ? 'enforce' : str(inp.enforcement);
  if (REGION_ENFORCEMENT_MODES.indexOf(enforcement) < 0) {
    return { ok: false, code: 'REGION_BAD_FIELD', msg: 'enforcement 仅支持 shadow/enforce(缺省 enforce)' };
  }
  return {
    ok: true,
    fields: {
      region_id: regionId, name, city_code: cityCode, district_codes: districts,
      parent_region_id: parentRegionId, geo_policy: gp.value, status, enforcement
    }
  };
}

function validateRegionUpdate(input) {
  const inp = input || {};
  const fields = {};
  if (inp.name !== undefined) {
    const name = str(inp.name);
    if (!name || name.length > 60) return { ok: false, code: 'REGION_BAD_FIELD', msg: 'name 须为 1~60 字' };
    fields.name = name;
  }
  if (inp.city_code !== undefined) {
    const cityCode = str(inp.city_code);
    if (!cityCode || cityCode.length > 32) return { ok: false, code: 'REGION_BAD_FIELD', msg: 'city_code 须为 1~32 字' };
    fields.city_code = cityCode;
  }
  if (inp.district_codes !== undefined) {
    const districts = sanitizeStringArray(inp.district_codes, 100, 64);
    if (districts === null) return { ok: false, code: 'REGION_BAD_FIELD', msg: 'district_codes 须为字符串数组(≤100 项)' };
    fields.district_codes = districts;
  }
  if (inp.parent_region_id !== undefined) {
    if (inp.parent_region_id === null || inp.parent_region_id === '') fields.parent_region_id = null;
    else {
      const pid = str(inp.parent_region_id);
      if (!validRegionId(pid)) return { ok: false, code: 'REGION_BAD_FIELD', msg: 'parent_region_id 非法' };
      fields.parent_region_id = pid;
    }
  }
  if (inp.geo_policy !== undefined) {
    const gp = validateGeoPolicy(inp.geo_policy);
    if (!gp.ok) return gp;
    fields.geo_policy = gp.value;
  }
  if (inp.enforcement !== undefined) {
    const ef = str(inp.enforcement);
    if (REGION_ENFORCEMENT_MODES.indexOf(ef) < 0) return { ok: false, code: 'REGION_BAD_FIELD', msg: 'enforcement 仅支持 shadow/enforce' };
    fields.enforcement = ef;
  }
  if (Object.keys(fields).length === 0) return { ok: false, code: 'REGION_BAD_FIELD', msg: '无可更新字段(name/city_code/district_codes/parent_region_id/geo_policy/enforcement)' };
  return { ok: true, fields };
}

function canTransitionRegion(from, to) {
  const f = str(from);
  const t = str(to);
  if (REGION_STATUSES.indexOf(f) < 0 || REGION_STATUSES.indexOf(t) < 0) {
    return { ok: false, code: 'REGION_BAD_FIELD', msg: '区域状态仅支持 draft/active/suspended/closed' };
  }
  if (f === t) return { ok: false, code: 'REGION_STATUS_UNCHANGED', msg: '状态未变化: ' + t };
  const allowed = REGION_TRANSITIONS[f] || [];
  if (allowed.indexOf(t) < 0) {
    return { ok: false, code: 'REGION_STATUS_TRANSITION', msg: `不允许的状态流转: ${f} → ${t}` };
  }
  return { ok: true };
}

// 旧键 city_enabled 派生(按受影响城市增量更新；无任何区域文档的城市保留原值不动=保护历史城市)
// regionDocs: 该城市下非删除区域文档(调用方负责过滤 is_deleted / 可排除 is_test)
function nextCityEnabled(prevCities, cityCode, regionDocs) {
  const city = str(cityCode);
  const prev = Array.isArray(prevCities) ? prevCities.map(str).filter(Boolean) : [];
  if (!city) return { list: prev.slice(), changed: false };
  const docs = (Array.isArray(regionDocs) ? regionDocs : []).filter((d) => d && !d.is_deleted && d.city_code === city);
  if (docs.length === 0) return { list: prev.slice(), changed: false };
  const hasActive = docs.some((d) => d.status === 'active');
  const idx = prev.indexOf(city);
  const list = prev.slice();
  if (hasActive && idx < 0) list.push(city);
  if (!hasActive && idx >= 0) list.splice(idx, 1);
  return { list, changed: JSON.stringify(list) !== JSON.stringify(prev) };
}

// ───────── 区域合作方绑定校验 ─────────
function validateBindingFields(input, isCreate) {
  const inp = input || {};
  const fields = {};
  if (isCreate) {
    const regionId = str(inp.region_id);
    const orgId = str(inp.org_id);
    if (!validRegionId(regionId)) return { ok: false, code: 'REGION_ORG_BAD_FIELD', msg: 'region_id 必填且合法' };
    if (!validId(orgId)) return { ok: false, code: 'REGION_ORG_BAD_FIELD', msg: 'org_id 必填且合法' };
    fields.region_id = regionId;
    fields.org_id = orgId;
    if (inp.binding_id !== undefined && inp.binding_id !== null && inp.binding_id !== '') {
      const bid = str(inp.binding_id);
      if (!validId(bid)) return { ok: false, code: 'REGION_ORG_BAD_FIELD', msg: 'binding_id 非法' };
      fields.binding_id = bid;
    }
  }
  if (!isCreate || inp.priority !== undefined) {
    if (inp.priority !== undefined) {
      const p = toInt(inp.priority);
      if (!Number.isInteger(p) || p < 0 || p > 1000) return { ok: false, code: 'REGION_ORG_BAD_FIELD', msg: 'priority 须为 0~1000 整数' };
      fields.priority = p;
    } else if (isCreate) fields.priority = 0;
  }
  if (inp.weight !== undefined) {
    const w = toInt(inp.weight);
    if (!Number.isInteger(w) || w < 1 || w > 1000) return { ok: false, code: 'REGION_ORG_BAD_FIELD', msg: 'weight 须为 1~1000 整数' };
    fields.weight = w;
  } else if (isCreate) fields.weight = 1;
  if (inp.scene_whitelist !== undefined) {
    const sw = sanitizeStringArray(inp.scene_whitelist, 50, 32);
    if (sw === null) return { ok: false, code: 'REGION_ORG_BAD_FIELD', msg: 'scene_whitelist 须为字符串数组(≤50 项)' };
    fields.scene_whitelist = sw;
  } else if (isCreate) fields.scene_whitelist = [];
  if (inp.capacity_quota !== undefined) {
    const cq = toInt(inp.capacity_quota);
    if (!Number.isInteger(cq) || cq < 0 || cq > 1000000000) return { ok: false, code: 'REGION_ORG_BAD_FIELD', msg: 'capacity_quota 须为非负整数(≤1e9)' };
    fields.capacity_quota = cq;
  } else if (isCreate) fields.capacity_quota = 0;
  if (inp.quota_used !== undefined) {
    const qu = toInt(inp.quota_used);
    if (!Number.isInteger(qu) || qu < 0 || qu > 1000000000) return { ok: false, code: 'REGION_ORG_BAD_FIELD', msg: 'quota_used 须为非负整数' };
    fields.quota_used = qu;
  } else if (isCreate) fields.quota_used = 0;
  if (inp.quota_period !== undefined) {
    const qp = str(inp.quota_period);
    if (QUOTA_PERIODS.indexOf(qp) < 0) return { ok: false, code: 'REGION_ORG_BAD_FIELD', msg: 'quota_period 仅支持 month/week/custom' };
    fields.quota_period = qp;
  } else if (isCreate) fields.quota_period = 'month';
  if (inp.assignment_cursor !== undefined) {
    const ac = toInt(inp.assignment_cursor);
    if (!Number.isInteger(ac) || ac < 0) return { ok: false, code: 'REGION_ORG_BAD_FIELD', msg: 'assignment_cursor 须为非负整数' };
    fields.assignment_cursor = ac;
  } else if (isCreate) fields.assignment_cursor = 0;
  if (inp.random_seed !== undefined) {
    if (inp.random_seed === null || inp.random_seed === '') fields.random_seed = null;
    else if (typeof inp.random_seed === 'string' || typeof inp.random_seed === 'number') {
      const rs = String(inp.random_seed).trim();
      if (rs.length > 64) return { ok: false, code: 'REGION_ORG_BAD_FIELD', msg: 'random_seed 过长(≤64)' };
      fields.random_seed = typeof inp.random_seed === 'number' ? inp.random_seed : rs;
    } else return { ok: false, code: 'REGION_ORG_BAD_FIELD', msg: 'random_seed 须为字符串/数字/空' };
  } else if (isCreate) fields.random_seed = null;
  if (inp.last_assigned_at !== undefined) {
    if (inp.last_assigned_at === null || inp.last_assigned_at === '') fields.last_assigned_at = null;
    else {
      const ts = Number(inp.last_assigned_at);
      if (!Number.isFinite(ts) || ts < 0) return { ok: false, code: 'REGION_ORG_BAD_FIELD', msg: 'last_assigned_at 须为毫秒时间戳' };
      fields.last_assigned_at = ts;
    }
  } else if (isCreate) fields.last_assigned_at = null;
  const ef = inp.effective_from !== undefined ? inp.effective_from : null;
  const et = inp.effective_to !== undefined ? inp.effective_to : null;
  if (ef !== null || et !== null) {
    const from = ef === null || ef === '' ? null : Number(ef);
    const to = et === null || et === '' ? null : Number(et);
    if ((from !== null && !Number.isFinite(from)) || (to !== null && !Number.isFinite(to))) {
      return { ok: false, code: 'REGION_ORG_BAD_FIELD', msg: 'effective_from/to 须为毫秒时间戳或空' };
    }
    if (from !== null && to !== null && from >= to) return { ok: false, code: 'REGION_ORG_BAD_FIELD', msg: 'effective_from 须小于 effective_to' };
    fields.effective_from = from;
    fields.effective_to = to;
  } else if (isCreate) {
    fields.effective_from = null;
    fields.effective_to = null;
  }
  if (inp.status !== undefined) {
    const st = str(inp.status);
    if (BINDING_STATUSES.indexOf(st) < 0) return { ok: false, code: 'REGION_ORG_BAD_FIELD', msg: '绑定状态仅支持 active/suspended/terminated' };
    if (isCreate && st === 'terminated') return { ok: false, code: 'REGION_ORG_BAD_FIELD', msg: '新建绑定不能直接为 terminated' };
    fields.status = st;
  } else if (isCreate) fields.status = 'active';
  if (!isCreate && Object.keys(fields).length === 0) {
    return { ok: false, code: 'REGION_ORG_BAD_FIELD', msg: '无可更新字段' };
  }
  return { ok: true, fields };
}

function canTransitionBinding(from, to) {
  const f = str(from);
  const t = str(to);
  if (BINDING_STATUSES.indexOf(f) < 0 || BINDING_STATUSES.indexOf(t) < 0) {
    return { ok: false, code: 'REGION_ORG_BAD_FIELD', msg: '绑定状态仅支持 active/suspended/terminated' };
  }
  if (f === t) return { ok: false, code: 'REGION_ORG_STATUS_UNCHANGED', msg: '状态未变化: ' + t };
  const allowed = BINDING_TRANSITIONS[f] || [];
  if (allowed.indexOf(t) < 0) return { ok: false, code: 'REGION_ORG_STATUS_TRANSITION', msg: `不允许的状态流转: ${f} → ${t}` };
  return { ok: true };
}

// ───────── 区域配置中心(版本化) ─────────
function validateOverrides(v) {
  if (v === undefined || v === null) return { ok: true, value: {} };
  if (!isPlainObject(v)) return { ok: false, code: 'REGION_CONFIG_BAD_FIELD', msg: 'overrides 须为对象' };
  const keys = Object.keys(v);
  if (keys.length > 30) return { ok: false, code: 'REGION_CONFIG_BAD_FIELD', msg: 'overrides 字段过多(≤30)' };
  for (const k of keys) {
    if (!/^[A-Za-z0-9_]{1,40}$/.test(k)) return { ok: false, code: 'REGION_CONFIG_BAD_FIELD', msg: 'overrides 非法字段名: ' + k };
  }
  let s = '';
  try { s = JSON.stringify(v); } catch (e) { return { ok: false, code: 'REGION_CONFIG_BAD_FIELD', msg: 'overrides 不可序列化' }; }
  if (s.length > 4000) return { ok: false, code: 'REGION_CONFIG_BAD_FIELD', msg: 'overrides 过大(≤4000 字符)' };
  if (v.routing_mode !== undefined && ROUTING_MODES.indexOf(str(v.routing_mode)) < 0) {
    return { ok: false, code: 'REGION_CONFIG_BAD_FIELD', msg: 'routing_mode 仅支持 priority/weighted/manual' };
  }
  if (v.capacity_quota_period !== undefined && QUOTA_PERIODS.indexOf(str(v.capacity_quota_period)) < 0) {
    return { ok: false, code: 'REGION_CONFIG_BAD_FIELD', msg: 'capacity_quota_period 仅支持 month/week/custom' };
  }
  return { ok: true, value: JSON.parse(s) };
}

function validateEffectiveWindow(from, to) {
  const f = from === undefined || from === null || from === '' ? null : Number(from);
  const t = to === undefined || to === null || to === '' ? null : Number(to);
  if (f !== null && !Number.isFinite(f)) return { ok: false, code: 'REGION_CONFIG_BAD_FIELD', msg: 'effective_from 非法' };
  if (t !== null && !Number.isFinite(t)) return { ok: false, code: 'REGION_CONFIG_BAD_FIELD', msg: 'effective_to 非法' };
  if (f !== null && t !== null && f >= t) return { ok: false, code: 'REGION_CONFIG_BAD_FIELD', msg: 'effective_from 须小于 effective_to' };
  return { ok: true, effective_from: f, effective_to: t };
}

function validateRoutingPatch(input) {
  const inp = input || {};
  const fields = {};
  if (inp.routing_mode !== undefined) {
    const rm = str(inp.routing_mode);
    if (ROUTING_MODES.indexOf(rm) < 0) return { ok: false, code: 'REGION_CONFIG_BAD_FIELD', msg: 'routing_mode 仅支持 priority/weighted/manual' };
    fields.routing_mode = rm;
  }
  if (inp.capacity_quota_period !== undefined) {
    const qp = str(inp.capacity_quota_period);
    if (QUOTA_PERIODS.indexOf(qp) < 0) return { ok: false, code: 'REGION_CONFIG_BAD_FIELD', msg: 'capacity_quota_period 仅支持 month/week/custom' };
    fields.capacity_quota_period = qp;
  }
  if (Object.keys(fields).length === 0) return { ok: false, code: 'REGION_CONFIG_BAD_FIELD', msg: '无可更新路由字段(routing_mode/capacity_quota_period)' };
  return { ok: true, fields };
}

function nextConfigVersion(rows) {
  let max = 0;
  for (const r of (Array.isArray(rows) ? rows : [])) {
    const v = Number(r && r.version);
    if (Number.isInteger(v) && v > max) max = v;
  }
  return max + 1;
}

function configDocId(regionId, version) {
  return 'cfg_' + str(regionId).toLowerCase() + '_v' + Number(version);
}

// ───────── 改派审批 ─────────
function validateOverrideRequest(input) {
  const inp = input || {};
  const regionId = str(inp.region_id);
  const orderId = str(inp.order_id);
  const demandId = str(inp.demand_id);
  const fromOrgId = str(inp.from_org_id);
  const toOrgId = str(inp.to_org_id);
  const reason = str(inp.reason);
  if (!validRegionId(regionId)) return { ok: false, code: 'OVERRIDE_BAD_FIELD', msg: 'region_id 必填且合法' };
  if (!validId(fromOrgId) || !validId(toOrgId)) return { ok: false, code: 'OVERRIDE_BAD_FIELD', msg: 'from_org_id/to_org_id 必填且合法' };
  if (fromOrgId === toOrgId) return { ok: false, code: 'OVERRIDE_BAD_FIELD', msg: 'from_org_id 与 to_org_id 不能相同' };
  if (!orderId && !demandId) return { ok: false, code: 'OVERRIDE_BAD_FIELD', msg: 'order_id/demand_id 至少填一个' };
  if (orderId && !validId(orderId)) return { ok: false, code: 'OVERRIDE_BAD_FIELD', msg: 'order_id 非法' };
  if (demandId && !validId(demandId)) return { ok: false, code: 'OVERRIDE_BAD_FIELD', msg: 'demand_id 非法' };
  if (reason.length < 2 || reason.length > 200) return { ok: false, code: 'OVERRIDE_BAD_FIELD', msg: 'reason 必填(2~200 字)' };
  return { ok: true, fields: { region_id: regionId, order_id: orderId, demand_id: demandId, from_org_id: fromOrgId, to_org_id: toOrgId, reason } };
}

// 订单归属锁定判定：已支付/已结算/履约中订单不可改派（须走售后改派流程）
function overrideOrderLock(order) {
  if (!order) return { ok: true, locked: false };
  const status = str(order.status);
  if (OVERRIDE_LOCKED_STATUSES.indexOf(status) >= 0) {
    return { ok: false, locked: true, code: 'ORDER_PAID_LOCKED', msg: '已支付/已结算订单不可改派归属(状态 ' + status + '), 请走售后改派流程' };
  }
  const fund = isPlainObject(order.fund) ? order.fund : {};
  const paidFen = Number(fund.paid_fen !== undefined ? fund.paid_fen : order.paid_fen);
  if (Number.isFinite(paidFen) && paidFen > 0) {
    return { ok: false, locked: true, code: 'ORDER_PAID_LOCKED', msg: '已支付订单不可改派归属, 请走售后改派流程' };
  }
  if (order.paid_at || fund.settled_at || order.settled_at) {
    return { ok: false, locked: true, code: 'ORDER_PAID_LOCKED', msg: '已支付/已结算订单不可改派归属' };
  }
  return { ok: true, locked: false };
}

function validateOverrideDecision(decision, reason) {
  const d = str(decision);
  const r = str(reason);
  if (d !== 'approved' && d !== 'rejected') {
    return { ok: false, code: 'OVERRIDE_BAD_FIELD', msg: 'decision 仅支持 approved/rejected' };
  }
  if (d === 'rejected' && (r.length < 2 || r.length > 200)) {
    return { ok: false, code: 'OVERRIDE_REJECT_REASON_REQUIRED', msg: '驳回须填写原因(2~200 字)' };
  }
  if (r.length > 200) return { ok: false, code: 'OVERRIDE_BAD_FIELD', msg: 'reason 过长(≤200 字)' };
  return { ok: true, decision: d, reason: r };
}

module.exports = {
  REGION_STATUSES, REGION_TRANSITIONS, REGION_ENFORCEMENT_MODES, BINDING_STATUSES, BINDING_TRANSITIONS,
  CONFIG_STATUSES, ROUTING_MODES, QUOTA_PERIODS, OVERRIDE_STATUSES, OVERRIDE_LOCKED_STATUSES,
  str, toInt, isPlainObject, validId, validRegionId,
  validateRegionCreate, validateRegionUpdate, canTransitionRegion, nextCityEnabled,
  validateBindingFields, canTransitionBinding,
  validateOverrides, validateEffectiveWindow, validateRoutingPatch, nextConfigVersion, configDocId,
  validateOverrideRequest, overrideOrderLock, validateOverrideDecision
};
