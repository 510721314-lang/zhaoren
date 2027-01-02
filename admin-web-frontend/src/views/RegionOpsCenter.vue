<!-- views/RegionOpsCenter.vue · 区域联营运营中心（看板/数据策略/异步导出审批/工单与SLA） -->
<template>
  <div>
    <h3 style="margin:0 0 12px">区域运营中心</h3>
    <el-alert type="info" :closable="false" style="margin-bottom:12px">
      看板按作用域隔离（区域角色仅本区/本合作方）；导出默认关闭（数据策略显式开启+DPA 签署+审批链通过方可下载，水印/模拟标识不可关）；工单按 R_CS→R_ADMIN→P_OPS 升级，SLA 平台可配。
    </el-alert>
    <el-tabs v-model="tab">
      <!-- 看板 -->
      <el-tab-pane label="区域看板" name="dashboard">
        <el-card v-if="timerStatus" shadow="never" style="margin-bottom:12px">
          <template #header>
            <b>区域定时器健康（只读）</b>
            <span style="float:right">
              <el-tag v-if="timerStatus.config.scope_limited" type="info" size="small" style="margin-right:6px">仅本作用域区域</el-tag>
              <el-tag :type="!timerHealthy ? 'danger' : (timerWarn ? 'warning' : 'success')" size="small" style="margin-right:6px">{{ !timerHealthy ? '异常/需复核' : (timerWarn ? '健康（有提示）' : '健康') }}</el-tag>
              <el-button size="small" text type="primary" @click="loadTimerStatus">刷新</el-button>
            </span>
          </template>
          <el-descriptions :column="3" border size="small">
            <el-descriptions-item label="配置版本">v{{ timerStatus.config.version }}（{{ timerStatus.config.dry_run ? '干跑' : '正式模拟' }}，{{ timerStatus.config.enabled ? '已启用' : '已停用' }}）</el-descriptions-item>
            <el-descriptions-item label="启用区域">{{ (timerStatus.config.gray_regions || []).join(' / ') || '-' }}</el-descriptions-item>
            <el-descriptions-item label="最近心跳">{{ fmt(timerStatus.state && timerStatus.state.heartbeat_at) }}（{{ timerAgeText }}）</el-descriptions-item>
            <el-descriptions-item label="上轮状态">{{ (timerStatus.state && timerStatus.state.last_status) || '-' }}</el-descriptions-item>
            <el-descriptions-item label="处理区域/告警/错误">
              {{ timerStatus.state && timerStatus.state.last_summary
                ? `${timerStatus.state.last_summary.regions_processed ?? 0} / ${timerStatus.state.last_summary.alerts ?? 0} / ${timerStatus.state.last_summary.errors ?? 0}` : '-' }}
            </el-descriptions-item>
            <el-descriptions-item label="待重试队列">{{ timerStatus.state ? timerStatus.state.retry_queue_len : '-' }}</el-descriptions-item>
          </el-descriptions>
          <div v-if="timerWarn" style="font-size:12px;color:#e6a23c;margin-top:6px">待复核提示：{{ (timerStatus.health.warnings || []).join('；') }}</div>
          <div v-if="!timerHealthy && timerFailedText" style="font-size:12px;color:#f56c6c;margin-top:6px">异常项：{{ timerFailedText }}</div>
          <div style="font-size:12px;color:#909399;margin-top:6px">只读巡检视图：展示 region_timer 配置版本/启用区域/心跳与上轮摘要（演练口径）；不提供写操作，写配置仍走带审计的受控入口。</div>
        </el-card>
        <el-form inline @submit.prevent>
          <el-form-item label="区域"><el-input v-model="df.region_id" clearable placeholder="REGION_ID" style="width:140px" /></el-form-item>
          <el-form-item label="合作方"><el-input v-model="df.org_id" clearable placeholder="ORG_ID" style="width:140px" /></el-form-item>
          <el-form-item label="起始时间"><el-date-picker v-model="df.start_at" type="datetime" value-format="x" placeholder="缺省近30天" style="width:180px" /></el-form-item>
          <el-form-item label="结束时间"><el-date-picker v-model="df.end_at" type="datetime" value-format="x" placeholder="缺省当前" style="width:180px" /></el-form-item>
          <el-form-item>
            <el-button type="primary" :loading="busy" @click="loadDashboard">查询</el-button>
            <el-button :loading="busy" @click="dashboardExport">异步导出看板</el-button>
          </el-form-item>
        </el-form>
        <el-row :gutter="10" v-if="metrics">
          <el-col v-for="m in metricCards" :key="m.k" :span="6" style="margin-bottom:10px">
            <el-card shadow="never"><div style="font-size:12px;color:#909399">{{ m.k }}</div><div style="font-size:20px;font-weight:600">{{ m.v }}</div></el-card>
          </el-col>
        </el-row>
        <el-card v-if="metrics" shadow="never" style="margin-top:10px">
          <template #header><b>完整指标(JSON)</b></template>
          <pre style="margin:0;font-size:12px;overflow:auto">{{ JSON.stringify(metrics, null, 2) }}</pre>
        </el-card>
      </el-tab-pane>

      <!-- 数据策略 -->
      <el-tab-pane label="数据策略" name="policy">
        <el-form inline @submit.prevent>
          <el-form-item label="合作方"><el-input v-model="pf.org_id" placeholder="ORG_ID(空=全局)" style="width:170px" /></el-form-item>
          <el-form-item label="角色">
            <el-select v-model="pf.role_scope" style="width:140px"><el-option v-for="r in roles" :key="r" :label="r" :value="r" /></el-select>
          </el-form-item>
          <el-form-item><el-button type="primary" :loading="busy" @click="loadPolicy">读取</el-button></el-form-item>
          <el-form-item><el-button type="success" :loading="busy" @click="savePolicy">保存新版本</el-button></el-form-item>
          <el-form-item label="回滚版本"><el-input-number v-model="policyRollbackVer" :min="1" /></el-form-item>
          <el-form-item><el-button type="warning" plain :loading="busy" @click="rollbackPolicy">回滚</el-button></el-form-item>
        </el-form>
        <el-alert v-if="policyMeta" type="info" :closable="false" style="margin-bottom:10px">
          策略来源：{{ policyMeta.source }}；版本：v{{ policyMeta.version }}（默认档：导出关闭、最短保留期、最小字段）
        </el-alert>
        <el-form label-width="150px" style="max-width:720px">
          <el-form-item label="导出开关(export_allowed)"><el-switch v-model="pForm.export_allowed" /></el-form-item>
          <el-form-item label="订单明细级别">
            <el-select v-model="pForm.order_detail_level"><el-option v-for="x in ['full','summary','masked']" :key="x" :label="x" :value="x" /></el-select>
          </el-form-item>
          <el-form-item label="用户信息级别">
            <el-select v-model="pForm.user_info_level"><el-option v-for="x in ['masked_only','no_contact','deny']" :key="x" :label="x" :value="x" /></el-select>
          </el-form-item>
          <el-form-item label="投诉可见性">
            <el-select v-model="pForm.complaint_visibility"><el-option v-for="x in ['own_region_masked','deny','read']" :key="x" :label="x" :value="x" /></el-select>
          </el-form-item>
          <el-form-item label="导出字段(逗号分隔)"><el-input v-model="pForm.export_fields" placeholder="留空=类型白名单缺省" /></el-form-item>
          <el-form-item label="审批链(逗号分隔)"><el-input v-model="pForm.export_approval_chain" placeholder="P_OPS,P_FINANCE" /></el-form-item>
          <el-form-item label="保留天数"><el-input-number v-model="pForm.retention_days" :min="1" :max="90" /></el-form-item>
          <el-form-item label="原因"><el-input v-model="pForm.reason" placeholder="必填 2~200 字" /></el-form-item>
        </el-form>
      </el-tab-pane>

      <!-- 导出任务 -->
      <el-tab-pane label="导出任务与审批" name="export">
        <el-card shadow="never" style="margin-bottom:12px">
          <template #header><b>发起导出任务</b></template>
          <el-form inline @submit.prevent>
            <el-form-item label="类型">
              <el-select v-model="ef.type" style="width:130px"><el-option v-for="t in ['dashboard','ledger','statement','qualification']" :key="t" :label="t" :value="t" /></el-select>
            </el-form-item>
            <el-form-item label="字段(逗号)"><el-input v-model="ef.fields" placeholder="留空=白名单缺省" style="width:210px" /></el-form-item>
            <el-form-item label="过滤(JSON)"><el-input v-model="ef.filters" placeholder='{"region_id":"..."}' style="width:190px" /></el-form-item>
            <el-form-item label="原因"><el-input v-model="ef.reason" placeholder="可空" style="width:160px" /></el-form-item>
            <el-form-item><el-button type="primary" :loading="busy" @click="createTask">提交申请</el-button></el-form-item>
          </el-form>
        </el-card>
        <el-form inline @submit.prevent>
          <el-form-item label="类型">
            <el-select v-model="efFilter.type" clearable style="width:120px"><el-option v-for="t in ['dashboard','ledger','statement','qualification']" :key="t" :label="t" :value="t" /></el-select>
          </el-form-item>
          <el-form-item label="状态">
            <el-select v-model="efFilter.status" clearable style="width:120px"><el-option v-for="s in ['pending','running','success','failed','expired','cancelled']" :key="s" :label="s" :value="s" /></el-select>
          </el-form-item>
          <el-form-item label="审批">
            <el-select v-model="efFilter.approve_status" clearable style="width:120px"><el-option v-for="s in ['pending','approved','rejected']" :key="s" :label="s" :value="s" /></el-select>
          </el-form-item>
          <el-form-item><el-button :loading="busy" @click="loadTasks">刷新</el-button></el-form-item>
        </el-form>
        <el-table :data="tasks" border stripe size="small">
          <el-table-column prop="task_id" label="task_id" width="160" />
          <el-table-column prop="type" label="类型" width="105" />
          <el-table-column prop="status" label="状态" width="90" />
          <el-table-column prop="approve_status" label="审批" width="90" />
          <el-table-column prop="requester" label="申请人" width="100" />
          <el-table-column prop="region_id" label="区域" width="120" />
          <el-table-column label="操作" width="330">
            <template #default="{row}">
              <el-button size="small" text @click="pollTask(row)">轮询/执行</el-button>
              <el-button v-if="row.approve_status==='pending'" size="small" text type="success" @click="approveTask(row, 'approve')">通过</el-button>
              <el-button v-if="row.approve_status==='pending'" size="small" text type="danger" @click="approveTask(row, 'reject')">驳回</el-button>
              <el-button v-if="row.status==='success'" size="small" text type="primary" @click="downloadTask(row)">下载</el-button>
              <el-button v-if="['pending','running'].indexOf(row.status)>=0" size="small" text type="warning" @click="cancelTask(row)">取消</el-button>
            </template>
          </el-table-column>
        </el-table>
        <div style="margin-top:6px;color:#909399;font-size:12px">共 {{ taskTotal }} 条；下载需令牌（轮询成功后由服务端签发，可在此填入）。</div>
        <el-card v-if="downloadResult" shadow="never" style="margin-top:12px">
          <template #header><b>下载结果（演练模拟引用）</b></template>
          <el-descriptions :column="2" border size="small">
            <el-descriptions-item label="文件引用">{{ downloadResult.file_url }}</el-descriptions-item>
            <el-descriptions-item label="水印">{{ downloadResult.watermark }}</el-descriptions-item>
            <el-descriptions-item label="行数">{{ downloadResult.row_count }}</el-descriptions-item>
            <el-descriptions-item label="过期时间">{{ fmt(downloadResult.expires_at) }}</el-descriptions-item>
          </el-descriptions>
          <pre style="margin:10px 0 0;font-size:12px;overflow:auto">{{ JSON.stringify(downloadResult.result_preview || [], null, 2) }}</pre>
        </el-card>
      </el-tab-pane>

      <!-- 工单与 SLA -->
      <el-tab-pane label="工单与 SLA" name="ticket">
        <el-form inline @submit.prevent>
          <el-form-item label="工单号"><el-input v-model="tf.ticket_id" clearable placeholder="ticket_id" style="width:130px" /></el-form-item>
          <el-form-item label="订单号"><el-input v-model="tf.order_id" clearable placeholder="order_id" style="width:130px" /></el-form-item>
          <el-form-item label="工单状态">
            <el-select v-model="tf.ticket_status" clearable style="width:125px"><el-option v-for="s in ['new','assigned','accepted','responded','escalated','resolved','closed']" :key="s" :label="s" :value="s" /></el-select>
          </el-form-item>
          <el-form-item label="升级层级">
            <el-select v-model="tf.routing_level" clearable style="width:115px"><el-option v-for="s in ['R_CS','R_ADMIN','P_OPS']" :key="s" :label="s" :value="s" /></el-select>
          </el-form-item>
          <el-form-item label="仅超时"><el-switch v-model="tf.overdue_only" /></el-form-item>
          <el-form-item><el-button type="primary" :loading="busy" @click="loadTickets">查询</el-button></el-form-item>
        </el-form>
        <el-alert v-if="ticketSummary" type="info" :closable="false" style="margin-bottom:8px">
          总数 {{ ticketSummary.total }}，超时 {{ ticketSummary.overdue }}，层级 {{ JSON.stringify(ticketSummary.by_level || {}) }}，工单状态 {{ JSON.stringify(ticketSummary.by_ticket_status || {}) }}
        </el-alert>
        <el-table :data="tickets" border stripe size="small" style="margin-bottom:12px">
          <el-table-column prop="ticket_id" label="工单" width="110" />
          <el-table-column prop="order_id" label="订单" width="110" />
          <el-table-column prop="region_id" label="区域" width="120" />
          <el-table-column prop="ticket_status" label="工单状态" width="100" />
          <el-table-column prop="routing_level" label="层级" width="90" />
          <el-table-column prop="assigned_org_id" label="负责合作方" width="130" />
          <el-table-column prop="sla_state" label="SLA" width="170" />
          <el-table-column label="超时" width="70"><template #default="{row}"><el-tag v-if="row.overdue" type="danger" size="small">超时</el-tag></template></el-table-column>
        </el-table>
        <el-card shadow="never" style="margin-bottom:12px">
          <template #header><b>工单路由/处理操作</b></template>
          <el-form inline @submit.prevent>
            <el-form-item label="工单号"><el-input v-model="trForm.ticket_id" style="width:120px" /></el-form-item>
            <el-form-item label="操作">
              <el-select v-model="trForm.op" style="width:110px"><el-option v-for="o in ['route','assign','accept','respond','escalate','resolve']" :key="o" :label="o" :value="o" /></el-select>
            </el-form-item>
            <el-form-item label="区域"><el-input v-model="trForm.region_id" placeholder="route 时" style="width:125px" /></el-form-item>
            <el-form-item label="负责合作方"><el-input v-model="trForm.assigned_org_id" placeholder="route 时" style="width:130px" /></el-form-item>
            <el-form-item label="受理账号"><el-input v-model="trForm.assignee_account" placeholder="可空" style="width:120px" /></el-form-item>
            <el-form-item label="层级">
              <el-select v-model="trForm.routing_level" clearable style="width:105px"><el-option v-for="l in ['R_CS','R_ADMIN','P_OPS']" :key="l" :label="l" :value="l" /></el-select>
            </el-form-item>
            <el-form-item label="备注"><el-input v-model="trForm.note" style="width:180px" /></el-form-item>
            <el-form-item><el-button type="primary" :loading="busy" @click="routeTicket">执行</el-button></el-form-item>
          </el-form>
        </el-card>
        <el-card shadow="never">
          <template #header><b>工单 SLA 模板（平台可配，版本递增）</b></template>
          <el-form inline @submit.prevent>
            <el-form-item label="首响(小时)"><el-input-number v-model="slaForm.first_response_h" :min="1" :max="168" /></el-form-item>
            <el-form-item label="受理(小时)"><el-input-number v-model="slaForm.accept_h" :min="1" :max="336" /></el-form-item>
            <el-form-item label="升级(小时)"><el-input-number v-model="slaForm.escalate_h" :min="1" :max="720" /></el-form-item>
            <el-form-item label="结单(小时)"><el-input-number v-model="slaForm.close_h" :min="1" :max="720" /></el-form-item>
            <el-form-item label="处罚分"><el-input-number v-model="slaForm.penalty_score" :min="0" :max="100" /></el-form-item>
            <el-form-item label="超时提醒"><el-switch v-model="slaForm.overdue_remind" /></el-form-item>
            <el-form-item label="原因"><el-input v-model="slaForm.reason" placeholder="必填 2~200 字" style="width:200px" /></el-form-item>
            <el-form-item>
              <el-button :loading="busy" @click="loadSla">读取</el-button>
              <el-button type="primary" :loading="busy" @click="saveSla">保存 SLA 版本</el-button>
            </el-form-item>
          </el-form>
          <div style="font-size:12px;color:#909399">当前版本：v{{ slaVersion }}{{ slaIsDefault ? '（默认模板）' : '' }}</div>
        </el-card>
      </el-tab-pane>
    </el-tabs>
  </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted } from 'vue';
