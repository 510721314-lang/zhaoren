<!-- views/RegionAdmin.vue · 区域联营区域运营（区域主数据/绑定路由/配置中心/改派审批） -->
<template>
  <div>
    <h3 style="margin:0 0 12px">区域运营</h3>
    <el-alert type="info" :closable="false" style="margin-bottom:12px">
      区域主数据/绑定由平台角色维护；配置版本写仅超管（P_SUPER），读取按作用域；改派审批仅平台（申请人不可自批）；已支付/已结算订单不可改派。所有写操作均写审计。
    </el-alert>
    <el-tabs v-model="tab">
      <!-- 区域主数据 -->
      <el-tab-pane label="区域主数据" name="region">
        <el-form inline @submit.prevent>
          <el-form-item label="状态">
            <el-select v-model="rf.status" clearable style="width:120px">
              <el-option v-for="s in ['draft','active','suspended','closed']" :key="s" :label="s" :value="s" />
            </el-select>
          </el-form-item>
          <el-form-item label="城市">
            <el-input v-model="rf.city_code" clearable placeholder="city_code" style="width:130px" />
          </el-form-item>
          <el-form-item label="关键字">
            <el-input v-model="rf.q" clearable placeholder="名称/ID/城市" style="width:160px" />
          </el-form-item>
          <el-form-item>
            <el-button type="primary" :loading="loading" @click="loadRegions">查询</el-button>
            <el-button @click="openRegionCreate">新建区域</el-button>
          </el-form-item>
        </el-form>
        <el-table :data="regions" v-loading="loading" border stripe size="small">
          <el-table-column prop="region_id" label="region_id" width="140" />
          <el-table-column prop="name" label="名称" min-width="140" />
          <el-table-column prop="city_code" label="城市编码" width="110" />
          <el-table-column label="状态" width="95">
            <template #default="{row}"><el-tag size="small" :type="row.status==='active'?'success':row.status==='suspended'?'warning':row.status==='closed'?'info':'primary'">{{ row.status }}</el-tag></template>
          </el-table-column>
          <el-table-column label="执行模式" width="100">
            <template #default="{row}"><el-tag size="small" :type="(row.enforcement||'enforce')==='shadow'?'warning':'success'">{{ row.enforcement || 'enforce' }}</el-tag></template>
          </el-table-column>
          <el-table-column label="区县" min-width="140">
            <template #default="{row}">{{ (row.district_codes || []).join('、') }}</template>
          </el-table-column>
          <el-table-column label="操作" width="210">
            <template #default="{row}">
              <el-button size="small" text type="primary" @click="openRegionEdit(row)">编辑</el-button>
              <el-button size="small" text type="warning" @click="openRegionStatus(row)">状态变更</el-button>
            </template>
          </el-table-column>
        </el-table>
      </el-tab-pane>

      <!-- 绑定与路由 -->
      <el-tab-pane label="合作方绑定与路由" name="binding">
        <el-card shadow="never" style="margin-bottom:12px">
          <template #header><b>新增/启用绑定</b></template>
          <el-form inline @submit.prevent>
            <el-form-item label="区域"><el-input v-model="bf.region_id" placeholder="REGION_ID" style="width:150px" /></el-form-item>
            <el-form-item label="合作方"><el-input v-model="bf.org_id" placeholder="ORG_ID" style="width:150px" /></el-form-item>
            <el-form-item label="binding_id"><el-input v-model="bf.binding_id" placeholder="可空自动生成" style="width:160px" /></el-form-item>
            <el-form-item label="priority"><el-input-number v-model="bf.priority" :min="0" :max="1000" /></el-form-item>
            <el-form-item label="weight"><el-input-number v-model="bf.weight" :min="1" :max="1000" /></el-form-item>
            <el-form-item label="容量"><el-input-number v-model="bf.capacity_quota" :min="0" /></el-form-item>
            <el-form-item label="配额周期">
              <el-select v-model="bf.quota_period" style="width:100px"><el-option v-for="p in ['month','week','custom']" :key="p" :label="p" :value="p" /></el-select>
            </el-form-item>
            <el-form-item label="场景白名单"><el-input v-model="bf.scene_whitelist" placeholder="逗号分隔如 W1,W4" style="width:150px" /></el-form-item>
            <el-form-item><el-button type="primary" :loading="busy" @click="bindOrg">提交绑定</el-button></el-form-item>
          </el-form>
        </el-card>
        <el-card shadow="never" style="margin-bottom:12px">
          <template #header><b>查询合作方绑定</b></template>
          <el-form inline @submit.prevent>
            <el-form-item label="合作方"><el-input v-model="bindQueryOrg" placeholder="ORG_ID" style="width:170px" /></el-form-item>
            <el-form-item><el-button type="primary" :loading="busy" @click="loadOrgBindings">查询</el-button></el-form-item>
          </el-form>
          <el-table :data="bindings" border stripe size="small">
            <el-table-column prop="binding_id" label="binding_id" width="150" />
            <el-table-column prop="region_id" label="区域" width="130" />
            <el-table-column prop="status" label="状态" width="100" />
            <el-table-column prop="priority" label="priority" width="80" />
            <el-table-column prop="weight" label="weight" width="80" />
            <el-table-column label="操作" width="220">
              <template #default="{row}">
                <el-button size="small" text type="warning" @click="bindingSetStatus(row, 'suspended')">暂停</el-button>
                <el-button size="small" text type="success" @click="bindingSetStatus(row, 'active')">启用</el-button>
                <el-button size="small" text type="danger" @click="bindingUnbind(row)">解绑</el-button>
              </template>
            </el-table-column>
          </el-table>
        </el-card>
        <el-card shadow="never">
          <template #header><b>区域路由配置（更新 active 配置版本路由字段）</b></template>
          <el-form inline @submit.prevent>
            <el-form-item label="区域"><el-input v-model="routeForm.region_id" placeholder="REGION_ID" style="width:150px" /></el-form-item>
            <el-form-item label="路由模式">
              <el-select v-model="routeForm.routing_mode" clearable style="width:120px"><el-option v-for="m in ['priority','weighted','manual']" :key="m" :label="m" :value="m" /></el-select>
            </el-form-item>
            <el-form-item label="配额周期">
              <el-select v-model="routeForm.capacity_quota_period" clearable style="width:110px"><el-option v-for="p in ['month','week','custom']" :key="p" :label="p" :value="p" /></el-select>
            </el-form-item>
            <el-form-item label="原因"><el-input v-model="routeForm.reason" placeholder="必填" style="width:210px" /></el-form-item>
            <el-form-item><el-button type="primary" :loading="busy" @click="saveRouting">保存路由</el-button></el-form-item>
          </el-form>
        </el-card>
      </el-tab-pane>

      <!-- 配置中心 -->
      <el-tab-pane label="区域配置中心" name="config">
        <el-form inline @submit.prevent>
          <el-form-item label="区域"><el-input v-model="cfg.region_id" placeholder="REGION_ID" style="width:170px" /></el-form-item>
          <el-form-item>
            <el-button type="primary" :loading="busy" @click="loadConfigs">查询版本</el-button>
            <el-button @click="openCfgCreate">新建配置版本</el-button>
          </el-form-item>
        </el-form>
        <el-alert v-if="cfgActive" type="success" :closable="false" style="margin-bottom:10px">
          当前 active：v{{ cfgActive.version }}；overrides：{{ JSON.stringify(cfgActive.overrides || {}) }}
        </el-alert>
        <el-table :data="cfgList" border stripe size="small">
          <el-table-column prop="version" label="版本" width="75" />
          <el-table-column prop="status" label="状态" width="95" />
          <el-table-column label="overrides" min-width="260">
            <template #default="{row}"><span style="font-size:12px">{{ JSON.stringify(row.overrides || {}) }}</span></template>
          </el-table-column>
          <el-table-column prop="change_reason" label="变更原因" min-width="160" />
          <el-table-column prop="created_by" label="创建人" width="110" />
          <el-table-column label="操作" width="210">
            <template #default="{row}">
              <el-button v-if="row.status==='draft'" size="small" text type="success" @click="publishCfg(row)">发布</el-button>
              <el-button v-if="row.version !== (cfgActive && cfgActive.version)" size="small" text type="warning" @click="rollbackCfg(row)">回滚到此版</el-button>
            </template>
          </el-table-column>
        </el-table>
      </el-tab-pane>

      <!-- 改派审批 -->
      <el-tab-pane label="改派审批" name="override">
        <el-card shadow="never" style="margin-bottom:12px">
          <template #header><b>发起改派申请</b></template>
          <el-form inline @submit.prevent>
            <el-form-item label="区域"><el-input v-model="ov.region_id" placeholder="REGION_ID" style="width:145px" /></el-form-item>
            <el-form-item label="订单"><el-input v-model="ov.order_id" placeholder="order_id" style="width:130px" /></el-form-item>
            <el-form-item label="需求"><el-input v-model="ov.demand_id" placeholder="demand_id" style="width:130px" /></el-form-item>
            <el-form-item label="原合作方"><el-input v-model="ov.from_org_id" placeholder="ORG_ID" style="width:135px" /></el-form-item>
            <el-form-item label="目标合作方"><el-input v-model="ov.to_org_id" placeholder="ORG_ID" style="width:135px" /></el-form-item>
            <el-form-item label="原因"><el-input v-model="ov.reason" placeholder="必填" style="width:190px" /></el-form-item>
            <el-form-item><el-button type="primary" :loading="busy" @click="requestOverride">提交申请</el-button></el-form-item>
          </el-form>
        </el-card>
        <el-form inline @submit.prevent>
          <el-form-item label="区域"><el-input v-model="ovFilter.region_id" clearable placeholder="REGION_ID" style="width:150px" /></el-form-item>
          <el-form-item label="状态">
            <el-select v-model="ovFilter.status" clearable style="width:120px"><el-option v-for="s in ['pending','approved','rejected']" :key="s" :label="s" :value="s" /></el-select>
          </el-form-item>
          <el-form-item><el-button :loading="busy" @click="loadOverrides">刷新</el-button></el-form-item>
        </el-form>
        <el-table :data="overrides" border stripe size="small">
          <el-table-column prop="override_id" label="改派单号" width="170" />
          <el-table-column prop="region_id" label="区域" width="120" />
          <el-table-column label="订单/需求" width="150">
            <template #default="{row}">{{ row.order_id || '-' }} / {{ row.demand_id || '-' }}</template>
          </el-table-column>
          <el-table-column label="原→目标" width="220">
            <template #default="{row}">{{ row.from_org_id }} → {{ row.to_org_id }}</template>
          </el-table-column>
          <el-table-column prop="status" label="状态" width="100" />
          <el-table-column prop="applicant" label="申请人" width="90" />
          <el-table-column prop="reason" label="原因" min-width="150" />
          <el-table-column label="操作" width="160">
            <template #default="{row}">
              <template v-if="row.status==='pending'">
                <el-button size="small" text type="success" @click="decideOverride(row, 'approved')">通过</el-button>
                <el-button size="small" text type="danger" @click="decideOverride(row, 'rejected')">驳回</el-button>
              </template>
            </template>
          </el-table-column>
        </el-table>
      </el-tab-pane>
    </el-tabs>

    <!-- 区域新建/编辑弹窗 -->
    <el-dialog v-model="regionDlg" :title="regionMode==='create'?'新建区域':'编辑区域'" width="520px">
      <el-form label-width="110px">
        <el-form-item label="region_id"><el-input v-model="regionForm.region_id" :disabled="regionMode==='edit'" /></el-form-item>
        <el-form-item label="名称"><el-input v-model="regionForm.name" /></el-form-item>
        <el-form-item label="城市编码"><el-input v-model="regionForm.city_code" /></el-form-item>
        <el-form-item label="区县"><el-input v-model="regionForm.districts" placeholder="逗号分隔" /></el-form-item>
        <el-form-item v-if="regionMode==='create'" label="初始状态">
          <el-select v-model="regionForm.status"><el-option label="draft" value="draft" /><el-option label="active" value="active" /></el-select>
        </el-form-item>
        <el-form-item label="执行模式">
          <el-select v-model="regionForm.enforcement"><el-option label="enforce(强制, 默认)" value="enforce" /><el-option label="shadow(影子读)" value="shadow" /></el-select>
        </el-form-item>
      </el-form>
      <template #footer><el-button @click="regionDlg=false">取消</el-button><el-button type="primary" :loading="busy" @click="saveRegion">保存</el-button></template>
    </el-dialog>
    <el-dialog v-model="statusDlg" title="区域状态变更" width="440px">
      <el-form label-width="90px">
        <el-form-item label="目标状态">
          <el-select v-model="statusForm.status"><el-option v-for="s in ['active','suspended','closed']" :key="s" :label="s" :value="s" /></el-select>
        </el-form-item>
        <el-form-item label="原因"><el-input v-model="statusForm.reason" placeholder="必填 2~200 字" /></el-form-item>
      </el-form>
      <template #footer><el-button @click="statusDlg=false">取消</el-button><el-button type="primary" :loading="busy" @click="saveRegionStatus">确认</el-button></template>
    </el-dialog>
    <el-dialog v-model="cfgDlg" title="新建区域配置版本（draft）" width="620px">
      <el-form label-width="120px">
        <el-form-item label="区域"><el-input v-model="cfgForm.region_id" /></el-form-item>
        <el-form-item label="overrides(JSON)"><el-input v-model="cfgForm.overrides" type="textarea" :rows="5" placeholder='{"scene_list":["W1"],"routing_mode":"priority"}' /></el-form-item>
        <el-form-item label="生效起(ms)"><el-input v-model="cfgForm.effective_from" placeholder="可空" /></el-form-item>
        <el-form-item label="生效止(ms)"><el-input v-model="cfgForm.effective_to" placeholder="可空" /></el-form-item>
        <el-form-item label="变更原因"><el-input v-model="cfgForm.reason" placeholder="必填 2~200 字" /></el-form-item>
      </el-form>
      <template #footer><el-button @click="cfgDlg=false">取消</el-button><el-button type="primary" :loading="busy" @click="saveCfgCreate">提交</el-button></template>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, reactive, onMounted } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { call } from '../api/admin.js';

