// region.js — 区域联营 TP-3(路径 B): 区域费率解析 + 订单快照读取(规范源/单一实现, 纯解析零资金动作)
// 依据: docs/specs/region-joint-operation-tp3-change-list-draft-v1.0.md §一/§三(实施蓝图, D-D 立项后开工令);
//       docs/specs/region-joint-operation-l3-verified-boundaries-v1.0.md(路径 B: 5 注入点, @VERIFIED 文件零触碰);
//       方案 docs/specs/region-joint-operation-enhancement-spec.md §5(数据模型)/§7.2(region 单一真源)/§9.2(结算规则版本)。
// 铁律:
//   ①零触碰 order-action/index.js 与 money_rules.js(文件级 @VERIFIED); 拆分本体仍是 splitOrderAmount, 本模块只提供费率数值。
//   ②订单后续环节(pay/confirm/change)费率一律按订单快照版本(resolveOrderRegionRate), 改规则只影响新单(方案 §9.2)。
//   ③fallback=全局 platform_fee_rate_fen(现网 1000); 区域未启用路径(region 集合缺失/城市未接入/读失败)永不抛错, 只回全局
//     —— 这是 TP-3「零行为变更」的关键: 集合未建(TP-1 未落地)时所有调用恒等价于现行全局费率。
//   ④fail-closed 仅在城市已接入区域联营后生效: 城市禁用/地址无覆盖/规则缺失 → 抛区域错误码(e.regionError=true),
//     禁止静默回退全局费率掩盖配置缺口(方案 §5.3.4: 开启强制作用域前先建好默认区域配置与默认结算规则)。
//     注: TP-3 清单 §一「三级回退…城市禁用回退」中的"回退"落地为 fail-closed 抛 CITY_DISABLED(对齐本清单 failClosedGuards 行
//     与方案 §7.2 的错误码口径), 仅「未接入城市」回退全局。
// 口径备忘(TP-1 对齐点):
//   - 城市/分区: 城市取 demand.location.city(发布时已归一化去「市」, 现网值形如「成都」); 需求 location 暂无 district 字段,
//     传空走「城市默认区」回退; region.district_codes 约定: 空数组/缺省 = 全市默认覆盖。
//   - 结算规则费率字段读 region_settlement_rule.platform_fee_rate_bp(万分比, 与全局 platform_fee_rate_fen 同刻度)。
//   - 订单快照字段名 config_version 按 TP-3 清单 §三; 方案 §5.2 用名 region_config_version —— TP-1 建集合时二选一对齐
//     (当前恒为 null, 改名零数据影响)。
// ⚠️ 微信云开发按单函数目录打包, 不支持跨目录 require('../_shared/')。
// 本文件为「规范源」, 修改后需运行 sync-region.ps1 同步复制到:
//   cloudfunctions/order-create/region.js
//   cloudfunctions/order-action/region.js
//   cloudfunctions/payment-mock/region.js
// 同步纪律: scripts/check-shared-sync.js SYNC_MAP['region.js'](漏同步即门禁拦截)。

// ── 区域错误(fail-closed; 仅城市已接入区域联营后可达, TP-3 阶段集合未建恒走全局兜底) ──
// REGION_NOT_FOUND: 城市已接入但地址无覆盖分区 / 生效结算规则缺失 / 快照版本规则不可读
// CITY_DISABLED:    城市已接入但全部区域非 active(failClosedGuards 行; 旧文案映射见方案 §7.2)
// REGION_DISABLED:  命中区域非 active(防御性保留)
function throwRegionError(code, msg) {
  const e = new Error(msg || ('区域不可用: ' + code));
  e.code = code;
  e.regionError = true;   // 调用方据此区分「区域 fail-closed」与基础设施错误(前者转业务响应, 后者原样上抛)
  return e;
}

// 内部守卫(TP-3 清单 §一 第 4 导出, 标注"内部"; 亦供 TP-3b 路由引擎 regionOrgRouting 复用):
// 城市接入区域联营后的硬失败一律抛区域错误码, 禁止静默回退全局费率。
// @param {Array|null} cityDocs  该城市 region 文档集合(非空才判; 空数组=未接入, 由调用方先走全局)
// @param {Object|null} region   三级回退命中的区域(activeDocs 内解析; 未命中为 null)
// @param {boolean}     hasRule  该区域是否解析到生效结算规则
function failClosedGuards({ cityDocs, region, hasRule }) {
  const docs = Array.isArray(cityDocs) ? cityDocs : [];
  const active = docs.filter((d) => d && d.status === 'active');
  if (docs.length > 0 && active.length === 0) {
    throw throwRegionError('CITY_DISABLED', '该城市区域服务已停用');
  }
  if (docs.length > 0 && !region) {
    throw throwRegionError('REGION_NOT_FOUND', '该地址暂无覆盖区域');
  }
  if (region && region.status !== 'active') {
    throw throwRegionError('REGION_DISABLED', '该区域服务已停用');
  }
  if (region && !hasRule) {
    throw throwRegionError('REGION_NOT_FOUND', '该区域暂无生效结算规则');
  }
}

