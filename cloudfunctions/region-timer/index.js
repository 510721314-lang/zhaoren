// 区域联营 TP-8 · region-timer 独立轻量定时器(周期对账 / 到期提醒 / 清理批次 / 配额告警)
// 依据: docs/specs/region-joint-operation-p0-detailed-design-v1.0.md §12.1(拟增 region-timer, 独立轻量定时器);
//       docs/specs/region-joint-operation-final-execution-plan-v1.0.md TP-8 行;
//       docs/specs/region-joint-operation-enhancement-spec.md §9.3/§10/§11.2/§14.
// 入口鉴权: SCF 定时触发器(event.Type='Timer' && TriggerName='regionTimer', 无用户 OPENID) 或 admin_config.global.admin_openids 管理员(云端测试可传 mock_openid);
// 配置/状态均存 admin_config 文档(region_timer / region_timer_state), 不新增集合;
// 纯规则在规范源 _shared/region_timer_rules.js(本地副本 region_timer_rules.js); 台账汇总/对账口径复用 _shared/settlement_rules.js 副本.
// 幂等: 对账报告/告警事件/调整单全部确定性 _id; 重试: 任务异常入 retry_queue 指数退避, 达上限转 P1 dead 告警.
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;
const col = (n) => db.collection(n);
const R = require('./region_timer_rules');
const SR = require('./settlement_rules');

const log = { d: (...a) => console.log(...a), w: (...a) => console.warn(...a) };

function str(v) { return (v === undefined || v === null) ? '' : String(v).trim(); }
function isObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
function isDupKeyErr(e) {
  const s = String((e && e.errCode) || '') + ' ' + String((e && e.message) || '') + ' ' + String((e && e.errMsg) || '');
  return /duplicate|E11000|\b11000\b|DUPLICATE_KEY/i.test(s);
}
async function getDoc(name, id) {
  try {
    const r = await col(name).doc(id).get();
    return (r && r.data) || null;
  } catch (e) {
    return null;
  }
}

// ───────── 告警写入(platform_event 确定性 _id 幂等; P1 由 order-timer error_scan 巡检推送管理员) ─────────
function makeAlerter(c) {
  const { now, cfg, counters } = c;
  return async function alert(kind, level, parts, payload) {
    const id = R.alertEventId(kind, parts);
    if (cfg.dry_run) {
      counters.alerts += 1;
      return { id, dry_run: true };
    }
    const ex = await getDoc('platform_event', id);
    if (ex) {
      counters.alerts_deduped += 1;
      return { id, deduped: true };
    }
    counters.alerts += 1;
    try {
      await col('platform_event').add({ data: {
        _id: id, level, type: 'region_timer_' + kind, openid: 'system',
        payload: Object.assign({ simulate_flag: true }, payload || {}),
        created_at: now, updated_at: now, is_deleted: false
      } });
      return { id, written: true };
    } catch (e) {
      if (isDupKeyErr(e)) {
        counters.alerts -= 1;
        counters.alerts_deduped += 1;
        return { id, deduped: true };
      }
      throw e;
    }
  };
}

