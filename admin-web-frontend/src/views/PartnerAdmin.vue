<!-- views/PartnerAdmin.vue · 区域联营合作方管理（入驻/审核/状态/资质/参数与合同版本化/终止 SOP） -->
<template>
  <div>
    <h3 style="margin:0 0 12px">合作方管理（区域联营）</h3>
    <el-alert type="info" :closable="false" style="margin-bottom:12px">
      合作方敏感字段提交即加密存储（列表脱敏展示）；资质到期/必选资质满足方可审核/启用；参数/合同版本化并可回滚；终止 SOP 全程留审计。区域角色仅本合作方可操作。
    </el-alert>
    <el-tabs v-model="tab">
      <!-- 合作方列表 -->
      <el-tab-pane label="合作方列表" name="list">
        <el-form inline @submit.prevent>
          <el-form-item label="状态">
            <el-select v-model="filters.status" clearable style="width:140px">
              <el-option v-for="s in ['applied','reviewing','approved','active','pending_renewal','suspended','rejected','terminated']" :key="s" :label="s" :value="s" />
            </el-select>
          </el-form-item>
          <el-form-item label="关键字"><el-input v-model="filters.keyword" clearable placeholder="org_id/名称" style="width:170px" /></el-form-item>
          <el-form-item>
            <el-button type="primary" :loading="busy" @click="loadOrgList">查询</el-button>
            <el-button @click="openApply">新入驻申请</el-button>
          </el-form-item>
        </el-form>
        <el-table :data="orgList" v-loading="busy" border stripe size="small">
          <el-table-column prop="org_id" label="org_id" width="140" />
          <el-table-column prop="name" label="名称" min-width="150" />
          <el-table-column label="服务城市" width="140"><template #default="{row}">{{ (row.service_city_codes || []).join('、') }}</template></el-table-column>
          <el-table-column prop="status" label="状态" width="120" />
          <el-table-column prop="qualification_status" label="资质状态" width="110" />
          <el-table-column label="DPA" width="80"><template #default="{row}">{{ row.dpa_signed ? '已签' : '未签' }}</template></el-table-column>
          <el-table-column label="操作" width="300">
            <template #default="{row}">
              <el-button size="small" text type="primary" @click="viewOrg(row.org_id)">详情</el-button>
              <el-button size="small" text type="primary" @click="openReview(row)">审核</el-button>
              <el-button size="small" text type="warning" @click="openStatus(row)">状态</el-button>
              <el-button size="small" text type="danger" @click="useOrg(row.org_id, 'term')">终止 SOP</el-button>
            </template>
          </el-table-column>
        </el-table>
        <div style="margin-top:8px;color:#909399;font-size:12px">共 {{ orgTotal }} 家</div>

        <el-card v-if="detail" shadow="never" style="margin-top:12px">
          <template #header><b>合作方详情：{{ detail.org.org_id }}（{{ detail.org.name }}）</b></template>
          <el-descriptions :column="3" border size="small">
            <el-descriptions-item label="状态">{{ detail.org.status }}</el-descriptions-item>
            <el-descriptions-item label="资质状态">{{ detail.qualification_status_computed && detail.qualification_status_computed.status }}</el-descriptions-item>
            <el-descriptions-item label="用户数据可见">{{ detail.user_data_visible ? '是（已签 DPA）' : '否' }}</el-descriptions-item>
            <el-descriptions-item label="合同号">{{ detail.org.contract_no || '-' }}</el-descriptions-item>
            <el-descriptions-item label="参数版本">v{{ detail.org.config_version || 0 }}</el-descriptions-item>
            <el-descriptions-item label="合同版本">v{{ detail.org.contract_version || 0 }}</el-descriptions-item>
            <el-descriptions-item label="绑定">{{ (detail.bindings || []).map(b => b.region_id + ':' + b.status).join(' / ') || '-' }}</el-descriptions-item>
            <el-descriptions-item label="资质条数">{{ (detail.qualifications || []).length }}</el-descriptions-item>
            <el-descriptions-item label="终止状态">{{ detail.termination ? detail.termination.status : '未启动' }}</el-descriptions-item>
          </el-descriptions>
        </el-card>
      </el-tab-pane>

      <!-- 资质 -->
      <el-tab-pane label="资质管理" name="qual">
        <el-form inline @submit.prevent>
          <el-form-item label="合作方"><el-input v-model="qualOrg" placeholder="ORG_ID" style="width:170px" /></el-form-item>
          <el-form-item>
            <el-button type="primary" :loading="busy" @click="loadQual">查询详情</el-button>
            <el-button :loading="busy" @click="expireScan">到期扫描</el-button>
          </el-form-item>
        </el-form>
        <el-table :data="quals" border stripe size="small" style="margin-bottom:12px">
          <el-table-column prop="qual_id" label="qual_id" width="130" />
          <el-table-column prop="type" label="类型" width="100" />
          <el-table-column prop="cert_no_mask" label="证照号(脱敏)" width="150" />
          <el-table-column prop="status" label="状态" width="100" />
          <el-table-column label="有效期至" width="170"><template #default="{row}">{{ fmt(row.valid_to) }}</template></el-table-column>
          <el-table-column label="操作" width="170">
            <template #default="{row}">
              <el-button size="small" text type="success" @click="reviewQual(row, 'approve')">通过</el-button>
              <el-button size="small" text type="danger" @click="reviewQual(row, 'reject')">驳回</el-button>
            </template>
          </el-table-column>
        </el-table>
        <el-card shadow="never">
          <template #header><b>提交资质</b></template>
          <el-form inline @submit.prevent>
            <el-form-item label="合作方"><el-input v-model="qForm.org_id" placeholder="ORG_ID" style="width:140px" /></el-form-item>
            <el-form-item label="类型">
              <el-select v-model="qForm.type" style="width:120px"><el-option v-for="t in ['license','insurance','industry','training','background']" :key="t" :label="t" :value="t" /></el-select>
            </el-form-item>
            <el-form-item label="证照号"><el-input v-model="qForm.cert_no" style="width:170px" /></el-form-item>
            <el-form-item label="发证机关"><el-input v-model="qForm.issuing_authority" style="width:150px" /></el-form-item>
            <el-form-item label="生效日"><el-date-picker v-model="qForm.valid_from" type="date" value-format="x" style="width:140px" /></el-form-item>
            <el-form-item label="到期日"><el-date-picker v-model="qForm.valid_to" type="date" value-format="x" style="width:140px" /></el-form-item>
            <el-form-item label="区域"><el-input v-model="qForm.region_id" placeholder="可空" style="width:130px" /></el-form-item>
            <el-form-item><el-button type="primary" :loading="busy" @click="submitQual">提交</el-button></el-form-item>
          </el-form>
        </el-card>
      </el-tab-pane>

      <!-- 参数与合同 -->
      <el-tab-pane label="参数与合同" name="config">
        <el-form inline @submit.prevent>
          <el-form-item label="合作方"><el-input v-model="cfgOrg" placeholder="ORG_ID" style="width:170px" /></el-form-item>
          <el-form-item><el-button type="primary" :loading="busy" @click="loadCfgOrg">加载详情</el-button></el-form-item>
        </el-form>
        <el-card shadow="never" style="margin-bottom:12px">
          <template #header><b>管理参数（当前版本 v{{ cfgVersion }}）</b></template>
          <el-form inline @submit.prevent>
            <el-form-item label="需保证金"><el-switch v-model="mForm.deposit_required" /></el-form-item>
            <el-form-item label="保证金(分)"><el-input-number v-model="mForm.deposit_fen" :min="0" /></el-form-item>
            <el-form-item label="需保险"><el-switch v-model="mForm.insurance_required" /></el-form-item>
            <el-form-item label="需培训证"><el-switch v-model="mForm.training_cert_required" /></el-form-item>
            <el-form-item label="必选资质"><el-input v-model="mForm.qualification_required" placeholder="逗号分隔如 license,insurance" style="width:200px" /></el-form-item>
            <el-form-item label="原因"><el-input v-model="mForm.reason" placeholder="必填" style="width:200px" /></el-form-item>
            <el-form-item><el-button type="primary" :loading="busy" @click="saveManageCfg">保存参数版本</el-button></el-form-item>
            <el-form-item label="回滚到版本"><el-input-number v-model="cfgRollbackVer" :min="1" /></el-form-item>
            <el-form-item><el-button type="warning" plain :loading="busy" @click="rollbackManageCfg">回滚参数</el-button></el-form-item>
          </el-form>
        </el-card>
        <el-card shadow="never">
          <template #header><b>合同/DPA（当前版本 v{{ contractVersion }}）</b></template>
          <el-form inline @submit.prevent>
            <el-form-item label="合同号"><el-input v-model="cForm.contract_no" style="width:150px" /></el-form-item>
            <el-form-item label="签约主体"><el-input v-model="cForm.contract_party" style="width:150px" /></el-form-item>
            <el-form-item label="售后责任方"><el-input v-model="cForm.after_sales_party" style="width:150px" /></el-form-item>
            <el-form-item label="赔付主体"><el-input v-model="cForm.compensation_party" style="width:150px" /></el-form-item>
            <el-form-item label="发票主体"><el-input v-model="cForm.invoice_profile" style="width:120px" /></el-form-item>
            <el-form-item label="DPA 已签"><el-switch v-model="cForm.dpa_signed" /></el-form-item>
            <el-form-item label="模板版本"><el-input v-model="cForm.contract_template_version" style="width:110px" /></el-form-item>
            <el-form-item label="电子签编号"><el-input v-model="cForm.e_sign_ref" style="width:140px" /></el-form-item>
            <el-form-item label="原因"><el-input v-model="cForm.reason" placeholder="必填" style="width:190px" /></el-form-item>
            <el-form-item><el-button type="primary" :loading="busy" @click="saveContract">保存合同版本</el-button></el-form-item>
            <el-form-item label="回滚到版本"><el-input-number v-model="contractRollbackVer" :min="1" /></el-form-item>
            <el-form-item><el-button type="warning" plain :loading="busy" @click="rollbackContract">回滚合同</el-button></el-form-item>
          </el-form>
        </el-card>
      </el-tab-pane>

      <!-- 终止 SOP -->
      <el-tab-pane label="终止 SOP" name="term">
        <el-form inline @submit.prevent>
          <el-form-item label="合作方"><el-input v-model="termOrg" placeholder="ORG_ID" style="width:180px" /></el-form-item>
          <el-form-item><el-button type="primary" :loading="busy" @click="loadTerm">查询 SOP</el-button></el-form-item>
        </el-form>
        <el-alert v-if="termInfo" :type="termInfo.termination ? 'warning' : 'info'" :closable="false" style="margin-bottom:12px">
          状态：{{ termInfo.status }}；下一步：{{ termInfo.next_step || '-' }}；步骤：{{ (termInfo.steps || []).join(' / ') }}；已完成：{{ (termInfo.completed || []).join(' / ') || '无' }}
        </el-alert>
        <el-card shadow="never">
          <template #header><b>发起/推进终止</b></template>
          <el-form inline @submit.prevent>
            <el-form-item label="冻结期(天)"><el-input-number v-model="termForm.freeze_days" :min="0" :max="60" /></el-form-item>
            <el-form-item label="原因"><el-input v-model="termForm.reason" placeholder="必填" style="width:220px" /></el-form-item>
            <el-form-item><el-button type="danger" :loading="busy" @click="startTerm">发起终止 SOP</el-button></el-form-item>
          </el-form>
          <el-form inline @submit.prevent>
            <el-form-item label="执行步骤"><el-input v-model="termForm.step" placeholder="下一步骤名" style="width:150px" /></el-form-item>
            <el-form-item label="步骤参数(JSON)"><el-input v-model="termForm.params" type="textarea" :rows="2" placeholder='如 {"maker":"a","checker":"b","disposition":"refund"}' style="width:340px" /></el-form-item>
            <el-form-item><el-button type="primary" :loading="busy" @click="stepTerm">执行步骤</el-button></el-form-item>
            <el-form-item><el-button type="warning" :loading="busy" @click="finalizeTerm">Finalize 结单</el-button></el-form-item>
          </el-form>
          <pre v-if="termResult" style="background:#f5f7fa;padding:10px;font-size:12px;overflow:auto">{{ JSON.stringify(termResult, null, 2) }}</pre>
        </el-card>
      </el-tab-pane>
    </el-tabs>

    <!-- 入驻申请 -->
    <el-dialog v-model="applyDlg" title="合作方入驻申请" width="640px">
      <el-form label-width="150px">
        <el-form-item label="org_id(可空)"><el-input v-model="aForm.org_id" placeholder="平台可留空自动生成；区域须填本 org_id" /></el-form-item>
        <el-form-item label="名称"><el-input v-model="aForm.name" /></el-form-item>
        <el-form-item label="服务城市编码"><el-input v-model="aForm.service_city_codes" placeholder="逗号分隔" /></el-form-item>
        <el-form-item label="统一社会信用代码"><el-input v-model="aForm.unified_social_credit_code" /></el-form-item>
        <el-form-item label="法定代表人"><el-input v-model="aForm.legal_rep" /></el-form-item>
        <el-form-item label="联系人/电话"><el-input v-model="aForm.contact" /></el-form-item>
        <el-form-item label="结算账户"><el-input v-model="aForm.settlement_account" /></el-form-item>
        <el-form-item label="必选资质"><el-input v-model="aForm.qualification_required" placeholder="逗号分隔，可空如 license" /></el-form-item>
        <el-form-item label="保证金"><el-switch v-model="aForm.deposit_required" /><el-input-number v-model="aForm.deposit_fen" :min="0" style="margin-left:10px" /></el-form-item>
        <el-form-item label="保险"><el-switch v-model="aForm.insurance_required" /><el-switch v-model="aForm.training_cert_required" active-text="需培训证" style="margin-left:14px" /></el-form-item>
      </el-form>
      <template #footer><el-button @click="applyDlg=false">取消</el-button><el-button type="primary" :loading="busy" @click="submitApply">提交申请</el-button></template>
    </el-dialog>
    <el-dialog v-model="reviewDlg" title="合作方审核" width="460px">
      <el-form label-width="90px">
        <el-form-item label="合作方">{{ curOrgId }}</el-form-item>
        <el-form-item label="决定">
          <el-select v-model="reviewForm.decision"><el-option label="开始审核(start)" value="start" /><el-option label="通过(approve)" value="approve" /><el-option label="驳回(reject)" value="reject" /></el-select>
        </el-form-item>
        <el-form-item label="原因/备注"><el-input v-model="reviewForm.reason" placeholder="驳回必填 2~200 字" /></el-form-item>
      </el-form>
      <template #footer><el-button @click="reviewDlg=false">取消</el-button><el-button type="primary" :loading="busy" @click="submitReview">确认</el-button></template>
    </el-dialog>
    <el-dialog v-model="statusOrgDlg" title="合作方状态变更" width="460px">
      <el-form label-width="90px">
        <el-form-item label="合作方">{{ curOrgId }}</el-form-item>
        <el-form-item label="目标状态">
          <el-select v-model="statusOrgForm.status"><el-option v-for="s in ['approved','active','pending_renewal','suspended','terminated']" :key="s" :label="s" :value="s" /></el-select>
        </el-form-item>
        <el-form-item label="原因"><el-input v-model="statusOrgForm.reason" placeholder="必填 2~200 字" /></el-form-item>
      </el-form>
      <template #footer><el-button @click="statusOrgDlg=false">取消</el-button><el-button type="primary" :loading="busy" @click="submitStatus">确认</el-button></template>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, reactive, onMounted } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { call } from '../api/admin.js';