import { useRoute } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import { call } from '../api/admin.js';

const route = useRoute();
const TAB_NAMES = ['dashboard', 'policy', 'export', 'ticket'];
const tab = ref(TAB_NAMES.indexOf(String(route.query.tab || '')) >= 0 ? String(route.query.tab) : 'dashboard');
const busy = ref(false);
const roles = ['P_SUPER', 'P_OPS', 'P_AUDIT', 'P_FINANCE', 'R_ADMIN', 'R_OPS', 'R_REVIEW', 'R_FINANCE', 'R_CS'];
function err(r) { ElMessage.error(r.msg || r.code || '操作失败'); }
function splitList(s) { return String(s || '').split(/[,，]/).map((x) => x.trim()).filter(Boolean); }
function fmt(ts) { return ts ? new Date(Number(ts)).toLocaleString('zh-CN') : '-'; }
async function askReason(title, required) {
  try {
    const { value } = await ElMessageBox.prompt(title + (required ? '，请填写原因(2~200 字)' : '，可填写原因'), title, { confirmButtonText: '确认', cancelButtonText: '取消' });
    return value == null ? '' : value;
  } catch (e) { return null; }
}

const timerStatus = ref(null);
const timerHealthy = computed(() => !!(timerStatus.value && timerStatus.value.health && timerStatus.value.health.ok));
const timerWarn = computed(() => {
  const w = timerStatus.value && timerStatus.value.health && timerStatus.value.health.warnings;
  return Array.isArray(w) && w.length > 0;
});
const TIMER_CHECK_LABELS = {
  heartbeat_fresh: '心跳超时(>30min)',
  no_run_drift: 'last_run_at 与 heartbeat_at 漂移',
  last_status_ok: '上轮状态非 ok',
  no_errors: '上轮 errors>0',
  no_retry_queue: '待重试队列非空',
  retries_no_dead: '存在死信(dead)',
  retries_no_dropped: '存在丢弃(dropped)'
};
const timerFailedText = computed(() => {
  const c = timerStatus.value && timerStatus.value.health && timerStatus.value.health.checks;
  if (!c) return '';
  return Object.keys(TIMER_CHECK_LABELS).filter((k) => c[k] === false).map((k) => TIMER_CHECK_LABELS[k]).join('；');
});
const timerAgeText = computed(() => {
  const ms = timerStatus.value && timerStatus.value.health && timerStatus.value.health.heartbeat_age_ms;
  if (ms == null) return '-';
  return Math.round(ms / 6000) / 10 + ' 分钟前';
});
async function loadTimerStatus() {
  const r = await call('region_timer_status', {}).catch(() => null);
  if (r && r.ok) timerStatus.value = r.data;
}