// ───────── 任务 1: 周期对账(台账/对账单/退款反向核对 + 差异入队) ─────────
async function taskReconcile(c) {
  const { cfg, regionId, now, dryRun, alert } = c;
  const period = R.computeReconcilePeriod(now, cfg.reconcile.window_days);
  const bindings = (await col('region_org_binding').where({ region_id: regionId, is_deleted: _.neq(true) }).limit(500).get()).data || [];
  const orgIds = [];
  for (const b of bindings) {
    if (!b || !b.org_id) continue;
    if (['active', 'suspended', 'pending_renewal', 'terminated'].indexOf(b.status) < 0) continue;
    if (orgIds.indexOf(b.org_id) < 0) orgIds.push(b.org_id);
  }
  const out = { period_key: period.period_key, orgs_total: orgIds.length, processed: 0, skipped: 0, diffs: 0, queued: 0, alerts: 0 };
  for (const orgId of orgIds.slice(0, cfg.reconcile.max_orgs)) {
    const reportId = R.reconcileEventId(regionId, orgId, period.period_key);
    const existing = await getDoc('platform_event', reportId);
    if (existing) { out.skipped++; continue; }
    if (dryRun) { out.processed++; continue; }
    const orderRows = (await col('order_main').where({
      region_id: regionId, org_id: orgId, status: _.in(['S8', 'S9', 'S10']), is_deleted: _.neq(true)
    }).limit(1000).get()).data || [];
    const orders = R.filterRowsInPeriod(orderRows, R.occTimeOfOrder, period.period_start, period.period_end);
    const ledgerAll = (await col('settlement_ledger').where({ region_id: regionId, org_id: orgId, is_deleted: _.neq(true) }).limit(2000).get()).data || [];
    const ledgerRows = R.filterRowsInPeriod(ledgerAll, R.occTimeOfLedger, period.period_start, period.period_end);
    const summary = SR.summarizeLedger(ledgerRows);
    const stRows = (await col('settlement_statement').where({ region_id: regionId, org_id: orgId, is_deleted: _.neq(true) }).limit(100).get()).data || [];
    const statement = stRows.find((s) => s && Number(s.period_start) === period.period_start && Number(s.period_end) === period.period_end) || null;
    const base = SR.buildReconcile({
      orders,
      ledgerSummary: summary,
      statement: statement ? { platform_fee_fen: statement.platform_fee_fen, partner_share_fen: statement.partner_share_fen } : { platform_fee_fen: 0, partner_share_fen: 0 },
      withdrawFen: 0
    });
    const diffs = (base.diffs || []).slice();
    let lvsOk = true;
    if (statement) {
      const bal = SR.checkStatementBalance(statement, { platform_fee_fen: summary.platform_fee_fen, partner_share_fen: summary.partner_share_fen });
      lvsOk = bal.ok;
      if (!bal.ok) {
        const stTot = (Number(statement.platform_fee_fen) || 0) + (Number(statement.partner_share_fen) || 0);
        const lgTot = summary.platform_fee_fen + summary.partner_share_fen;
        diffs.push({
          diff_key: 'statement_balance:' + statement._id, type: 'STATEMENT_NOT_BALANCED', order_id: '',
          expected_fen: lgTot, actual_fen: stTot, diff_fen: stTot - lgTot,
          reason: '定时对账: 对账单存储值与台账汇总不平衡'
        });
      }
    }
    const refundedFen = orders.reduce((s, o) => s + Math.round(Number(o.fund && o.fund.refunded_fen) || 0), 0);
    const refundOk = refundedFen === 0 || summary.refund_reverse_fen > 0;
    if (!refundOk) {
      diffs.push({
        diff_key: 'refund_reverse_missing:' + orgId, type: 'REFUND_REVERSE_MISSING', order_id: '',
        expected_fen: 0, actual_fen: refundedFen, diff_fen: 0,
        reason: '期间订单存在退款但台账无 refund_reverse 反向分录'
      });
    }
    let queued = 0;
    for (const d of diffs) {
      const adjId = R.adjustmentId(regionId, orgId, period.period_key, d.diff_key || '');
      const exAdj = await getDoc('settlement_adjustment', adjId);
      if (exAdj) continue;
      try {
        await col('settlement_adjustment').add({ data: {
          _id: adjId, adj_id: adjId, statement_id: statement ? statement._id : '', org_id: orgId, region_id: regionId,
          amount_fen: Math.round(Number(d.diff_fen) || 0),
          reason: '[' + (d.type || 'DIFF') + '] ' + (d.reason || '') + (d.order_id ? ' (order ' + d.order_id + ')' : ''),
          evidence_file_ids: [], maker: 'system_reconcile', checker: '', status: 'pending', source: 'reconcile_auto',
          diff_key: d.diff_key || '', order_id: d.order_id || '', period_key: period.period_key,
          created_at: now, updated_at: now, is_deleted: false, simulate_flag: true
        } });
        queued++;
      } catch (e) {
        if (!isDupKeyErr(e)) throw e;
      }
    }
    const payload = {
      region_id: regionId, org_id: orgId, period_start: period.period_start, period_end: period.period_end, period_key: period.period_key,
      order_count: orders.length, gmv_fen: base.gmv_fen, paid_fen: base.paid_fen, refunded_fen: base.refunded_fen,
      refund_reverse_fen: summary.refund_reverse_fen, ledger_summary: summary,
      statement_id: statement ? statement._id : '', ledger_vs_statement_ok: lvsOk, refund_ok: refundOk,
      checks: base.checks, diffs, queued_diffs: queued, simulate_flag: true, watermark: SR.SIMULATE_WATERMARK
    };
    try {
      await col('platform_event').add({ data: {
        _id: reportId, level: diffs.length ? 'P1' : 'P2', type: 'region_timer_reconcile', openid: 'system',
        payload, created_at: now, updated_at: now, is_deleted: false
      } });
    } catch (e) {
      if (isDupKeyErr(e)) { out.skipped++; continue; }
      throw e;
    }
    out.processed++;
    out.diffs += diffs.length;
    out.queued += queued;
    if (diffs.length && cfg.reconcile.alert_on_diff) {
      await alert('reconcile_diff', 'P1', [regionId, orgId, period.period_key, reportId], {
        region_id: regionId, org_id: orgId, period_key: period.period_key, diffs: diffs.length,
        report_id: reportId, types: diffs.map((x) => x.type || '') });
      out.alerts++;
    }
  }
  return out;
}