// 区域级执行开关(2027-01-02 P0-L5): 'shadow'=影子读(仅写快照字段+沿用全局费率, 不 fail-closed 阻断旧流程);
//   'enforce'=强制(当前 P0 默认口径: fail-closed 守卫+按区域规则费率)。缺省一律 enforce, 保证已上线区域零行为变化;
//   新区域灰度可按区域文档字段 enforcement:'shadow' 先影子验证, 再切 'enforce'。
function normalizeEnforcement(v) {
  return String(v || '').trim() === 'shadow' ? 'shadow' : 'enforce';
}
function effectiveEnforcementMode({ cityDocs, region }) {
  if (region) return normalizeEnforcement(region.enforcement);
  const docs = Array.isArray(cityDocs) ? cityDocs : [];
  if (docs.length > 0 && docs.every((d) => d && d.enforcement === 'shadow')) return 'shadow';
  return 'enforce';
}

// 版本降序(区域内多版本规则/配置取最新; 不依赖 orderBy 以规避驱动差异)
function byVersionDesc(a, b) {
  return (Number(b && b.version) || 0) - (Number(a && a.version) || 0);
}

/**
 * 创建时区域费率解析(order-create/action_take 专用)。
 * 城市未接入区域联营(region 集合缺失/城市无文档/读失败) → 全局费率, 永不抛错(TP-3 零行为变更)。
 * 城市已接入 → 精确区县 → 城市默认区(district_codes 空) → 守卫(fail-closed) → 生效结算规则费率。
 * @param {Object}   p
 * @param {Object}   p.db             云数据库实例(ctx 注入)
 * @param {string}   p.cityCode       服务城市(demand.location.city, 已归一化; 空=全局)
 * @param {string}   [p.districtCode] 区县/街道码(需求暂无该字段, 传空走城市默认区)
 * @param {string}   [p.scene]        场景 code(预留: region_settlement_rule 现无场景维度, TP-3 不参与解析)
 * @param {number}   p.globalRateFen  全局费率(platform_fee_rate_fen; fallback 原样透传, null/undefined 由 splitOrderAmount 兜默认)
 * @returns {Promise<{regionId, orgId, ruleVersion, configVersion, rateFen, source:'region'|'global', cityCode}>}
 * @throws {Error&{code,regionError}} CITY_DISABLED / REGION_NOT_FOUND / REGION_DISABLED(仅城市已接入后)
 */
async function resolveActiveRegionRate({ db, cityCode, districtCode, scene, globalRateFen }) {
  const globalResult = () => ({ regionId: null, orgId: null, ruleVersion: null, configVersion: null, rateFen: globalRateFen, source: 'global', cityCode: null });
  const city = String(cityCode || '').trim();
  if (!city || !db) return globalResult();   // 兼容存量: 需求无城市/未传 db → 全局

  // ① 城市→region(单一真源, 方案 §7.2)。集合不存在(TP-1 未落地)/读失败 → 全局兜底, 永不抛错
  let cityDocs;
  try {
    const r = await db.collection('region').where({ city_code: city }).limit(20).get();
    cityDocs = (r && r.data) || [];
  } catch (e) {
    return globalResult();
  }
  if (!cityDocs.length) return globalResult();   // 城市未接入区域联营 → 全局(兼容存量)
  const activeDocs = cityDocs.filter((d) => d && d.status === 'active');

  // ② 三级回退前两级: 精确区县/街道 → 城市默认区(district_codes 空 = 全市覆盖, TP-1 对齐点)
  let region = null;
  if (activeDocs.length > 0) {
    const ds = String(districtCode || '').trim();
    region = (ds && activeDocs.find((d) => Array.isArray(d.district_codes) && d.district_codes.indexOf(ds) >= 0))
      || activeDocs.find((d) => !Array.isArray(d.district_codes) || d.district_codes.length === 0)
      || null;
  }

  // ③ 生效结算规则(方案 §9.2): active 且生效窗覆盖当前时刻的最新版本; 读失败按规则缺失走 fail-closed
  let rule = null;
  if (region) {
    try {
      const rr = await db.collection('region_settlement_rule')
        .where({ region_id: region.region_id, status: 'active' }).limit(10).get();
      const now = Date.now();
      const rows = ((rr && rr.data) || []).slice().sort(byVersionDesc);
      rule = rows.find((x) => x && (!x.effective_from || Number(x.effective_from) <= now)
        && (!x.effective_to || Number(x.effective_to) > now)) || null;
    } catch (e) {
      rule = null;
    }
  }

  // ④ 区域配置版本(快照元数据, 尽力而为; 不影响费率): region_config active 最新版本
  let configVersion = null;
  if (region) {
    try {
      const cr = await db.collection('region_config')
        .where({ region_id: region.region_id, status: 'active' }).limit(5).get();
      const rows = ((cr && cr.data) || []).slice().sort(byVersionDesc);
      if (rows[0]) configVersion = rows[0].version || null;
    } catch (e) { configVersion = null; }
  }

  // ④.5 区域级执行开关: shadow=影子读(仅写快照字段, 不抛错, 费率沿用全局=旧行为不变);
  //     enforce=强制(fail-closed 守卫 + 按区域生效规则费率, 即 P0 既有默认口径)
  const mode = effectiveEnforcementMode({ cityDocs, region });
  if (mode === 'shadow') {
    if (!region) return globalResult();
    return {
      regionId: region.region_id || null,
      orgId: rule ? (rule.org_id || null) : null,
      ruleVersion: rule ? (rule.version || null) : null,
      configVersion,
      rateFen: globalRateFen,
      source: 'region',
      shadow: true,
      enforcementMode: 'shadow',
      cityCode: city
    };
  }

  // ⑤ fail-closed 守卫: 城市禁用/地址无覆盖/规则缺失 → 抛区域错误码(调用方转业务响应)
  failClosedGuards({ cityDocs, region, hasRule: !!rule });

  const rateFen = Number(rule.platform_fee_rate_bp);
  if (!Number.isFinite(rateFen) || rateFen < 0) {
    throw throwRegionError('REGION_NOT_FOUND', '该区域结算规则费率异常');
  }
  return {
    regionId: region.region_id || null,
    orgId: rule.org_id || null,
    ruleVersion: rule.version || null,
    configVersion,
    rateFen,
    source: 'region',
    shadow: false,
    enforcementMode: 'enforce',
    cityCode: city
  };
}