const df = reactive({ region_id: '', org_id: '', start_at: '', end_at: '' });
const metrics = ref(null);
const metricCards = computed(() => {
  const m = metrics.value || {};
  return [
    { k: '需求总数', v: m.demand_total ?? 0 }, { k: '订单总数', v: m.order_total ?? 0 },
    { k: '完成率(bp)', v: m.order_completed_rate_bp ?? 0 }, { k: 'GMV(分)', v: m.gmv_fen ?? 0 },
    { k: '退款(分)', v: m.refund_fen ?? 0 }, { k: '投诉总数', v: m.complaint_total ?? 0 },
    { k: '活跃绑定', v: (m.supply && m.supply.active_bindings) ?? 0 }, { k: '工单超时', v: (m.ticket && m.ticket.overdue) ?? 0 }
  ];
});
function dashPayload() {
  const p = {};
  if (df.region_id) p.region_id = df.region_id.trim();
  if (df.org_id) p.org_id = df.org_id.trim();
  if (df.start_at !== '' && df.start_at != null) p.start_at = Number(df.start_at);
  if (df.end_at !== '' && df.end_at != null) p.end_at = Number(df.end_at);
  return p;
}
async function loadDashboard() {
  busy.value = true;
  try {
    const r = await call('region_dashboard', dashPayload());
    if (r.ok) metrics.value = r.data.metrics || null; else err(r);
  } finally { busy.value = false; }
}
async function dashboardExport() {
  busy.value = true;
  try {
    const r = await call('dashboard_export_async', Object.assign({}, dashPayload(), { fields: ['metric', 'value', 'unit', 'region_id', 'org_id', 'window_start', 'window_end'], reason: '看板异步导出' }));
    if (r.ok) { ElMessage.success('已创建导出任务：' + r.data.task_id); await loadTasks(); } else err(r);
  } finally { busy.value = false; }
}