// ───────── 任务 2: 到期提醒(资质到期/过期、工单 SLA 超时、终止冻结期届满) ─────────
async function taskExpireRemind(c) {
  const { cfg, regionId, now, dryRun, alert } = c;
  const out = { quals_expired: 0, quals_expiring: 0, orgs_pending: 0, sla_overdue_tickets: 0, termination_due: 0, alerts: 0 };
  const dayKey = R.beijingDateString(now);
  const bindings = (await col('region_org_binding').where({ region_id: regionId, is_deleted: _.neq(true) }).limit(500).get()).data || [];
  const orgIds = [];
  for (const b of bindings) if (b && b.org_id && orgIds.indexOf(b.org_id) < 0) orgIds.push(b.org_id);

  // a) 资质/保险到期提醒 + 过期自动置 expired 并级联合作方 pending_renewal / 绑定 suspended(对齐 TP-6 expire_scan)
  const qualAll = (await col('partner_qualification').where({ status: 'approved', is_deleted: _.neq(true) }).limit(500).get()).data || [];
  const remindDays = cfg.remind.qualification_days;
  for (const q of qualAll) {
    if (!q || q.org_id == null || orgIds.indexOf(q.org_id) < 0) continue;
    if (q.region_id != null && q.region_id !== '' && q.region_id !== regionId) continue;
    const st = R.qualificationExpiryState(q, now, remindDays);
    if (st.state === 'ok') continue;
    if (st.state === 'expired') {
      if (!dryRun) {
        const up = await col('partner_qualification').where({ _id: q._id, status: 'approved' }).update({
          data: { status: 'expired', expired_at: now, updated_at: now }
        });
        if (!up || !up.stats || up.stats.updated !== 1) continue;
      }
      out.quals_expired++;
      const orgRows = (await col('partner_org').where({ org_id: q.org_id, is_deleted: _.neq(true) }).limit(5).get()).data || [];
      const org = orgRows[0] || null;
      if (org && org.status === 'active') {
        if (!dryRun) {
          const upo = await col('partner_org').where({ _id: org._id, status: 'active' }).update({
            data: {
              status: 'pending_renewal', qualification_status: 'expired',
              pending_renewal_reason: 'qualification_expired', status_changed_by: 'region_timer', updated_at: now
            }
          });
          if (upo && upo.stats && upo.stats.updated === 1) {
            await col('region_org_binding').where({ org_id: q.org_id, status: 'active', is_deleted: _.neq(true) }).update({
              data: { status: 'suspended', suspended_by_org: true, suspend_reason: 'qualification_expired', updated_at: now }
            });
            out.orgs_pending++;
          }
        } else {
          out.orgs_pending++;
        }
      }
      await alert('qualification_expired', 'P1', [regionId, q._id, String(st.valid_to)], {
        region_id: regionId, org_id: q.org_id, qual_id: q.qual_id || q._id, qual_type: q.type || '',
        valid_to: st.valid_to, days_left: st.days_left
      });
      out.alerts++;
    } else {
      out.quals_expiring++;
      await alert('qualification_expiring', 'P2', [regionId, q._id, String(st.valid_to)], {
        region_id: regionId, org_id: q.org_id, qual_id: q.qual_id || q._id, qual_type: q.type || '',
        valid_to: st.valid_to, days_left: st.days_left, remind_days: remindDays
      });
      out.alerts++;
    }
  }

  // b) 工单 SLA 超时提醒(按日幂等: 同一工单同一阶段每天提醒一次)
  if (cfg.remind.ticket_sla_overdue !== false) {
    const tickets = (await col('complaint').where({ region_id: regionId, is_deleted: _.neq(true) }).limit(500).get()).data || [];
    for (const t of tickets) {
      if (!t) continue;
      const ov = R.ticketSlaOverdue(t, now);
      if (!ov.overdue) continue;
      out.sla_overdue_tickets++;
      await alert('ticket_sla_overdue', 'P2', [regionId, t._id, ov.stages.join('+'), dayKey], {
        region_id: regionId, ticket_id: t._id, ticket_status: t.ticket_status || '',
        stages: ov.stages, overdue_ms: ov.overdue_ms, day: dayKey, sla: t.sla || null
      });
      out.alerts++;
    }
  }

  // c) 终止 SOP 冻结期届满提醒(仅提醒平台继续后续步骤, 不自动改状态)
  if (cfg.remind.termination_reminder !== false) {
    const orgRows = (await col('partner_org').where({ is_deleted: _.neq(true) }).limit(500).get()).data || [];
    for (const org of orgRows) {
      if (!org) continue;
      const key = org.org_id || org._id;
      if (orgIds.indexOf(key) < 0 && orgIds.indexOf(org._id) < 0) continue;
      const td = R.terminationFreezeDue(org, now);
      if (!td.due) continue;
      out.termination_due++;
      await alert('termination_freeze_due', 'P2', [regionId, key, String(td.freeze_until)], {
        region_id: regionId, org_id: org.org_id || '', org_doc_id: org._id,
        freeze_until: td.freeze_until, termination: org.termination || null
      });
      out.alerts++;
    }
  }
  return out;
}