const tab = ref('list');
const busy = ref(false);
const orgList = ref([]);
const orgTotal = ref(0);
const filters = reactive({ status: '', keyword: '' });
const detail = ref(null);
const curOrgId = ref('');
const applyDlg = ref(false);
const aForm = reactive({
  org_id: '', name: '', service_city_codes: '', unified_social_credit_code: '', legal_rep: '', contact: '', settlement_account: '',
  qualification_required: '', deposit_required: false, deposit_fen: 0, insurance_required: false, training_cert_required: false
});
const reviewDlg = ref(false);
const reviewForm = reactive({ decision: 'start', reason: '' });
const statusOrgDlg = ref(false);
const statusOrgForm = reactive({ status: 'suspended', reason: '' });

const qualOrg = ref('');
const quals = ref([]);
const qForm = reactive({ org_id: '', type: 'license', cert_no: '', issuing_authority: '', valid_from: '', valid_to: '', region_id: '' });

const cfgOrg = ref('');
const cfgVersion = ref(0);
const contractVersion = ref(0);
const cfgRollbackVer = ref(1);
const contractRollbackVer = ref(1);
const mForm = reactive({ deposit_required: false, deposit_fen: 0, insurance_required: false, training_cert_required: false, qualification_required: '', reason: '' });
const cForm = reactive({ contract_no: '', contract_party: '', after_sales_party: '', compensation_party: '', invoice_profile: 'platform', dpa_signed: false, contract_template_version: '', e_sign_ref: '', reason: '' });