const pf = reactive({ org_id: '', role_scope: 'R_ADMIN' });
const policyMeta = ref(null);
const policyRollbackVer = ref(1);
const pForm = reactive({ export_allowed: false, order_detail_level: 'summary', user_info_level: 'masked_only', complaint_visibility: 'own_region_masked', export_fields: '', export_approval_chain: 'P_OPS,P_FINANCE', retention_days: 7, reason: '' });
async function loadPolicy() {
  busy.value = true;
  try {
    const r = await call('data_policy_get', { org_id: pf.org_id.trim() || undefined, role_scope: pf.role_scope });
    if (r.ok) {
      policyMeta.value = { source: r.data.source, version: r.data.version };
      const p = r.data.policy || {};
      Object.assign(pForm, {
        export_allowed: p.export_allowed === true, order_detail_level: p.order_detail_level || 'summary',
        user_info_level: p.user_info_level || 'masked_only', complaint_visibility: p.complaint_visibility || 'own_region_masked',
        export_fields: (p.export_fields || []).join(','), export_approval_chain: (p.export_approval_chain || ['P_OPS', 'P_FINANCE']).join(','),
        retention_days: Number(p.retention_days) || 7, reason: ''
      });
    } else err(r);
  } finally { busy.value = false; }
}
async function savePolicy() {
  busy.value = true;
  try {
    const policy = {
      export_allowed: pForm.export_allowed, order_detail_level: pForm.order_detail_level, user_info_level: pForm.user_info_level,
      complaint_visibility: pForm.complaint_visibility, export_fields: splitList(pForm.export_fields),
      export_approval_chain: splitList(pForm.export_approval_chain), retention_days: Number(pForm.retention_days) || 7
    };
    const r = await call('data_policy_set', { org_id: pf.org_id.trim() || undefined, role_scope: pf.role_scope, policy, reason: pForm.reason.trim() });
    if (r.ok) { ElMessage.success('策略新版本已保存'); await loadPolicy(); } else err(r);
  } finally { busy.value = false; }
}
async function rollbackPolicy() {
  const reason = await askReason('回滚数据策略', true);
  if (reason == null) return;
  busy.value = true;
  try {
    const r = await call('data_policy_rollback', { org_id: pf.org_id.trim() || undefined, role_scope: pf.role_scope, to_version: Number(policyRollbackVer.value), reason });
    if (r.ok) { ElMessage.success('策略已回滚'); await loadPolicy(); } else err(r);
  } finally { busy.value = false; }
}