// ───────── 任务 3: 清理批次(过期导出归档 / 终态导出结果清除 / 旧定时器日志清理) ─────────
async function taskCleanup(c) {
  const { cfg, regionId, now, dryRun } = c;
  const out = { expired_tasks: 0, purged_tasks: 0, purged_events: 0 };
  const tasks = (await col('export_task').where({ region_id: regionId, is_deleted: _.neq(true) }).limit(500).get()).data || [];
  for (const t of tasks) {
    if (!t) continue;
    if (R.exportTaskExpired(t, now)) {
      if (!dryRun) {
        const up = await col('export_task').where({ _id: t._id, status: 'success' }).update({
          data: { status: 'expired', expired_at: now, updated_at: now }
        });
        if (!up || !up.stats || up.stats.updated !== 1) continue;
      }
      out.expired_tasks++;
      continue;
    }
    if (R.exportTaskPurgeable(t, now, cfg.cleanup.export_purge_days)) {
      if (!dryRun) {
        const up = await col('export_task').where({ _id: t._id, status: t.status, purged_at: _.exists(false) }).update({
          data: { result_preview: [], file_ref: '', download_token: '', purged_at: now, updated_at: now }
        });
        if (!up || !up.stats || up.stats.updated !== 1) continue;
      }
      out.purged_tasks++;
    }
  }
  const cutoff = now - cfg.cleanup.run_log_days * R.DAY_MS;
  const evRows = (await col('platform_event').where({ type: _.in(R.EVENT_TYPES), created_at: _.lt(cutoff) }).limit(cfg.cleanup.batch).get()).data || [];
  for (const ev of evRows) {
    if (!ev || !R.eventPurgeable(ev, now, cfg.cleanup.run_log_days)) continue;
    if (!dryRun) await col('platform_event').doc(ev._id).remove();
    out.purged_events++;
  }
  return out;
}

