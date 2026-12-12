<!-- views/Pilot.vue · 试点管控（成都试运营）· 2026-12-12 -->
<!-- 数据: admin-action pilot_status(只读) + config_set(daily_order_cap) -->
<template>
  <div>
    <h3 style="margin:0 0 16px">试点管控</h3>
    <el-alert type="info" :closable="false" style="margin-bottom:12px">
      用于成都试运营期的量级控制。上限 0 = 不限制；保存后服务端约 30 秒内生效（正在进行的抢单可能按旧值放行一次）。
    </el-alert>

    <!-- 今日用量 -->
    <el-card shadow="never" style="margin-bottom:16px">
      <div style="display:flex;align-items:center;gap:20px;flex-wrap:wrap">
        <b>今日订单用量</b>
        <span>已接单：<b>{{ pilot.today_orders }}</b> 单</span>
        <span>试点上限：<b>{{ cap > 0 ? cap + ' 单' : '未限制' }}</b></span>
        <el-tag v-if="reached" type="danger" size="small">已达上限，新抢单会被拒绝</el-tag>
        <el-tag v-else-if="cap > 0" type="success" size="small">剩余 {{ remaining }} 单</el-tag>
        <el-button size="small" :loading="loading" @click="loadPilot">刷新</el-button>
      </div>
      <div class="pilot-desc">口径：当日有效订单（排除已取消 S6），按北京时间 0 点起算。</div>
    </el-card>

    <!-- 上限设置 -->
    <el-card shadow="never" style="margin-bottom:16px">
      <template #header><b>平台每日订单上限</b></template>
      <el-form label-width="140px">
        <el-form-item label="每日上限（单）">
          <el-input-number v-model="capForm" :min="0" :max="500" />
          <span style="margin-left:8px;color:#909399">0 = 不限制</span>
        </el-form-item>
        <el-form-item label="变更原因">
          <el-input v-model="reason" maxlength="50" show-word-limit placeholder="必填，写入参数变更日志" style="width:420px" />
        </el-form-item>
        <el-form-item>
          <el-button type="primary" :loading="saving" :disabled="capForm === cap || !reason.trim()" @click="saveCap">保存</el-button>
        </el-form-item>
      </el-form>
      <div class="pilot-desc">当前值：{{ cap }}（0=未限制）。历史记录见「运营配置 → 参数变更日志」。</div>
    </el-card>

    <!-- 试点范围与邀请 -->
    <el-card shadow="never">
      <template #header><b>试点范围与邀请（跳转说明）</b></template>
      <ul class="pilot-list">
        <li>场景范围：在「运营配置 → 场景管理」控制上架/隐藏（建议仅开 W4 游玩陪伴 / W8 生活协助）。</li>
        <li>服务时段：在「运营配置 → 阈值与开关 → 时间红线」调整。</li>
        <li>服务者每日接单上限：在「运营配置 → 阈值与开关 → 距离与限额」调整。</li>
        <li>用户邀请名单：微信 mp 后台 → 成员管理 → 体验成员（<b>仅体验版生效</b>，本后台无法代加）。</li>
      </ul>
    </el-card>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { call } from '../api/admin.js';

const pilot = ref({ today_orders: 0, daily_order_cap: 0, remaining: null, reached: false });
const cap = ref(0);
const capForm = ref(0);
const reason = ref('');
const loading = ref(false);
const saving = ref(false);

const reached = computed(() => cap.value > 0 && pilot.value.today_orders >= cap.value);
const remaining = computed(() => (cap.value > 0 ? Math.max(0, cap.value - pilot.value.today_orders) : null));

async function loadPilot() {
  loading.value = true;
  try {
    const r = await call('pilot_status');
    if (r.ok && r.data) {
      pilot.value = r.data;
      cap.value = Number(r.data.daily_order_cap) || 0;
      capForm.value = cap.value;
    } else {
      ElMessage.error(r.msg || '加载失败');
    }
  } finally {
    loading.value = false;
  }
}

async function saveCap() {
  if (!reason.value.trim()) { ElMessage.warning('请填写变更原因'); return; }
  try {
    await ElMessageBox.confirm(
      `确认将「平台每日订单上限」从 ${cap.value} 改为 ${capForm.value}？（0 = 不限制）`,
      '确认变更',
      { type: 'warning', confirmButtonText: '确认保存', cancelButtonText: '取消' }
    );
  } catch (e) { return; }
  saving.value = true;
  try {
    const r = await call('config_set', { reason: reason.value.trim(), daily_order_cap: capForm.value });
    if (r.ok) {
      ElMessage.success('已保存');
      reason.value = '';
      await loadPilot();
    } else {
      ElMessage.error(r.msg || r.code || '保存失败');
    }
  } finally {
    saving.value = false;
  }
}

onMounted(loadPilot);
</script>

<style scoped>
.pilot-desc { margin-top: 8px; font-size: 12px; color: #909399; }
.pilot-list { margin: 0; padding-left: 18px; line-height: 2; }
</style>