const tab = ref('region');
const busy = ref(false);
const loading = ref(false);
const regions = ref([]);
const rf = reactive({ status: '', city_code: '', q: '' });
const regionDlg = ref(false);
const regionMode = ref('create');
const regionForm = reactive({ region_id: '', name: '', city_code: '', districts: '', status: 'draft', enforcement: 'enforce' });
const statusDlg = ref(false);
const statusForm = reactive({ region_id: '', status: 'suspended', reason: '' });

const bf = reactive({ region_id: '', org_id: '', binding_id: '', priority: 0, weight: 1, capacity_quota: 0, quota_period: 'month', scene_whitelist: '' });
const bindQueryOrg = ref('');
const bindings = ref([]);
const routeForm = reactive({ region_id: '', routing_mode: '', capacity_quota_period: '', reason: '' });

const cfg = reactive({ region_id: '' });
const cfgList = ref([]);
const cfgActive = ref(null);
const cfgDlg = ref(false);
const cfgForm = reactive({ region_id: '', overrides: '{"routing_mode":"priority"}', effective_from: '', effective_to: '', reason: '' });

const ov = reactive({ region_id: '', order_id: '', demand_id: '', from_org_id: '', to_org_id: '', reason: '' });
const ovFilter = reactive({ region_id: '', status: '' });
const overrides = ref([]);