// ───────── 任务 4: 配额告警(供给配额饱和度 / 导出积压 / 导出日用量) ─────────
async function taskQuotaAlert(c) {
  const { cfg, regionId, now, alert } = c;
  const out = { binding_alerts: 0, export_stuck: 0, volume_alerts: 0, alerts: 0 };
  const dayKey = R.beijingDateString(now);
  const bindings = (await col('region_org_binding').where({ region_id: regionId, status: 'active', is_deleted: _.neq(true) }).limit(500).get()).data || [];
  for (const b of bindings) {
    if (!b || !R.quotaBreached(b, cfg.quota.saturation_pct)) continue;
    out.binding_alerts++;
    await alert('quota_alert', 'P1', [regionId, b.org_id || b._id, dayKey], {
      region_id: regionId, org_id: b.org_id || '', binding_id: b.binding_id || b._id,
      saturation_bp: R.bindingSaturationBp(b), quota_used: Number(b.quota_used) || 0,
      capacity_quota: Number(b.capacity_quota) || 0, threshold_pct: cfg.quota.saturation_pct, day: dayKey
    });
    out.alerts++;
  }
  const tasks = (await col('export_task').where({ region_id: regionId, is_deleted: _.neq(true) }).limit(1000).get()).data || [];
  const todayStart = R.beijingDayStart(now);
  let todayCount = 0;
  for (const t of tasks) {
    if (!t) continue;
    if (R.exportTaskStuck(t, now, cfg.quota.export_pending_max_age_min)) {
      out.export_stuck++;
      const ageBase = Number(t.updated_at || t.created_at) || 0;
      await alert('export_stuck', 'P1', [regionId, t._id], {
        region_id: regionId, task_id: t._id, requester: t.requester || '', status: t.status,
        approve_status: t.approve_status || '', created_at: t.created_at || null,
        age_min: ageBase > 0 ? Math.floor((now - ageBase) / R.MIN_MS) : 0
      });
      out.alerts++;
    }
    if (R.inPeriod(t.created_at, todayStart, todayStart + R.DAY_MS)) todayCount++;
  }
  if (todayCount >= cfg.quota.export_daily_max) {
    out.volume_alerts++;
    await alert('export_volume', 'P1', [regionId, dayKey], {
      region_id: regionId, day: dayKey, count: todayCount, threshold: cfg.quota.export_daily_max
    });
    out.alerts++;
  }
  return out;
}

const TASK_FNS = {
  reconcile: taskReconcile,
  expire_remind: taskExpireRemind,
  cleanup: taskCleanup,
  quota_alert: taskQuotaAlert
};

async function saveState(prevState, data) {
  const d = Object.assign({}, data);
  delete d._id;
  if (prevState && prevState._id) {
    await col('admin_config').doc('region_timer_state').update({ data: d });
  } else {
    await col('admin_config').add({ data: Object.assign({ _id: 'region_timer_state' }, d) });
  }
}