const termOrg = ref('');
const termInfo = ref(null);
const termResult = ref(null);
const termForm = reactive({ freeze_days: 14, reason: '', step: '', params: '{}' });

function err(r) { ElMessage.error(r.msg || r.code || '操作失败'); }
function splitList(s) { return String(s || '').split(/[,，]/).map((x) => x.trim()).filter(Boolean); }
function fmt(ts) { return ts ? new Date(Number(ts)).toLocaleString('zh-CN') : '-'; }
async function askReason(title) {
  try { const { value } = await ElMessageBox.prompt(title + '，请填写原因(2~200 字)', title, { confirmButtonText: '确认', cancelButtonText: '取消' }); return value; } catch (e) { return null; }
}

async function loadOrgList() {
  busy.value = true;
  try {
    const r = await call('partner_org_list', { status: filters.status || undefined, keyword: filters.keyword || undefined, limit: 100 });
    if (r.ok) { orgList.value = r.data.list || []; orgTotal.value = r.data.total || 0; } else err(r);
  } finally { busy.value = false; }
}
async function viewOrg(orgId) {
  busy.value = true;
  try {
    const r = await call('partner_org_get', { org_id: orgId });
    if (r.ok) detail.value = r.data; else err(r);
  } finally { busy.value = false; }
}
function openApply() {
  Object.assign(aForm, { org_id: '', name: '', service_city_codes: '', unified_social_credit_code: '', legal_rep: '', contact: '', settlement_account: '', qualification_required: '', deposit_required: false, deposit_fen: 0, insurance_required: false, training_cert_required: false });
  applyDlg.value = true;
}
async function submitApply() {
  busy.value = true;
  try {
    const payload = {
      org_id: aForm.org_id.trim() || undefined, name: aForm.name.trim(), service_city_codes: splitList(aForm.service_city_codes),
      unified_social_credit_code: aForm.unified_social_credit_code.trim(), legal_rep: aForm.legal_rep.trim(),
      contact: aForm.contact.trim(), settlement_account: aForm.settlement_account.trim(),
      qualification_required: splitList(aForm.qualification_required), deposit_required: aForm.deposit_required, deposit_fen: Number(aForm.deposit_fen) || 0,
      insurance_required: aForm.insurance_required, training_cert_required: aForm.training_cert_required
    };
    const r = await call('partner_org_apply', payload);
    if (r.ok) { ElMessage.success('入驻申请已提交'); applyDlg.value = false; await loadOrgList(); } else err(r);
  } finally { busy.value = false; }
}
function openReview(row) { curOrgId.value = row.org_id; Object.assign(reviewForm, { decision: 'start', reason: '' }); reviewDlg.value = true; }
async function submitReview() {
  busy.value = true;
  try {
    const r = await call('partner_org_review', { org_id: curOrgId.value, decision: reviewForm.decision, reason: reviewForm.reason.trim() || undefined });
    if (r.ok) { ElMessage.success('审核已处理'); reviewDlg.value = false; await loadOrgList(); } else err(r);
  } finally { busy.value = false; }
}
function openStatus(row) { curOrgId.value = row.org_id; Object.assign(statusOrgForm, { status: 'suspended', reason: '' }); statusOrgDlg.value = true; }
async function submitStatus() {
  busy.value = true;
  try {
    const r = await call('partner_org_set_status', { org_id: curOrgId.value, status: statusOrgForm.status, reason: statusOrgForm.reason.trim() });
    if (r.ok) { ElMessage.success('状态已更新'); statusOrgDlg.value = false; await loadOrgList(); } else err(r);
  } finally { busy.value = false; }
}