function err(r) { ElMessage.error(r.msg || r.code || '操作失败'); }
function splitList(s) { return String(s || '').split(/[,，]/).map((x) => x.trim()).filter(Boolean); }

async function loadRegions() {
  loading.value = true;
  try {
    const r = await call('region_list', { status: rf.status || undefined, city_code: rf.city_code || undefined, q: rf.q || undefined, size: 100 });
    if (r.ok) regions.value = r.data.list || []; else err(r);
  } finally { loading.value = false; }
}
function openRegionCreate() {
  regionMode.value = 'create';
  Object.assign(regionForm, { region_id: '', name: '', city_code: '', districts: '', status: 'draft', enforcement: 'enforce' });
  regionDlg.value = true;
}
function openRegionEdit(row) {
  regionMode.value = 'edit';
  Object.assign(regionForm, { region_id: row.region_id, name: row.name, city_code: row.city_code, districts: (row.district_codes || []).join(','), status: row.status, enforcement: row.enforcement || 'enforce' });
  regionDlg.value = true;
}
async function saveRegion() {
  busy.value = true;
  try {
    const base = { region_id: regionForm.region_id.trim(), name: regionForm.name.trim(), city_code: regionForm.city_code.trim(), district_codes: splitList(regionForm.districts), enforcement: regionForm.enforcement };
    const r = regionMode.value === 'create'
      ? await call('region_create', Object.assign({}, base, { status: regionForm.status }))
      : await call('region_update', Object.assign({}, base, { reason: '后台编辑区域' }));
    if (r.ok) { ElMessage.success('已保存'); regionDlg.value = false; await loadRegions(); } else err(r);
  } finally { busy.value = false; }
}
function openRegionStatus(row) { Object.assign(statusForm, { region_id: row.region_id, status: 'suspended', reason: '' }); statusDlg.value = true; }
async function saveRegionStatus() {
  busy.value = true;
  try {
    const r = await call('region_set_status', { region_id: statusForm.region_id, status: statusForm.status, reason: statusForm.reason.trim() });
    if (r.ok) { ElMessage.success('状态已更新'); statusDlg.value = false; await loadRegions(); } else err(r);
  } finally { busy.value = false; }
}