// ───────── 定时执行主流程(灰度区域 + 双层任务开关 + 重试队列 + 幂等告警) ─────────
async function runTimer(event, context, openidIn) {
  const now = Date.now();
  const cfgDoc = await getDoc('admin_config', 'region_timer');
  const cfg = R.normalizeConfig(cfgDoc && cfgDoc.config ? cfgDoc.config : null);
  const stateDoc = await getDoc('admin_config', 'region_timer_state');
  const prevState = stateDoc || {};
  let queue = Array.isArray(prevState.retry_queue) ? prevState.retry_queue.slice() : [];
  const counters = { alerts: 0, alerts_deduped: 0, errors: 0 };
  const base = { cfg, now, dryRun: cfg.dry_run, openid: openidIn || 'system', counters };
  base.alert = makeAlerter(base);
  const summary = {
    ran_at: now, enabled: cfg.enabled, dry_run: cfg.dry_run,
    regions_processed: 0, skipped_regions: [], tasks: {},
    retries: { processed: 0, recovered: 0, requeued: 0, dead: 0, dropped: 0 },
    alerts: 0, alerts_deduped: 0, errors: 0
  };

  if (!cfg.enabled) {
    const st = Object.assign({}, prevState, {
      heartbeat_at: now, last_run_at: now, last_status: 'disabled', updated_at: now
    });
    delete st._id;
    await saveState(prevState, st);
    return { ok: true, data: Object.assign(summary, { skipped: 'disabled' }) };
  }

  // 0) 重试队列优先(到期条目): 成功恢复 / 失败退避 / 达上限转 P1 dead 告警出队
  const due = R.dueRetries(queue, now).slice(0, 20);
  const dueSet = new Set(due);
  queue = queue.filter((e) => !dueSet.has(e));
  for (const e of due) {
    if (!e) continue;
    summary.retries.processed++;
    const fn = TASK_FNS[e.task];
    try {
      if (!fn) throw new Error('unknown task: ' + String(e.task));
      const re = cfg.regions[e.region_id];
      if (!re || re.enabled !== true) { summary.retries.dropped++; continue; }
      const r = await fn(Object.assign({}, base, { regionId: e.region_id, retry_of: e.id || '' }));
      summary.retries.recovered++;
      summary.tasks[e.task] = summary.tasks[e.task] || [];
      summary.tasks[e.task].push(Object.assign({ region_id: e.region_id, retried: true }, r));
    } catch (err) {
      counters.errors++; summary.errors++;
      log.w('[region-timer] retry task failed', e.task, e.region_id, err && err.message);
      const rr = R.makeRetryEntry(e, err, now, cfg.retry);
      if (rr.dead) {
        summary.retries.dead++;
        await base.alert('task_dead', 'P1', [e.task, e.region_id, rr.dead_entry.id], {
          task: e.task, region_id: e.region_id, attempts: rr.dead_entry.attempts,
          last_error: rr.dead_entry.last_error, entry_id: rr.dead_entry.id
        });
      } else {
        queue.push(rr.entry);
        summary.retries.requeued++;
      }
    }
  }

  // 1) 灰度区域任务(区域文档存续/未停用才执行)
  const gray = R.grayRegionsOf(cfg);
  for (const rid of gray) {
    const rgRows = (await col('region').where({ region_id: rid, is_deleted: _.neq(true) }).limit(1).get()).data || [];
    const rg = rgRows[0] || null;
    if (!rg) { summary.skipped_regions.push({ region_id: rid, reason: 'region_not_found' }); continue; }
    if (rg.status === 'disabled') { summary.skipped_regions.push({ region_id: rid, reason: 'region_disabled' }); continue; }
    summary.regions_processed++;
    const tasks = R.activeTasksOf(cfg, rid);
    for (const taskName of tasks) {
      const fn = TASK_FNS[taskName];
      if (!fn) continue;
      try {
        const r = await fn(Object.assign({}, base, { regionId: rid }));
        summary.tasks[taskName] = summary.tasks[taskName] || [];
        summary.tasks[taskName].push(Object.assign({ region_id: rid }, r));
      } catch (err) {
        counters.errors++; summary.errors++;
        log.w('[region-timer] task failed', taskName, rid, err && err.message);
        const rr = R.makeRetryEntry({ task: taskName, region_id: rid, attempts: 0, created_at: now }, err, now, cfg.retry);
        if (rr.dead) {
          summary.retries.dead++;
          await base.alert('task_dead', 'P1', [taskName, rid, rr.dead_entry.id], {
            task: taskName, region_id: rid, attempts: rr.dead_entry.attempts,
            last_error: rr.dead_entry.last_error, entry_id: rr.dead_entry.id
          });
        } else {
          queue.push(rr.entry);
          summary.retries.requeued++;
          await base.alert('task_failed', 'P1', [taskName, rid, String(now)], {
            task: taskName, region_id: rid, attempts: rr.entry.attempts,
            next_at: rr.entry.next_at, last_error: rr.entry.last_error
          });
        }
        if (queue.length > 100) queue = queue.slice(queue.length - 100);
      }
    }
  }

  summary.alerts = counters.alerts;
  summary.alerts_deduped = counters.alerts_deduped;
  const nextState = Object.assign({}, prevState, {
    heartbeat_at: now, last_run_at: now, last_status: 'ok',
    last_summary: {
      regions_processed: summary.regions_processed, alerts: summary.alerts,
      errors: summary.errors, retries: summary.retries
    },
    retry_queue: queue, updated_at: now
  });
  delete nextState._id;
  await saveState(prevState, nextState);
  return { ok: true, data: summary };
}

// ───────── 配置查询 / 配置变更(平台管理员; 版本化 + 审计) ─────────
async function getConfigView() {
  const doc = await getDoc('admin_config', 'region_timer');
  const st = await getDoc('admin_config', 'region_timer_state');
  const cfg = R.normalizeConfig(doc && doc.config ? doc.config : null);
  return {
    config: cfg,
    version: doc ? (Number(doc.version) || 0) : 0,
    is_default: !doc,
    gray_regions: R.grayRegionsOf(cfg),
    defaults: R.defaultConfig(),
    state: st ? {
      heartbeat_at: st.heartbeat_at || null,
      last_run_at: st.last_run_at || null,
      last_status: st.last_status || '',
      last_summary: st.last_summary || null,
      retry_queue_len: Array.isArray(st.retry_queue) ? st.retry_queue.length : 0
    } : null
  };
}