async function loadQual() {
  if (!qualOrg.value.trim()) { ElMessage.warning('请输入 org_id'); return; }
  busy.value = true;
  try {
    const r = await call('partner_org_get', { org_id: qualOrg.value.trim() });
    if (r.ok) { quals.value = r.data.qualifications || []; qForm.org_id = qualOrg.value.trim(); } else err(r);
  } finally { busy.value = false; }
}
async function submitQual() {
  busy.value = true;
  try {
    const payload = { org_id: qForm.org_id.trim() || qualOrg.value.trim(), type: qForm.type, cert_no: qForm.cert_no.trim(), issuing_authority: qForm.issuing_authority.trim(), valid_from: Number(qForm.valid_from), valid_to: Number(qForm.valid_to), region_id: qForm.region_id.trim() || undefined };
    const r = await call('partner_qualification_submit', payload);
    if (r.ok) { ElMessage.success('资质已提交'); await loadQual(); } else err(r);
  } finally { busy.value = false; }
}
async function reviewQual(row, decision) {
  const reason = decision === 'reject' ? await askReason('驳回资质') : '';
  if (decision === 'reject' && reason == null) return;
  busy.value = true;
  try {
    const r = await call('partner_qualification_review', { qual_id: row.qual_id, decision, reason: reason || undefined });
    if (r.ok) { ElMessage.success('资质审核完成'); await loadQual(); } else err(r);
  } finally { busy.value = false; }
}
async function expireScan() {
  busy.value = true;
  try {
    const r = await call('partner_qualification_expire_scan', {});
    if (r.ok) { ElMessage.success('到期扫描完成：' + JSON.stringify(r.data || {})); await loadQual(); } else err(r);
  } finally { busy.value = false; }
}