const ef = reactive({ type: 'ledger', fields: '', filters: '', reason: '' });
const efFilter = reactive({ type: '', status: '', approve_status: '' });
const tasks = ref([]);
const taskTotal = ref(0);
const downloadResult = ref(null);
const tokens = reactive({});
async function loadTasks() {
  busy.value = true;
  try {
    const r = await call('export_task_list', { type: efFilter.type || undefined, status: efFilter.status || undefined, approve_status: efFilter.approve_status || undefined, limit: 100 });
    if (r.ok) { tasks.value = r.data.list || []; taskTotal.value = r.data.total || 0; } else err(r);
  } finally { busy.value = false; }
}
async function createTask() {
  let filters = {};
  if (ef.filters.trim()) {
    try { filters = JSON.parse(ef.filters); } catch (e) { ElMessage.warning('过滤条件须为合法 JSON'); return; }
  }
  busy.value = true;
  try {
    const payload = { type: ef.type, fields: splitList(ef.fields), filters, reason: ef.reason.trim() || '平台导出申请' };
    if (payload.fields.length === 0) delete payload.fields;
    const r = await call('export_task_create', payload);
    if (r.ok) { ElMessage.success('已创建任务：' + r.data.task_id); await loadTasks(); } else err(r);
  } finally { busy.value = false; }
}
async function pollTask(row) {
  busy.value = true;
  try {
    const r = await call('export_task_poll', { task_id: row.task_id });
    if (r.ok) {
      const t = r.data.task || {};
      if (t.download_token) tokens[row.task_id] = t.download_token;
      ElMessage.success('状态：' + t.status + (t.download_token ? '（已签发下载令牌）' : ''));
      await loadTasks();
    } else err(r);
  } finally { busy.value = false; }
}
async function approveTask(row, decision) {
  const reason = decision === 'reject' ? await askReason(decision === 'approve' ? '通过导出审批' : '驳回导出审批', true) : '';
  if (decision === 'reject' && reason == null) return;
  busy.value = true;
  try {
    const r = await call('export_approve', { task_id: row.task_id, decision, reason: reason || undefined });
    if (r.ok) { ElMessage.success('审批已处理：' + (r.data.approve_status || r.data.status)); await loadTasks(); } else err(r);
  } finally { busy.value = false; }
}
async function downloadTask(row) {
  let token = tokens[row.task_id] || '';
  try {
    const { value } = await ElMessageBox.prompt('请输入下载令牌（轮询成功返回）', '导出下载', { inputValue: token, confirmButtonText: '下载', cancelButtonText: '取消' });
    token = (value || '').trim();
  } catch (e) { return; }
  if (!token) { ElMessage.warning('请填写下载令牌，先点「轮询/执行」'); return; }
  busy.value = true;
  try {
    const r = await call('export_task_download', { task_id: row.task_id, download_token: token });
    if (r.ok) { downloadResult.value = r.data; ElMessage.success('下载成功（演练模拟引用）'); } else err(r);
  } finally { busy.value = false; }
}
async function cancelTask(row) {
  const reason = await askReason('取消导出任务', true);
  if (reason == null) return;
  busy.value = true;
  try {
    const r = await call('export_task_cancel', { task_id: row.task_id, reason });
    if (r.ok) { ElMessage.success('已取消'); await loadTasks(); } else err(r);
  } finally { busy.value = false; }
}