async function bindOrg() {
  busy.value = true;
  try {
    const r = await call('region_org_bind', {
      region_id: bf.region_id.trim(), org_id: bf.org_id.trim(), binding_id: bf.binding_id.trim() || undefined,
      priority: Number(bf.priority), weight: Number(bf.weight), capacity_quota: Number(bf.capacity_quota),
      quota_period: bf.quota_period, scene_whitelist: splitList(bf.scene_whitelist)
    });
    if (r.ok) { ElMessage.success('绑定成功'); await loadOrgBindings(); } else err(r);
  } finally { busy.value = false; }
}
async function loadOrgBindings() {
  const orgId = (bindQueryOrg.value || bf.org_id || '').trim();
  if (!orgId) { ElMessage.warning('请输入合作方 org_id'); return; }
  bindQueryOrg.value = orgId;
  busy.value = true;
  try {
    const r = await call('partner_org_get', { org_id: orgId });
    if (r.ok) bindings.value = r.data.bindings || []; else err(r);
  } finally { busy.value = false; }
}
async function askReason(title) {
  try {
    const { value } = await ElMessageBox.prompt(title + '，请填写原因(2~200 字)', title, { inputPlaceholder: '原因', confirmButtonText: '确认', cancelButtonText: '取消' });
    return value;
  } catch (e) { return null; }
}
async function bindingSetStatus(row, status) {
  const reason = await askReason('绑定状态变更');
  if (reason == null) return;
  busy.value = true;
  try {
    const r = await call('region_org_set_status', { binding_id: row.binding_id, region_id: row.region_id, status, reason });
    if (r.ok) { ElMessage.success('已更新'); await loadOrgBindings(); } else err(r);
  } finally { busy.value = false; }
}
async function bindingUnbind(row) {
  const reason = await askReason('解绑合作方');
  if (reason == null) return;
  busy.value = true;
  try {
    const r = await call('region_org_unbind', { binding_id: row.binding_id, region_id: row.region_id, reason });
    if (r.ok) { ElMessage.success('已解绑'); await loadOrgBindings(); } else err(r);
  } finally { busy.value = false; }
}
async function saveRouting() {
  busy.value = true;
  try {
    const payload = { region_id: routeForm.region_id.trim(), reason: routeForm.reason.trim() };
    if (routeForm.routing_mode) payload.routing_mode = routeForm.routing_mode;
    if (routeForm.capacity_quota_period) payload.capacity_quota_period = routeForm.capacity_quota_period;
    const r = await call('routing_config_set', payload);
    if (r.ok) ElMessage.success('路由配置已更新'); else err(r);
  } finally { busy.value = false; }
}