async function handleConfigSet(event, openidIn) {
  const now = Date.now();
  const reason = str(event.reason);
  if (reason.length < 2 || reason.length > 200) {
    return { ok: false, code: 'RT_CONFIG_REASON_REQUIRED', msg: '配置变更须填写原因(2~200 字)' };
  }
  const patch = isObj(event.patch) ? event.patch : (isObj(event.config) ? event.config : null);
  if (!patch) return { ok: false, code: 'RT_CONFIG_BAD_FIELD', msg: 'patch 必填(配置补丁对象)' };
  const doc = await getDoc('admin_config', 'region_timer');
  const curRaw = doc && doc.config ? doc.config : R.defaultConfig();
  const v = R.mergeConfigPatch(curRaw, patch);
  if (!v.ok) return { ok: false, code: v.code, msg: v.msg };
  const prevVer = doc ? (Number(doc.version) || 0) : 0;
  const version = prevVer + 1;
  const hist = ((doc && Array.isArray(doc.history)) ? doc.history : []).concat([
    { version, reason, changed_by: openidIn || 'admin', changed_at: now, config: v.fields }
  ]);
  const trimmed = hist.length > 20 ? hist.slice(hist.length - 20) : hist;
  const meta = { version, history: trimmed, changed_by: openidIn || 'admin', reason, updated_at: now };
  if (doc) {
    const cas = { _id: 'region_timer', version: doc.version === undefined ? _.exists(false) : doc.version };
    // P0-L9 预演发现: CloudBase update 对普通对象会深层合并, 用 null 移除区域/任务时旧键会残留;
    // 故 config 须用 _.set 整对象替换, 确保 regions/tasks 删除真实生效。
    const up = await col('admin_config').where(cas).update({ data: Object.assign({}, meta, { config: _.set(v.fields) }) });
    if (!up || !up.stats || up.stats.updated !== 1) {
      return { ok: false, code: 'RT_CONFIG_VERSION_CONFLICT', msg: '配置版本冲突(并发更新), 请刷新重试' };
    }
  } else {
    try {
      await col('admin_config').add({ data: Object.assign({ _id: 'region_timer', created_at: now, is_deleted: false }, meta, { config: v.fields }) });
    } catch (e) {
      if (isDupKeyErr(e)) return { ok: false, code: 'RT_CONFIG_VERSION_CONFLICT', msg: '配置版本并发冲突, 请刷新重试' };
      return { ok: false, code: 'RT_CONFIG_WRITE_FAILED', msg: '配置写入失败: ' + ((e && e.message) || e) };
    }
  }
  try {
    await col('platform_event').add({ data: {
      level: 'P2', type: 'region_timer_config_set', openid: openidIn || 'system',
      payload: {
        change_before: doc ? { version: prevVer } : null,
        change_after: { version },
        reason, by: openidIn || 'admin'
      },
      created_at: now, updated_at: now, is_deleted: false
    } });
  } catch (e) { log.w('[region-timer] config audit write fail:', (e && e.message) || e); }
  return { ok: true, data: { version, config: v.fields, changed: true, gray_regions: R.grayRegionsOf(v.fields) } };
}

exports.main = async (event, context) => {
  event = event || {};
  context = context || {};
  const wxCtx = cloud.getWXContext();
  const wxOpenid = (wxCtx && wxCtx.OPENID) || '';
  const openidIn = wxOpenid || str(event.mock_openid);
  const globalDoc = await getDoc('admin_config', 'global');
  const adminOpenids = (globalDoc && Array.isArray(globalDoc.admin_openids)) ? globalDoc.admin_openids : [];
  const isTimer = (!!context.TRIGGER_NAME)
    || (!openidIn && event.Type === 'Timer' && String(event.TriggerName || '') === 'regionTimer');
  const isAdmin = !!openidIn && adminOpenids.indexOf(openidIn) >= 0;
  if (!isTimer && !isAdmin) {
    return { ok: false, code: 'rt_forbidden', msg: '无权限, 仅定时器或管理员可调用' };
  }
  const action = str(event.action) || 'run';
  try {
    if (action === 'status' || action === 'config_get') {
      const view = await getConfigView();
      return { ok: true, data: view };
    }
    if (action === 'config_set') {
      if (!isAdmin) return { ok: false, code: 'rt_forbidden', msg: '配置变更仅管理员可调用' };
      return await handleConfigSet(event, openidIn);
    }
    if (action !== 'run') {
      return { ok: false, code: 'rt_unknown_action', msg: '未知动作, 支持 run/status/config_get/config_set' };
    }
    return await runTimer(event, context, openidIn);
  } catch (e) {
    log.w('[region-timer] fatal:', (e && e.message) || e);
    return { ok: false, code: 'rt_internal_error', msg: '区域定时器执行异常: ' + ((e && e.message) || e) };
  }
};