/**
 * 订单后续环节费率解析(payment-mock/order-action 注入点共用): 按订单固化规则版本读取。
 * 存量单/全局单(无 region_id 或 settlement_rule_version) → 全局费率, 永不抛错(兼容存量)。
 * 区域单 → 读该版本规则(版本不可变, 不筛 status——archived 历史版本仍是该单结算真值, 方案 §9.2);
 *          读失败/规则缺失/费率异常 → fail-closed 抛区域错误码(禁止静默按全局费率)。
 * @param {Object} p
 * @param {Object} p.db            云数据库实例(ctx 注入)
 * @param {Object} p.order         订单文档(getOrder 结果)
 * @param {number} p.globalRateFen 全局费率(原调用点入参原样透传, 语义逐字保留)
 * @returns {Promise<{rateFen, source:'region'|'global'}>}
 * @throws {Error&{code,regionError}} REGION_NOT_FOUND(仅区域单)
 */
async function resolveOrderRegionRate({ db, order, globalRateFen }) {
  // 影子单(创建时 region_enforcement='shadow'): 后续支付/确认/变更一律沿用全局费率, 不按区域规则重算
  if (order && order.region_enforcement === 'shadow') return { rateFen: globalRateFen, source: 'global' };
  const ver = order && order.settlement_rule_version;
  const regionId = order && order.region_id;
  if (!ver || !regionId || !db) return { rateFen: globalRateFen, source: 'global' };   // 存量/全局单
  let rows;
  try {
    const r = await db.collection('region_settlement_rule')
      .where({ region_id: regionId, version: ver }).limit(5).get();
    rows = (r && r.data) || [];
  } catch (e) {
    throw throwRegionError('REGION_NOT_FOUND', '订单区域结算规则不可读');   // 区域单 fail-closed
  }
  const rule = rows.find((x) => x && (!order.org_id || !x.org_id || x.org_id === order.org_id)) || null;
  if (!rule) throw throwRegionError('REGION_NOT_FOUND', '订单区域结算规则缺失');
  const rateFen = Number(rule.platform_fee_rate_bp);
  if (!Number.isFinite(rateFen) || rateFen < 0) {
    throw throwRegionError('REGION_NOT_FOUND', '订单区域结算规则费率异常');
  }
  return { rateFen, source: 'region' };
}

/**
 * 订单区域快照字段组(仅创建时一次写入 orderData; TP-3 清单 §三)。
 * 全局兜底单全 null(fallback=source:'global'; 新字段全可空, 旧读路径不可见)。
 * @param {{source:string, regionId?:string, orgId?:string, ruleVersion?:number|string, configVersion?:number|string, cityCode?:string}} r resolveActiveRegionRate 结果
 * @returns {{region_id, city_code, org_id, config_version, settlement_rule_version}}
 */
function regionSnapshotFields(r) {
  if (!r || r.source !== 'region') {
    return { region_id: null, city_code: null, org_id: null, config_version: null, settlement_rule_version: null };
  }
  const out = {
    region_id: r.regionId || null,
    city_code: r.cityCode || null,
    org_id: r.orgId || null,
    config_version: r.configVersion || null,
    settlement_rule_version: r.ruleVersion || null
  };
  // 仅影子单写入执行模式标记, 后续环节据此沿用全局费率; enforce 单保持原 5 字段不变(存量零差异)
  if (r.shadow === true) out.region_enforcement = 'shadow';
  return out;
}

module.exports = {
  resolveActiveRegionRate, resolveOrderRegionRate, regionSnapshotFields, failClosedGuards,
  normalizeEnforcement, effectiveEnforcementMode
};