const tf = reactive({ ticket_id: '', order_id: '', ticket_status: '', routing_level: '', overdue_only: false });
const tickets = ref([]);
const ticketSummary = ref(null);
const trForm = reactive({ ticket_id: '', op: 'route', region_id: '', assigned_org_id: '', assignee_account: '', routing_level: '', note: '' });
const slaForm = reactive({ first_response_h: 2, accept_h: 24, escalate_h: 48, close_h: 72, penalty_score: 5, overdue_remind: true, reason: '' });
const slaVersion = ref(0);
const slaIsDefault = ref(true);
async function loadTickets() {
  busy.value = true;
  try {
    const p = { ticket_id: tf.ticket_id || undefined, order_id: tf.order_id || undefined, ticket_status: tf.ticket_status || undefined, routing_level: tf.routing_level || undefined, overdue_only: tf.overdue_only === true ? true : undefined };
    const r = await call('ticket_list', p);
    if (r.ok) { tickets.value = r.data.list || []; ticketSummary.value = r.data.summary || null; } else err(r);
  } finally { busy.value = false; }
}
async function routeTicket() {
  busy.value = true;
  try {
    const payload = { ticket_id: trForm.ticket_id.trim(), op: trForm.op };
    ['region_id', 'assigned_org_id', 'assignee_account', 'routing_level', 'note'].forEach((k) => { if (trForm[k]) payload[k] = trForm[k]; });
    const r = await call('ticket_route', payload);
    if (r.ok) { ElMessage.success('工单操作已执行'); await loadTickets(); } else err(r);
  } finally { busy.value = false; }
}
async function loadSla() {
  busy.value = true;
  try {
    const r = await call('ticket_sla_get', {});
    if (r.ok) {
      Object.assign(slaForm, r.data.config || {});
      slaForm.reason = '';
      slaVersion.value = r.data.version || 0;
      slaIsDefault.value = r.data.is_default === true;
    } else err(r);
  } finally { busy.value = false; }
}
async function saveSla() {
  busy.value = true;
  try {
    const config = { first_response_h: slaForm.first_response_h, accept_h: slaForm.accept_h, escalate_h: slaForm.escalate_h, close_h: slaForm.close_h, penalty_score: slaForm.penalty_score, overdue_remind: slaForm.overdue_remind };
    const r = await call('ticket_sla_set', { config, reason: slaForm.reason.trim() });
    if (r.ok) { ElMessage.success('SLA 模板已保存：v' + r.data.version); await loadSla(); } else err(r);
  } finally { busy.value = false; }
}

onMounted(() => { loadTimerStatus(); loadDashboard(); loadTasks(); loadTickets(); loadSla(); });
</script>

<style scoped>
:deep(.el-form-item) { margin-bottom: 8px; }
</style>