async function loadConfigs() {
  if (!cfg.region_id.trim()) { ElMessage.warning('请输入 region_id'); return; }
  busy.value = true;
  try {
    const r = await call('region_config_get', { region_id: cfg.region_id.trim() });
    if (r.ok) { cfgList.value = r.data.list || []; cfgActive.value = r.data.active || null; } else err(r);
  } finally { busy.value = false; }
}
function openCfgCreate() {
  Object.assign(cfgForm, { region_id: cfg.region_id || '', overrides: '{"routing_mode":"priority"}', effective_from: '', effective_to: '', reason: '' });
  cfgDlg.value = true;
}
async function saveCfgCreate() {
  let ovj;
  try { ovj = JSON.parse(cfgForm.overrides || '{}'); } catch (e) { ElMessage.warning('overrides 必须是合法 JSON'); return; }
  busy.value = true;
  try {
    const payload = { region_id: cfgForm.region_id.trim(), overrides: ovj, reason: cfgForm.reason.trim() };
    if (cfgForm.effective_from !== '') payload.effective_from = Number(cfgForm.effective_from);
    if (cfgForm.effective_to !== '') payload.effective_to = Number(cfgForm.effective_to);
    const r = await call('region_config_set', payload);
    if (r.ok) { ElMessage.success('已创建 draft 版本'); cfgDlg.value = false; cfg.region_id = cfgForm.region_id.trim(); await loadConfigs(); } else err(r);
  } finally { busy.value = false; }
}
async function publishCfg(row) {
  const reason = await askReason(`发布配置 v${row.version}`);
  if (reason == null) return;
  busy.value = true;
  try {
    const r = await call('region_config_publish', { region_id: row.region_id, version: row.version, reason });
    if (r.ok) { ElMessage.success('已发布'); await loadConfigs(); } else err(r);
  } finally { busy.value = false; }
}
async function rollbackCfg(row) {
  const reason = await askReason(`回滚到配置 v${row.version}`);
  if (reason == null) return;
  busy.value = true;
  try {
    const r = await call('region_config_rollback', { region_id: row.region_id, to_version: row.version, reason });
    if (r.ok) { ElMessage.success('已回滚生成新 active 版本'); await loadConfigs(); } else err(r);
  } finally { busy.value = false; }
}