function prefillCfg(org) {
  cfgVersion.value = Number(org.config_version) || 0;
  contractVersion.value = Number(org.contract_version) || 0;
  const mc = org.manage_config || {};
  Object.assign(mForm, {
    deposit_required: mc.deposit_required === true, deposit_fen: Number(mc.deposit_fen) || 0,
    insurance_required: mc.insurance_required === true, training_cert_required: mc.training_cert_required === true,
    qualification_required: (mc.qualification_required || []).join(','), reason: ''
  });
  Object.assign(cForm, {
    contract_no: org.contract_no || '', contract_party: org.contract_party || '', after_sales_party: org.after_sales_party || '',
    compensation_party: org.compensation_party || '', invoice_profile: org.invoice_profile || 'platform', dpa_signed: org.dpa_signed === true,
    contract_template_version: org.contract_template_version || '', e_sign_ref: org.e_sign_ref || '', reason: ''
  });
}
async function loadCfgOrg() {
  if (!cfgOrg.value.trim()) { ElMessage.warning('请输入 org_id'); return; }
  busy.value = true;
  try {
    const r = await call('partner_org_get', { org_id: cfgOrg.value.trim() });
    if (r.ok) { prefillCfg(r.data.org || {}); detail.value = r.data; } else err(r);
  } finally { busy.value = false; }
}
async function saveManageCfg() {
  busy.value = true;
  try {
    const config = {
      deposit_required: mForm.deposit_required, deposit_fen: Number(mForm.deposit_fen) || 0,
      insurance_required: mForm.insurance_required, training_cert_required: mForm.training_cert_required,
      qualification_required: splitList(mForm.qualification_required)
    };
    const r = await call('partner_manage_config_set', { org_id: cfgOrg.value.trim(), config, reason: mForm.reason.trim() });
    if (r.ok) { ElMessage.success('参数新版本已保存'); await loadCfgOrg(); } else err(r);
  } finally { busy.value = false; }
}
async function rollbackManageCfg() {
  const reason = await askReason('回滚管理参数');
  if (reason == null) return;
  busy.value = true;
  try {
    const r = await call('partner_manage_config_rollback', { org_id: cfgOrg.value.trim(), to_version: Number(cfgRollbackVer), reason });
    if (r.ok) { ElMessage.success('参数已回滚'); await loadCfgOrg(); } else err(r);
  } finally { busy.value = false; }
}
async function saveContract() {
  busy.value = true;
  try {
    const payload = { org_id: cfgOrg.value.trim(), contract_no: cForm.contract_no.trim(), contract_party: cForm.contract_party.trim(), after_sales_party: cForm.after_sales_party.trim(), compensation_party: cForm.compensation_party.trim(), invoice_profile: cForm.invoice_profile.trim(), dpa_signed: cForm.dpa_signed, contract_template_version: cForm.contract_template_version.trim(), e_sign_ref: cForm.e_sign_ref.trim(), reason: cForm.reason.trim() };
    const r = await call('partner_contract_set', payload);
    if (r.ok) { ElMessage.success('合同新版本已保存'); await loadCfgOrg(); } else err(r);
  } finally { busy.value = false; }
}
async function rollbackContract() {
  const reason = await askReason('回滚合同版本');
  if (reason == null) return;
  busy.value = true;
  try {
    const r = await call('partner_contract_rollback', { org_id: cfgOrg.value.trim(), to_version: Number(contractRollbackVer), reason });
    if (r.ok) { ElMessage.success('合同已回滚'); await loadCfgOrg(); } else err(r);
  } finally { busy.value = false; }
}