async function loadOverrides() {
  busy.value = true;
  try {
    const r = await call('region_override_list', { region_id: ovFilter.region_id || undefined, status: ovFilter.status || undefined, size: 100 });
    if (r.ok) overrides.value = r.data.list || []; else err(r);
  } finally { busy.value = false; }
}
async function requestOverride() {
  busy.value = true;
  try {
    const r = await call('region_override_request', {
      region_id: ov.region_id.trim(), order_id: ov.order_id.trim() || undefined, demand_id: ov.demand_id.trim() || undefined,
      from_org_id: ov.from_org_id.trim(), to_org_id: ov.to_org_id.trim(), reason: ov.reason.trim()
    });
    if (r.ok) { ElMessage.success('改派申请已提交'); await loadOverrides(); } else err(r);
  } finally { busy.value = false; }
}
async function decideOverride(row, decision) {
  const reason = await askReason(decision === 'approved' ? '通过改派' : '驳回改派');
  if (reason == null) return;
  busy.value = true;
  try {
    const r = await call('region_override_approve', { override_id: row.override_id, decision, reason });
    if (r.ok) { ElMessage.success(decision === 'approved' ? '已通过并应用改派' : '已驳回'); await loadOverrides(); } else err(r);
  } finally { busy.value = false; }
}

onMounted(() => { loadRegions(); loadOverrides(); });
</script>