function useOrg(orgId, which) {
  if (which === 'term') { termOrg.value = orgId; tab.value = 'term'; loadTerm(); }
}
async function loadTerm() {
  if (!termOrg.value.trim()) { ElMessage.warning('请输入 org_id'); return; }
  busy.value = true;
  try {
    const r = await call('partner_org_terminate_sop', { org_id: termOrg.value.trim(), op: 'status' });
    if (r.ok) { termInfo.value = r.data; if (r.data.next_step) termForm.step = r.data.next_step; } else err(r);
  } finally { busy.value = false; }
}
async function startTerm() {
  if (!termOrg.value.trim()) { ElMessage.warning('请输入 org_id'); return; }
  busy.value = true;
  try {
    const r = await call('partner_org_terminate_sop', { org_id: termOrg.value.trim(), op: 'start', freeze_days: Number(termForm.freeze_days), reason: termForm.reason.trim() });
    if (r.ok) { elMessageOk('终止 SOP 已启动'); await loadTerm(); } else err(r);
  } finally { busy.value = false; }
}
function elMessageOk(m) { ElMessage.success(m); }
async function stepTerm() {
  let extra = {};
  try { extra = JSON.parse(termForm.params || '{}'); } catch (e) { ElMessage.warning('步骤参数须为合法 JSON'); return; }
  busy.value = true;
  try {
    const r = await call('partner_org_terminate_sop', Object.assign({ org_id: termOrg.value.trim(), op: 'step', step: termForm.step.trim() }, extra));
    if (r.ok) { termResult.value = r.data; ElMessage.success('步骤已执行'); await loadTerm(); } else err(r);
  } finally { busy.value = false; }
}
async function finalizeTerm() {
  busy.value = true;
  try {
    const r = await call('partner_org_terminate_sop', { org_id: termOrg.value.trim(), op: 'finalize' });
    if (r.ok) { termResult.value = r.data; ElMessage.success('已 Finalize'); await loadTerm(); } else err(r);
  } finally { busy.value = false; }
}

onMounted(loadOrgList);
</script>

<style scoped>
:deep(.el-form-item) { margin-bottom: 8px; }
</style>
