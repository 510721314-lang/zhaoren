<!-- views/RegionSettlement.vue · 区域联营结算与对账（TP-5 规则配置/虚拟台账/对账单/调整单/模拟全流程） -->
<template>
  <div>
    <h3 style="margin:0 0 12px">区域结算与对账</h3>
    <el-alert type="warning" :closable="false" style="margin-bottom:10px">
      开发演练口径（simulate_flag=true，水印不可关闭）：规则版本化发布/回滚、虚拟台账只追加幂等、对账单按周期生成并强制平衡校验、调整单 maker≠checker 双人复核；不产生真实资金流水（真实 paid 归 P1 冻结）。
    </el-alert>
    <el-alert type="info" :closable="false" style="margin-bottom:12px">
      当前登录：{{ accountLabel }}。权限由后端 admin_scope 校验：平台财务/运营按角色开放，区域/合作方账号仅本作用域；越权返回 scope_forbidden / SCOPE_FAIL_CLOSED / CROSS_REGION_FORBIDDEN。
    </el-alert>

    <el-tabs v-model="tab">
      <!-- 结算规则 -->
      <el-tab-pane label="结算规则" name="rule">
        <el-form inline @submit.prevent>
          <el-form-item label="区域"><el-input v-model="ruleQuery.region_id" clearable placeholder="REGION_ID" style="width:160px" /></el-form-item>
          <el-form-item label="合作方"><el-input v-model="ruleQuery.org_id" clearable placeholder="ORG_ID(平台可空)" style="width:170px" /></el-form-item>
          <el-form-item>
            <el-button type="primary" :loading="busy" @click="loadRules">查询规则版本</el-button>
            <el-button type="success" :loading="busy" @click="saveRuleDraft">保存新草稿版本</el-button>
          </el-form-item>
        </el-form>
        <el-alert v-if="rulesMeta" type="info" :closable="false" style="margin-bottom:8px">
          共 {{ rules.length }} 个版本 · 水印：{{ rulesMeta.watermark }}（simulate_flag={{ rulesMeta.simulate_flag }}）
        </el-alert>
        <el-table :data="rules" border stripe size="small">
          <el-table-column type="expand">
            <template #default="{ row }">
              <pre style="margin:0;font-size:12px;overflow:auto">{{ JSON.stringify(row, null, 2) }}</pre>
            </template>
          </el-table-column>
          <el-table-column prop="version" label="版本" width="65" />
          <el-table-column label="状态" width="90">
            <template #default="{ row }">
              <el-tag size="small" :type="row.status === 'active' ? 'success' : (row.status === 'draft' ? 'warning' : 'info')">{{ row.status }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column prop="rule_id" label="rule_id" width="200" show-overflow-tooltip />
          <el-table-column prop="platform_fee_rate_bp" label="平台(bp)" width="85" />
          <el-table-column prop="partner_share_rate_bp" label="合作方(bp)" width="95" />
          <el-table-column prop="provider_rate_bp" label="服务者(bp)" width="95" />
          <el-table-column prop="share_base" label="基数" width="105" />
          <el-table-column prop="provider_share_mode" label="服务者模式" width="105" />
          <el-table-column prop="rounding_mode" label="舍入归属" width="95" />
          <el-table-column prop="refund_offset_policy" label="退款冲抵" width="120" />
          <el-table-column label="生效窗" width="200">
            <template #default="{ row }">{{ effRange(row) }}</template>
          </el-table-column>
          <el-table-column label="更新时间" width="160">
            <template #default="{ row }">{{ fmt(row.updated_at) }}</template>
          </el-table-column>
          <el-table-column label="操作" width="210">
            <template #default="{ row }">
              <el-button size="small" text type="primary" @click="fillRule(row)">载入</el-button>
              <el-button v-if="row.status === 'draft'" size="small" text type="success" @click="publishRule(row)">发布</el-button>
              <el-button size="small" text type="warning" @click="rollbackRule(row)">回滚到此版</el-button>
            </template>
          </el-table-column>
        </el-table>

        <el-card shadow="never" style="margin-top:12px">
          <template #header><b>规则字段（保存生成新 draft 版本；发布后旧 active 自动归档；回滚也生成新版本不改历史）</b></template>
          <el-form label-width="190px" size="small">
            <el-row :gutter="12">
              <el-col :span="12"><el-form-item label="规则名称"><el-input v-model="ruleForm.rule_name" maxlength="60" /></el-form-item></el-col>
              <el-col :span="12"><el-form-item label="合同引用"><el-input v-model="ruleForm.contract_ref" maxlength="64" /></el-form-item></el-col>
              <el-col :span="12"><el-form-item label="平台费率 platform_fee_rate_bp"><el-input-number v-model="ruleForm.platform_fee_rate_bp" :min="0" :max="10000" :step="100" :precision="0" style="width:180px" /></el-form-item></el-col>
              <el-col :span="12"><el-form-item label="合作方分润 partner_share_rate_bp"><el-input-number v-model="ruleForm.partner_share_rate_bp" :min="0" :max="10000" :step="100" :precision="0" style="width:180px" /></el-form-item></el-col>
              <el-col :span="12"><el-form-item label="服务者模式 provider_share_mode">
                <el-select v-model="ruleForm.provider_share_mode" style="width:180px"><el-option v-for="x in providerModes" :key="x" :label="x" :value="x" /></el-select>
              </el-form-item></el-col>
              <el-col :span="12"><el-form-item label="服务者费率 provider_rate_bp"><el-input-number v-model="ruleForm.provider_rate_bp" :min="0" :max="10000" :step="100" :precision="0" style="width:180px" /></el-form-item></el-col>
              <el-col :span="12"><el-form-item label="分润基数 share_base">
                <el-select v-model="ruleForm.share_base" style="width:180px"><el-option v-for="x in shareBases" :key="x" :label="x" :value="x" /></el-select>
              </el-form-item></el-col>
              <el-col :span="12"><el-form-item label="计费基数 fee_base">
                <el-select v-model="ruleForm.fee_base" style="width:180px"><el-option v-for="x in shareBases" :key="x" :label="x" :value="x" /></el-select>
              </el-form-item></el-col>
              <el-col :span="12"><el-form-item label="结算周期 settlement_cycle_type">
                <el-select v-model="ruleForm.settlement_cycle_type" style="width:180px"><el-option v-for="x in cycleTypes" :key="x" :label="x" :value="x" /></el-select>
              </el-form-item></el-col>
              <el-col :span="12"><el-form-item label="周期日 cycle_day(1~28)"><el-input-number v-model="ruleForm.cycle_day" :min="1" :max="28" :precision="0" style="width:180px" /></el-form-item></el-col>
              <el-col :span="12"><el-form-item label="舍入归属 rounding_mode">
                <el-select v-model="ruleForm.rounding_mode" style="width:180px"><el-option v-for="x in roundingOwners" :key="x" :label="x" :value="x" /></el-select>
              </el-form-item></el-col>
              <el-col :span="12"><el-form-item label="税率 tax_rate_bp"><el-input-number v-model="ruleForm.tax_rate_bp" :min="0" :max="10000" :precision="0" style="width:180px" /></el-form-item></el-col>
              <el-col :span="12"><el-form-item label="税负方 tax_bearer">
                <el-select v-model="ruleForm.tax_bearer" style="width:180px"><el-option v-for="x in parties" :key="x" :label="x" :value="x" /></el-select>
              </el-form-item></el-col>
              <el-col :span="12"><el-form-item label="开票方 invoice_issuer">
                <el-select v-model="ruleForm.invoice_issuer" style="width:180px"><el-option v-for="x in parties" :key="x" :label="x" :value="x" /></el-select>
              </el-form-item></el-col>
              <el-col :span="12"><el-form-item label="发票类型 invoice_type"><el-input v-model="ruleForm.invoice_type" placeholder="none" maxlength="32" /></el-form-item></el-col>
              <el-col :span="12"><el-form-item label="退款冲抵 refund_offset_policy">
                <el-select v-model="ruleForm.refund_offset_policy" style="width:180px"><el-option v-for="x in refundPolicies" :key="x" :label="x" :value="x" /></el-select>
              </el-form-item></el-col>
              <el-col :span="12"><el-form-item label="取消违约金 cancel_penalty_policy">
                <el-select v-model="ruleForm.cancel_penalty_policy" style="width:180px"><el-option v-for="x in penaltyPolicies" :key="x" :label="x" :value="x" /></el-select>
              </el-form-item></el-col>
              <el-col :span="12"><el-form-item label="违约金归属 penalty_allocation">
                <el-select v-model="ruleForm.penalty_allocation" style="width:180px"><el-option v-for="x in allocations" :key="x" :label="x" :value="x" /></el-select>
              </el-form-item></el-col>
              <el-col :span="12"><el-form-item label="生效开始 effective_from">
                <el-date-picker v-model="ruleForm.effective_from" type="datetime" value-format="x" placeholder="可空" style="width:180px" />
              </el-form-item></el-col>
              <el-col :span="12"><el-form-item label="生效结束 effective_to">
                <el-date-picker v-model="ruleForm.effective_to" type="datetime" value-format="x" placeholder="可空=长期" style="width:180px" />
              </el-form-item></el-col>
            </el-row>
            <div style="font-size:12px;color:#909399">
              平衡校验：gmv 基数下平台+合作方 ≤10000bp（服务者取余数）；provider_share_mode=rate_bp 时三方份额之和须为 10000bp；platform_fee 基数下合作方从平台佣金内分润。
            </div>
          </el-form>
        </el-card>
      </el-tab-pane>

      <!-- 虚拟台账 -->
      <el-tab-pane label="虚拟台账" name="ledger">
        <el-form inline @submit.prevent>
          <el-form-item label="区域"><el-input v-model="lf.region_id" clearable placeholder="REGION_ID" style="width:135px" /></el-form-item>
          <el-form-item label="合作方"><el-input v-model="lf.org_id" clearable placeholder="ORG_ID" style="width:135px" /></el-form-item>
          <el-form-item label="订单"><el-input v-model="lf.order_id" clearable placeholder="order_id" style="width:135px" /></el-form-item>
          <el-form-item label="业务类型">
            <el-select v-model="lf.biz_type" clearable style="width:145px"><el-option v-for="x in bizTypes" :key="x" :label="x" :value="x" /></el-select>
          </el-form-item>
          <el-form-item label="状态">
            <el-select v-model="lf.status" clearable style="width:125px"><el-option v-for="x in ledgerStatuses" :key="x" :label="x" :value="x" /></el-select>
          </el-form-item>
          <el-form-item label="每页"><el-input-number v-model="lf.size" :min="1" :max="100" :precision="0" style="width:100px" /></el-form-item>
          <el-form-item><el-button type="primary" :loading="busy" @click="loadLedger(1)">查询</el-button></el-form-item>
        </el-form>
        <div style="margin-bottom:8px;font-size:12px;color:#909399">
          共 {{ ledgerTotal }} 条 · 第 {{ ledgerPage }} 页{{ ledgerMeta ? ' · 水印：' + ledgerMeta.watermark : '' }}（分录只追加：退款/取消/违约金一律反向分录，幂等键 order_id+biz_type+ref_id 唯一）
        </div>
        <el-table :data="ledgerList" border stripe size="small">
          <el-table-column type="expand">
            <template #default="{ row }">
              <pre style="margin:0;font-size:12px;overflow:auto">{{ JSON.stringify(row, null, 2) }}</pre>
            </template>
          </el-table-column>
          <el-table-column prop="ledger_id" label="ledger_id" width="180" show-overflow-tooltip />
          <el-table-column prop="order_id" label="order_id" width="150" show-overflow-tooltip />
          <el-table-column prop="region_id" label="区域" width="120" />
          <el-table-column prop="org_id" label="合作方" width="140" show-overflow-tooltip />
          <el-table-column prop="biz_type" label="业务类型" width="130" />
          <el-table-column label="方向" width="75">
            <template #default="{ row }">
              <el-tag size="small" :type="row.direction === 'credit' ? 'success' : 'danger'">{{ row.direction }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column label="金额(元)" width="100">
            <template #default="{ row }">{{ fy(row.amount_fen) }}</template>
          </el-table-column>
          <el-table-column prop="status" label="状态" width="105" />
          <el-table-column label="规则版本" width="80">
            <template #default="{ row }">{{ row.rule_version != null ? 'v' + row.rule_version : '-' }}</template>
          </el-table-column>
          <el-table-column prop="target_biz_type" label="冲抵对象" width="115">
            <template #default="{ row }">{{ row.target_biz_type || '-' }}</template>
          </el-table-column>
          <el-table-column prop="ref_type" label="ref_type" width="100" />
          <el-table-column prop="ref_id" label="ref_id" width="160" show-overflow-tooltip />
          <el-table-column label="发生时间" width="160">
            <template #default="{ row }">{{ fmt(row.occurred_at || row.created_at) }}</template>
          </el-table-column>
        </el-table>
        <div style="margin-top:8px">
          <el-button size="small" :disabled="ledgerPage <= 1 || busy" @click="loadLedger(ledgerPage - 1)">上一页</el-button>
          <el-button size="small" :disabled="!ledgerHasMore || busy" @click="loadLedger(ledgerPage + 1)">下一页</el-button>
        </div>
      </el-tab-pane>

      <!-- 对账单 -->
      <el-tab-pane label="对账单" name="statement">
        <el-card shadow="never" style="margin-bottom:12px">
          <template #header><b>生成 / 重算对账单（幂等；draft 可重算，confirmed/disputed 锁定，closed 终态拒绝）</b></template>
          <el-form inline @submit.prevent>
            <el-form-item label="类型">
              <el-select v-model="genForm.statement_type" style="width:115px"><el-option v-for="x in statementTypes" :key="x" :label="x" :value="x" /></el-select>
            </el-form-item>
            <el-form-item label="区域"><el-input v-model="genForm.region_id" clearable placeholder="REGION_ID" style="width:140px" /></el-form-item>
            <el-form-item label="合作方"><el-input v-model="genForm.org_id" clearable placeholder="ORG_ID" style="width:140px" /></el-form-item>
            <el-form-item label="周期类型">
              <el-select v-model="genForm.period_type" style="width:115px"><el-option v-for="x in cycleTypes" :key="x" :label="x" :value="x" /></el-select>
            </el-form-item>
            <el-form-item label="开始(含)"><el-date-picker v-model="genForm.period_start" type="datetime" value-format="x" placeholder="period_start" style="width:185px" /></el-form-item>
            <el-form-item label="结束(不含)"><el-date-picker v-model="genForm.period_end" type="datetime" value-format="x" placeholder="period_end" style="width:185px" /></el-form-item>
            <el-form-item><el-button type="primary" :loading="busy" @click="generateStatement">生成 / 重算</el-button></el-form-item>
          </el-form>
          <div style="font-size:12px;color:#909399">生成会按规则快照写入幂等虚拟台账（订单完成入账 + 退款反向分录），差异自动入队调整单（pending, maker=system_reconcile）。</div>
        </el-card>
        <el-alert v-if="lastGen" type="success" :closable="false" style="margin-bottom:8px">
          最近一次生成：{{ lastGen.statement.statement_id }} · 入账 {{ lastGen.posted }} 条 / 幂等跳过 {{ lastGen.skipped }} 条 / 差异入队 {{ lastGen.queued_diffs }} 条 · 水印：{{ lastGen.watermark }}
        </el-alert>

        <el-form inline @submit.prevent>
          <el-form-item label="区域"><el-input v-model="sf.region_id" clearable placeholder="REGION_ID" style="width:125px" /></el-form-item>
          <el-form-item label="合作方"><el-input v-model="sf.org_id" clearable placeholder="ORG_ID" style="width:125px" /></el-form-item>
          <el-form-item label="类型">
            <el-select v-model="sf.statement_type" clearable style="width:110px"><el-option v-for="x in statementTypes" :key="x" :label="x" :value="x" /></el-select>
          </el-form-item>
          <el-form-item label="状态">
            <el-select v-model="sf.status" clearable style="width:135px"><el-option v-for="x in statementStatuses" :key="x" :label="x" :value="x" /></el-select>
          </el-form-item>
          <el-form-item><el-button :loading="busy" @click="loadStatements(1)">查询对账单</el-button></el-form-item>
        </el-form>
        <div style="margin-bottom:8px;font-size:12px;color:#909399">
          共 {{ stTotal }} 条 · 第 {{ stPage }} 页{{ stMeta ? ' · 水印：' + stMeta.watermark : '' }}
        </div>
        <el-table :data="statements" border stripe size="small">
          <el-table-column prop="statement_id" label="statement_id" width="200" show-overflow-tooltip />
          <el-table-column prop="statement_type" label="类型" width="85" />
          <el-table-column prop="region_id" label="区域" width="120" />
          <el-table-column prop="org_id" label="合作方" width="140" show-overflow-tooltip />
          <el-table-column label="周期" width="300">
            <template #default="{ row }">{{ fmt(row.period_start) }} ~ {{ fmt(row.period_end) }}</template>
          </el-table-column>
          <el-table-column label="GMV(元)" width="100"><template #default="{ row }">{{ fy(row.gmv_fen) }}</template></el-table-column>
          <el-table-column label="退款(元)" width="100"><template #default="{ row }">{{ fy(row.refund_fen) }}</template></el-table-column>
          <el-table-column label="平台费(元)" width="105"><template #default="{ row }">{{ fy(row.platform_fee_fen) }}</template></el-table-column>
          <el-table-column label="合作方分润(元)" width="125"><template #default="{ row }">{{ fy(row.partner_share_fen) }}</template></el-table-column>
          <el-table-column label="调整(元)" width="100"><template #default="{ row }">{{ fy(row.adjustment_fen) }}</template></el-table-column>
          <el-table-column label="应付(元)" width="105"><template #default="{ row }">{{ fy(row.payable_fen) }}</template></el-table-column>
          <el-table-column label="状态" width="120">
            <template #default="{ row }"><el-tag size="small" :type="stTagType(row.status)">{{ row.status }}</el-tag></template>
          </el-table-column>
          <el-table-column label="生成时间" width="160"><template #default="{ row }">{{ fmt(row.generated_at) }}</template></el-table-column>
          <el-table-column label="操作" width="380">
            <template #default="{ row }">
              <el-button size="small" text type="primary" @click="openStatement(row.statement_id)">详情</el-button>
              <el-button size="small" text @click="pollStatement(row.statement_id)">轮询</el-button>
              <el-button v-if="canConfirm(row.status)" size="small" text type="success" @click="confirmStatement(row.statement_id)">确认</el-button>
              <el-button v-if="canDispute(row.status)" size="small" text type="warning" @click="disputeStatement(row.statement_id)">争议</el-button>
              <el-button v-if="canSimPay(row.status)" size="small" text type="primary" @click="simulatePayStatement(row.statement_id)">演练支付</el-button>
              <el-button v-if="canClose(row.status)" size="small" text type="info" @click="closeStatement(row.statement_id)">关闭</el-button>
            </template>
          </el-table-column>
        </el-table>
        <div style="margin-top:8px">
          <el-button size="small" :disabled="stPage <= 1 || busy" @click="loadStatements(stPage - 1)">上一页</el-button>
          <el-button size="small" :disabled="!stHasMore || busy" @click="loadStatements(stPage + 1)">下一页</el-button>
        </div>

        <el-card v-if="detail" shadow="never" style="margin-top:12px">
          <template #header>
            <b>对账单详情：{{ detail.statement.statement_id }}</b>
            <el-tag size="small" :type="stTagType(detail.statement.status)" style="margin-left:8px">{{ detail.statement.status }}</el-tag>
            <span style="margin-left:10px;font-size:12px;color:#909399">水印：{{ detail.watermark }}</span>
            <el-button style="float:right" size="small" text @click="detail = null">收起</el-button>
          </template>
          <el-descriptions :column="3" border size="small">
            <el-descriptions-item label="类型">{{ detail.statement.statement_type }}</el-descriptions-item>
            <el-descriptions-item label="区域">{{ detail.statement.region_id }}</el-descriptions-item>
            <el-descriptions-item label="合作方">{{ detail.statement.org_id }}</el-descriptions-item>
            <el-descriptions-item label="周期类型">{{ detail.statement.period_type }}</el-descriptions-item>
            <el-descriptions-item label="周期开始">{{ fmt(detail.statement.period_start) }}</el-descriptions-item>
            <el-descriptions-item label="周期结束(不含)">{{ fmt(detail.statement.period_end) }}</el-descriptions-item>
            <el-descriptions-item label="规则版本">{{ (detail.statement.rule_versions || []).join(', ') || '-' }}</el-descriptions-item>
            <el-descriptions-item label="GMV">{{ amtText(detail.statement.gmv_fen) }}</el-descriptions-item>
            <el-descriptions-item label="期间退款">{{ amtText(detail.statement.refund_fen) }}</el-descriptions-item>
            <el-descriptions-item label="平台费台账">{{ amtText(detail.statement.platform_fee_fen) }}</el-descriptions-item>
            <el-descriptions-item label="合作方分润台账">{{ amtText(detail.statement.partner_share_fen) }}</el-descriptions-item>
            <el-descriptions-item label="调整额">{{ amtText(detail.statement.adjustment_fen) }}</el-descriptions-item>
            <el-descriptions-item label="应付额">{{ amtText(detail.statement.payable_fen) }}</el-descriptions-item>
            <el-descriptions-item label="生成时间">{{ fmt(detail.statement.generated_at) }}</el-descriptions-item>
            <el-descriptions-item label="生成人">{{ detail.statement.generated_by || '-' }}</el-descriptions-item>
            <el-descriptions-item label="确认人">{{ detail.statement.confirmed_by || '-' }}</el-descriptions-item>
            <el-descriptions-item label="确认时间">{{ fmt(detail.statement.confirmed_at) }}</el-descriptions-item>
            <el-descriptions-item label="演练支付凭证">{{ detail.statement.paid_ref || '-' }}</el-descriptions-item>
            <el-descriptions-item label="演练支付时间">{{ fmt(detail.statement.simulated_paid_at) }}</el-descriptions-item>
            <el-descriptions-item label="关闭时间">{{ fmt(detail.statement.closed_at) }}</el-descriptions-item>
          </el-descriptions>

          <div style="margin:10px 0 6px;font-weight:600">状态流转操作</div>
          <div>
            <el-button v-if="canConfirm(detail.statement.status)" size="small" type="success" :loading="busy" @click="confirmStatement(detail.statement.statement_id)">确认对账单</el-button>
            <el-button v-if="canDispute(detail.statement.status)" size="small" type="warning" :loading="busy" @click="disputeStatement(detail.statement.statement_id)">发起争议</el-button>
            <el-button v-if="canSimPay(detail.statement.status)" size="small" type="primary" :loading="busy" @click="simulatePayStatement(detail.statement.statement_id)">演练支付(模拟)</el-button>
            <el-button v-if="canClose(detail.statement.status)" size="small" :loading="busy" @click="closeStatement(detail.statement.statement_id)">关闭对账单</el-button>
            <span v-if="detail.statement.status === 'closed'" style="font-size:12px;color:#909399">closed 终态：不可重算/变更；更正走新周期</span>
          </div>

          <div style="margin:12px 0 6px;font-weight:600">对账清单（唯一对账清单 P0 可核对项）</div>
          <el-table :data="(detail.statement.reconcile && detail.statement.reconcile.checks) || []" border size="small">
            <el-table-column prop="key" label="key" width="160" />
            <el-table-column prop="label" label="检查项" show-overflow-tooltip />
            <el-table-column label="结果" width="85">
              <template #default="{ row }">
                <el-tag size="small" :type="row.ok ? 'success' : (row.informational ? 'info' : 'danger')">{{ row.ok ? '通过' : (row.informational ? '提示' : '异常') }}</el-tag>
              </template>
            </el-table-column>
            <el-table-column label="应算(分)" width="105"><template #default="{ row }">{{ row.expected_fen != null ? row.expected_fen : '-' }}</template></el-table-column>
            <el-table-column label="实际(分)" width="105"><template #default="{ row }">{{ row.actual_fen != null ? row.actual_fen : '-' }}</template></el-table-column>
            <el-table-column label="差额(分)" width="105"><template #default="{ row }">{{ row.diff_fen != null ? row.diff_fen : '-' }}</template></el-table-column>
            <el-table-column label="说明" show-overflow-tooltip><template #default="{ row }">{{ row.note || '' }}</template></el-table-column>
          </el-table>

          <div style="margin:12px 0 6px;font-weight:600">对账差异（自动入队调整单，待双人复核）</div>
          <el-table :data="(detail.statement.reconcile && detail.statement.reconcile.diffs) || []" border size="small">
            <el-table-column prop="diff_key" label="diff_key" width="190" show-overflow-tooltip />
            <el-table-column prop="type" label="类型" width="190" show-overflow-tooltip />
            <el-table-column prop="order_id" label="订单" width="140" show-overflow-tooltip />
            <el-table-column prop="expected_fen" label="应算(分)" width="95" />
            <el-table-column prop="actual_fen" label="实际(分)" width="95" />
            <el-table-column prop="diff_fen" label="差额(分)" width="95" />
            <el-table-column prop="reason" label="说明" show-overflow-tooltip />
            <el-table-column label="入队" width="90">
              <template #default="{ row }"><el-tag size="small" :type="row.queued ? 'success' : 'warning'">{{ row.queued ? '已入队' : '未入队' }}</el-tag></template>
            </el-table-column>
          </el-table>

          <div style="margin:12px 0 6px;font-weight:600">调整单（maker≠checker 双人复核）</div>
          <el-table :data="detail.adjustments || []" border size="small">
            <el-table-column prop="adj_id" label="adj_id" width="190" show-overflow-tooltip />
            <el-table-column label="金额(元)" width="105"><template #default="{ row }">{{ fy(row.amount_fen) }}</template></el-table-column>
            <el-table-column prop="reason" label="原因" show-overflow-tooltip />
            <el-table-column prop="maker" label="发起人" width="125" />
            <el-table-column label="复核人" width="115"><template #default="{ row }">{{ row.checker || '-' }}</template></el-table-column>
            <el-table-column label="状态" width="95">
              <template #default="{ row }">
                <el-tag size="small" :type="row.status === 'approved' ? 'success' : (row.status === 'rejected' ? 'danger' : 'warning')">{{ row.status }}</el-tag>
              </template>
            </el-table-column>
            <el-table-column prop="source" label="来源" width="120" />
            <el-table-column label="操作" width="140">
              <template #default="{ row }">
                <template v-if="row.status === 'pending'">
                  <el-button size="small" text type="success" @click="decideAdjustment(row, 'approve')">通过</el-button>
                  <el-button size="small" text type="danger" @click="decideAdjustment(row, 'reject')">驳回</el-button>
                </template>
                <span v-else style="color:#909399;font-size:12px">已复核</span>
              </template>
            </el-table-column>
          </el-table>
        </el-card>
      </el-tab-pane>

      <!-- 调整单 -->
      <el-tab-pane label="调整单申请与复核" name="adjustment">
        <el-alert type="info" :closable="false" style="margin-bottom:12px">
          调整单需账号登录发起与复核（maker≠checker，静态 Key 模式无法记名）；提交后对账单自动进入 disputed；已演练支付/关闭的对账单拒绝新增调整单；通过后应付额更新，对账单仍需重新确认。
        </el-alert>
        <el-card shadow="never" style="margin-bottom:12px">
          <template #header><b>申请调整单</b></template>
          <el-form inline @submit.prevent>
            <el-form-item label="对账单号"><el-input v-model="adjForm.statement_id" clearable placeholder="statement_id" style="width:200px" /></el-form-item>
            <el-form-item label="金额(分)"><el-input-number v-model="adjForm.amount_fen" :min="-100000000" :max="100000000" :step="100" :precision="0" style="width:160px" /></el-form-item>
            <el-form-item label="原因"><el-input v-model="adjForm.reason" placeholder="必填 ≤200 字" maxlength="200" style="width:220px" /></el-form-item>
            <el-form-item label="证据 fileID(逗号)"><el-input v-model="adjForm.evidence_file_ids" placeholder="可空，最多 10 个" style="width:200px" /></el-form-item>
            <el-form-item><el-button type="primary" :loading="busy" @click="requestAdjustment">提交调整单</el-button></el-form-item>
          </el-form>
        </el-card>
        <el-card shadow="never" style="margin-bottom:12px">
          <template #header><b>复核调整单（approve / reject）</b></template>
          <el-form inline @submit.prevent>
            <el-form-item label="调整单号"><el-input v-model="adjReview.adj_id" clearable placeholder="adj_id" style="width:200px" /></el-form-item>
            <el-form-item label="结论">
              <el-select v-model="adjReview.decision" style="width:120px">
                <el-option label="approve" value="approve" /><el-option label="reject" value="reject" />
              </el-select>
            </el-form-item>
            <el-form-item label="复核意见"><el-input v-model="adjReview.note" placeholder="可空 ≤200 字" maxlength="200" style="width:220px" /></el-form-item>
            <el-form-item><el-button type="success" :loading="busy" @click="submitAdjReview">执行复核</el-button></el-form-item>
          </el-form>
        </el-card>
        <el-card shadow="never">
          <template #header><b>按对账单查看调整单</b></template>
          <el-form inline @submit.prevent>
            <el-form-item label="对账单号"><el-input v-model="adjLookup.statement_id" clearable placeholder="statement_id" style="width:200px" /></el-form-item>
            <el-form-item><el-button type="primary" :loading="busy" @click="loadStatementAdjustments">查询</el-button></el-form-item>
          </el-form>
          <el-alert v-if="adjLookupMeta" type="info" :closable="false" style="margin-bottom:8px">
            对账单状态：{{ adjLookupMeta.status }} · 应付(分)：{{ adjLookupMeta.payable_fen }} · 调整额(分)：{{ adjLookupMeta.adjustment_fen }}
          </el-alert>
          <el-table :data="adjRows" border stripe size="small">
            <el-table-column prop="adj_id" label="adj_id" width="190" show-overflow-tooltip />
            <el-table-column label="金额(元)" width="105"><template #default="{ row }">{{ fy(row.amount_fen) }}</template></el-table-column>
            <el-table-column prop="reason" label="原因" show-overflow-tooltip />
            <el-table-column prop="maker" label="发起人" width="125" />
            <el-table-column label="复核人" width="115"><template #default="{ row }">{{ row.checker || '-' }}</template></el-table-column>
            <el-table-column label="状态" width="95">
              <template #default="{ row }">
                <el-tag size="small" :type="row.status === 'approved' ? 'success' : (row.status === 'rejected' ? 'danger' : 'warning')">{{ row.status }}</el-tag>
              </template>
            </el-table-column>
            <el-table-column prop="source" label="来源" width="120" />
            <el-table-column label="操作" width="140">
              <template #default="{ row }">
                <template v-if="row.status === 'pending'">
                  <el-button size="small" text type="success" @click="decideAdjustment(row, 'approve')">通过</el-button>
                  <el-button size="small" text type="danger" @click="decideAdjustment(row, 'reject')">驳回</el-button>
                </template>
                <span v-else style="color:#909399;font-size:12px">已复核</span>
              </template>
            </el-table-column>
          </el-table>
        </el-card>
      </el-tab-pane>

      <!-- 模拟全流程演示 -->
      <el-tab-pane label="全流程演示" name="demo">
        <el-alert type="info" :closable="false" style="margin-bottom:12px">
          模拟环境全流程：规则配置 → 虚拟台账 → 对账单生成/确认/争议/演练支付/关闭 → 调整单双人复核 → 导出申请。全链路 simulate_flag=true 且水印不可关闭；导出需数据策略开启 export_allowed 并走审批链。
        </el-alert>
        <el-card shadow="never" style="margin-bottom:10px">
          <template #header><b>① 结算规则配置与发布</b></template>
          <div>在「结算规则」填写区域/合作方上下文：保存草稿（draft）→ 发布（active，旧 active 自动归档，版本单调递增）；回滚生成新的 active 版本不改历史。</div>
          <el-button size="small" type="primary" plain style="margin-top:8px" @click="goTab('rule')">前往结算规则</el-button>
        </el-card>
        <el-card shadow="never" style="margin-bottom:10px">
          <template #header><b>② 虚拟台账核对</b></template>
          <div>按区域/合作方/订单/业务类型/状态查询虚拟台账分录；台账只追加，退款/取消/违约金走反向分录，幂等键 order_id+biz_type+ref_id 唯一防重放双记。</div>
          <el-button size="small" type="primary" plain style="margin-top:8px" @click="goTab('ledger')">前往虚拟台账</el-button>
        </el-card>
        <el-card shadow="never" style="margin-bottom:10px">
          <template #header><b>③ 对账单生成与状态流转</b></template>
          <div>选择 statement_type/区域/合作方/周期 → 生成或重算：按规则快照写入幂等台账分录、差异自动入队调整单；draft 可重算，confirmed/disputed 锁定，closed 拒绝。确认前强制台账平衡校验（STATEMENT_NOT_BALANCED）。</div>
          <el-button size="small" type="primary" plain style="margin-top:8px" @click="goTab('statement')">前往对账单</el-button>
        </el-card>
        <el-card shadow="never" style="margin-bottom:10px">
          <template #header><b>④ 调整单双人复核</b></template>
          <div>对账差异或人工调整发起调整单（提交后对账单转 disputed）→ 另一账号复核（maker≠checker）通过/驳回；通过后应付额更新，对账单保持 disputed 需重新确认。</div>
          <el-button size="small" type="primary" plain style="margin-top:8px" @click="goTab('adjustment')">前往调整单</el-button>
        </el-card>
        <el-card shadow="never" style="margin-bottom:10px">
          <template #header><b>⑤ 演练支付与关闭</b></template>
          <div>confirmed → 演练支付（paid_simulated，返回模拟凭证 paid_ref）→ 关闭（closed 终态，不可重算/变更）；真实 paid 属 P1 冻结。</div>
          <el-button size="small" type="primary" plain style="margin-top:8px" @click="goTab('statement')">前往对账单操作</el-button>
        </el-card>
        <el-card shadow="never">
          <template #header><b>⑥ 导出对账单 / 台账（审批链 + 水印 + 数据策略）</b></template>
          <div>前往区域运营中心的「导出任务与审批」标签页，以 statement 或 ledger 类型发起导出申请；需数据策略开启 export_allowed、审批链通过并凭下载令牌下载（水印/模拟标识不可关）。</div>
          <el-button size="small" type="primary" style="margin-top:8px" @click="goExport">前往区域运营中心导出</el-button>
        </el-card>
      </el-tab-pane>
    </el-tabs>
  </div>
</template>

<script setup>
import { ref, reactive, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import { call } from '../api/admin.js';

const router = useRouter();
const tab = ref('rule');
const busy = ref(false);

const role = localStorage.getItem('admin_role') || '';
const account = localStorage.getItem('admin_account') || '';
const accountLabel = account ? (account + (role ? ' / ' + role : '')) : ('静态 Key 模式' + (role ? ' / ' + role : ''));

const bizTypes = ['platform_fee', 'partner_share', 'subsidy', 'refund_reverse', 'penalty', 'subsidy_clawback', 'tax_withholding', 'adjustment'];
const ledgerStatuses = ['pending', 'settled_mock', 'settled', 'reversed'];
const statementTypes = ['partner', 'platform'];
const statementStatuses = ['draft', 'confirmed', 'disputed', 'paid_simulated', 'closed'];
const cycleTypes = ['week', 'month', 'per_order', 'custom'];
const refundPolicies = ['proportional', 'platform_first', 'partner_first', 'provider_first', 'none'];
const penaltyPolicies = ['none', 'platform', 'partner', 'provider', 'proportional'];
const shareBases = ['gmv', 'platform_fee'];
const providerModes = ['remainder', 'rate_bp'];
const roundingOwners = ['platform', 'partner', 'provider'];
const parties = ['platform', 'partner', 'provider'];
const allocations = ['platform', 'partner', 'provider', 'proportional'];

function err(r) {
  const msg = (r && (r.msg || r.code)) || '操作失败';
  const code = (r && r.msg && r.code) ? ' [' + r.code + ']' : '';
  ElMessage.error(msg + code);
}
function fmt(ts) {
  if (ts === null || ts === undefined || ts === '') return '-';
  return new Date(Number(ts)).toLocaleString('zh-CN');
}
function fy(v) { return (Number(v || 0) / 100).toFixed(2); }
function amtText(v) { return (Number(v) || 0) + ' 分 / ' + fy(v) + ' 元'; }
function splitList(s) { return String(s || '').split(/[,，]/).map((x) => x.trim()).filter(Boolean); }
function effRange(row) {
  const from = row && row.effective_from != null ? fmt(row.effective_from) : '开始不限';
  const to = row && row.effective_to != null ? fmt(row.effective_to) : '长期';
  return from + ' ~ ' + to;
}
async function confirmBox(msg, title) {
  try {
    await ElMessageBox.confirm(msg, title, { type: 'warning', confirmButtonText: '确认', cancelButtonText: '取消' });
    return true;
  } catch (e) { return false; }
}
async function askReason(title, required) {
  try {
    const opts = { confirmButtonText: '确认', cancelButtonText: '取消' };
    if (required) {
      opts.inputValidator = (v) => {
        const s = String(v || '').trim();
        return (s.length >= 2 && s.length <= 200) ? true : '请填写 2~200 字';
      };
    }
    const { value } = await ElMessageBox.prompt(title + (required ? '，请填写原因(2~200 字)' : '，可填写原因'), title, opts);
    return value == null ? '' : value;
  } catch (e) { return null; }
}

// ── 结算规则 ──
const ruleQuery = reactive({ region_id: '', org_id: '' });
const rules = ref([]);
const rulesMeta = ref(null);
const ruleForm = reactive({
  rule_name: '', platform_fee_rate_bp: 1000, partner_share_rate_bp: 0, provider_share_mode: 'remainder',
  provider_rate_bp: 0, share_base: 'gmv', settlement_cycle_type: 'month', cycle_day: 1, fee_base: 'gmv',
  rounding_mode: 'provider', tax_rate_bp: 0, tax_bearer: 'platform', invoice_issuer: 'platform',
  invoice_type: 'none', refund_offset_policy: 'proportional', cancel_penalty_policy: 'none',
  penalty_allocation: 'platform', effective_from: '', effective_to: '', contract_ref: ''
});
async function loadRules() {
  const region_id = ruleQuery.region_id.trim();
  const org_id = ruleQuery.org_id.trim();
  if (!region_id) { ElMessage.warning('请填写 region_id'); return; }
  busy.value = true;
  try {
    const payload = { region_id };
    if (org_id) payload.org_id = org_id;
    const r = await call('settlement_rule_get', payload);
    if (r.ok) { rules.value = r.data.list || []; rulesMeta.value = r.data; } else err(r);
  } finally { busy.value = false; }
}
function fillRule(row) {
  ruleQuery.region_id = row.region_id || ruleQuery.region_id;
  ruleQuery.org_id = row.org_id || '';
  Object.assign(ruleForm, {
    rule_name: row.rule_name || '',
    platform_fee_rate_bp: Number(row.platform_fee_rate_bp) || 0,
    partner_share_rate_bp: Number(row.partner_share_rate_bp) || 0,
    provider_share_mode: row.provider_share_mode || 'remainder',
    provider_rate_bp: Number(row.provider_rate_bp) || 0,
    share_base: row.share_base || 'gmv',
    settlement_cycle_type: row.settlement_cycle_type || 'month',
    cycle_day: Number(row.cycle_day) || 1,
    fee_base: row.fee_base || 'gmv',
    rounding_mode: row.rounding_mode || 'provider',
    tax_rate_bp: Number(row.tax_rate_bp) || 0,
    tax_bearer: row.tax_bearer || 'platform',
    invoice_issuer: row.invoice_issuer || 'platform',
    invoice_type: row.invoice_type || 'none',
    refund_offset_policy: row.refund_offset_policy || 'proportional',
    cancel_penalty_policy: row.cancel_penalty_policy || 'none',
    penalty_allocation: row.penalty_allocation || 'platform',
    effective_from: row.effective_from == null ? '' : Number(row.effective_from),
    effective_to: row.effective_to == null ? '' : Number(row.effective_to),
    contract_ref: row.contract_ref || ''
  });
  ElMessage.info('已载入 v' + row.version + ' 字段（保存将生成新草稿版本）');
}
async function saveRuleDraft() {
  const region_id = ruleQuery.region_id.trim();
  const org_id = ruleQuery.org_id.trim();
  if (!region_id || !org_id) { ElMessage.warning('region_id / org_id 必填（规则写入必须指定合作方）'); return; }
  const payload = { region_id, org_id };
  ['rule_name', 'provider_share_mode', 'share_base', 'settlement_cycle_type', 'fee_base', 'rounding_mode', 'tax_bearer', 'invoice_issuer', 'invoice_type', 'refund_offset_policy', 'cancel_penalty_policy', 'penalty_allocation', 'contract_ref']
    .forEach((k) => { payload[k] = String(ruleForm[k] == null ? '' : ruleForm[k]).trim(); });
  ['platform_fee_rate_bp', 'partner_share_rate_bp', 'provider_rate_bp', 'cycle_day', 'tax_rate_bp']
    .forEach((k) => { const v = ruleForm[k]; payload[k] = (v === '' || v == null) ? 0 : Number(v); });
  payload.effective_from = (ruleForm.effective_from === '' || ruleForm.effective_from == null) ? null : Number(ruleForm.effective_from);
  payload.effective_to = (ruleForm.effective_to === '' || ruleForm.effective_to == null) ? null : Number(ruleForm.effective_to);
  busy.value = true;
  try {
    const r = await call('settlement_rule_set', payload);
    if (r.ok) {
      const rule = r.data.rule || {};
      ElMessage.success('已保存草稿：' + (rule.rule_id || '') + ' v' + (rule.version || '') + '（draft，待发布）');
      await loadRules();
    } else err(r);
  } finally { busy.value = false; }
}
async function publishRule(row) {
  const okc = await confirmBox('确认发布规则 ' + row.rule_id + ' v' + row.version + '？发布后旧 active 版本自动归档，立即生效于后续生成的对账单快照。', '发布结算规则');
  if (!okc) return;
  busy.value = true;
  try {
    const r = await call('settlement_rule_publish', { region_id: row.region_id, org_id: row.org_id, version: row.version, rule_id: row.rule_id });
    if (r.ok) {
      ElMessage.success('已发布 v' + r.data.version + '（status=' + r.data.status + '，归档旧版本：' + ((r.data.archived_versions || []).join(',') || '无') + '）');
      await loadRules();
    } else err(r);
  } finally { busy.value = false; }
}
async function rollbackRule(row) {
  const okc = await confirmBox('确认回滚到 v' + row.version + '？将基于该版本字段生成新的 active 版本并归档当前 active 版本（不改历史）。', '回滚结算规则');
  if (!okc) return;
  busy.value = true;
  try {
    const r = await call('settlement_rule_rollback', { region_id: row.region_id, org_id: row.org_id, to_version: row.version, rule_id: row.rule_id });
    if (r.ok) {
      ElMessage.success('已回滚：新版本 v' + r.data.version + '（基于 v' + r.data.rolled_back_from + '）');
      await loadRules();
    } else err(r);
  } finally { busy.value = false; }
}

// ── 虚拟台账 ──
const lf = reactive({ region_id: '', org_id: '', order_id: '', biz_type: '', status: '', size: 20 });
const ledgerList = ref([]);
const ledgerTotal = ref(0);
const ledgerPage = ref(1);
const ledgerHasMore = ref(false);
const ledgerMeta = ref(null);
async function loadLedger(page) {
  if (page) ledgerPage.value = page;
  busy.value = true;
  try {
    const payload = { page: ledgerPage.value, size: Number(lf.size) || 20 };
    ['region_id', 'org_id', 'order_id', 'biz_type', 'status'].forEach((k) => {
      const v = String(lf[k] == null ? '' : lf[k]).trim();
      if (v) payload[k] = v;
    });
    const r = await call('ledger_list', payload);
    if (r.ok) {
      ledgerList.value = r.data.list || [];
      ledgerTotal.value = r.data.total || 0;
      ledgerPage.value = r.data.page || ledgerPage.value;
      ledgerHasMore.value = r.data.has_more === true;
      ledgerMeta.value = r.data;
    } else err(r);
  } finally { busy.value = false; }
}

// ── 对账单 ──
function monthRange() {
  const now = new Date();
  return {
    start: new Date(now.getFullYear(), now.getMonth(), 1).getTime(),
    end: new Date(now.getFullYear(), now.getMonth() + 1, 1).getTime()
  };
}
const initRange = monthRange();
const genForm = reactive({
  statement_type: 'platform', region_id: '', org_id: '', period_type: 'month',
  period_start: initRange.start, period_end: initRange.end
});
const lastGen = ref(null);
const sf = reactive({ region_id: '', org_id: '', statement_type: '', status: '' });
const statements = ref([]);
const stTotal = ref(0);
const stPage = ref(1);
const stHasMore = ref(false);
const stMeta = ref(null);
const detail = ref(null);

function stTagType(s) {
  if (s === 'disputed') return 'warning';
  if (s === 'confirmed' || s === 'paid_simulated' || s === 'paid') return 'success';
  return 'info';
}
function canConfirm(st) { return st === 'draft' || st === 'disputed'; }
function canDispute(st) { return st === 'draft' || st === 'confirmed'; }
function canSimPay(st) { return st === 'confirmed'; }
function canClose(st) { return st === 'paid_simulated' || st === 'paid'; }

async function generateStatement() {
  const region_id = genForm.region_id.trim();
  const org_id = genForm.org_id.trim();
  if (!region_id || !org_id) { ElMessage.warning('region_id / org_id 必填'); return; }
  const payload = {
    statement_type: genForm.statement_type, region_id, org_id, period_type: genForm.period_type,
    period_start: Number(genForm.period_start), period_end: Number(genForm.period_end)
  };
  busy.value = true;
  try {
    const r = await call('statement_generate_async', payload);
    if (r.ok) {
      lastGen.value = r.data;
      const st = r.data.statement || {};
      ElMessage.success('对账单已生成：' + (st.statement_id || '') + '（入账 ' + (r.data.posted || 0) + ' 条 / 跳过 ' + (r.data.skipped || 0) + ' / 差异入队 ' + (r.data.queued_diffs || 0) + '）');
      sf.region_id = region_id; sf.org_id = org_id;
      await loadStatements(1);
      if (st.statement_id) await openStatement(st.statement_id);
    } else err(r);
  } finally { busy.value = false; }
}
async function loadStatements(page) {
  if (page) stPage.value = page;
  busy.value = true;
  try {
    const payload = { page: stPage.value, size: 15 };
    ['region_id', 'org_id', 'statement_type', 'status'].forEach((k) => {
      const v = String(sf[k] == null ? '' : sf[k]).trim();
      if (v) payload[k] = v;
    });
    const r = await call('statement_list', payload);
    if (r.ok) {
      statements.value = r.data.list || [];
      stTotal.value = r.data.total || 0;
      stPage.value = r.data.page || stPage.value;
      stHasMore.value = r.data.has_more === true;
      stMeta.value = r.data;
    } else err(r);
  } finally { busy.value = false; }
}
async function openStatement(id) {
  const sid = String(id || '').trim();
  if (!sid) { ElMessage.warning('缺少 statement_id'); return; }
  busy.value = true;
  try {
    const r = await call('statement_get', { statement_id: sid });
    if (r.ok) detail.value = r.data; else err(r);
  } finally { busy.value = false; }
}
async function afterStatementChange(id) {
  await loadStatements();
  if (detail.value && detail.value.statement && detail.value.statement.statement_id === id) await openStatement(id);
  if (adjLookupMeta.value && adjLookupMeta.value.statement_id === id) await loadStatementAdjustments();
}
async function pollStatement(id) {
  busy.value = true;
  try {
    const r = await call('statement_poll', { statement_id: id });
    if (r.ok) {
      ElMessage.success('轮询结果：status=' + r.data.status + ' / gen_status=' + (r.data.gen_status || '-') + ' / 应付 ' + fy(r.data.payable_fen) + ' 元');
    } else err(r);
  } finally { busy.value = false; }
}
async function confirmStatement(id) {
  const okc = await confirmBox('确认对账单 ' + id + '？将强制校验台账汇总与对账单平衡，不平衡将拒绝确认。', '确认对账单');
  if (!okc) return;
  busy.value = true;
  try {
    const r = await call('statement_confirm', { statement_id: id });
    if (r.ok) {
      ElMessage.success('对账单已确认（balanced=' + r.data.balanced + '，应付 ' + fy(r.data.payable_fen) + ' 元）');
      await afterStatementChange(id);
    } else err(r);
  } finally { busy.value = false; }
}
async function disputeStatement(id) {
  const reason = await askReason('发起对账争议', true);
  if (reason == null) return;
  busy.value = true;
  try {
    const r = await call('statement_dispute', { statement_id: id, reason });
    if (r.ok) { ElMessage.success('对账单已标记争议'); await afterStatementChange(id); } else err(r);
  } finally { busy.value = false; }
}
async function simulatePayStatement(id) {
  const okc = await confirmBox('确认为对账单 ' + id + ' 执行演练支付？仅 confirmed 状态可操作，将生成模拟凭证 paid_ref（非真实付款）。', '演练支付（模拟）');
  if (!okc) return;
  busy.value = true;
  try {
    const r = await call('statement_simulate_pay', { statement_id: id });
    if (r.ok) {
      ElMessage.success('演练支付完成：paid_ref=' + r.data.paid_ref + '，状态=' + r.data.status);
      await afterStatementChange(id);
    } else err(r);
  } finally { busy.value = false; }
}
async function closeStatement(id) {
  const okc = await confirmBox('确认关闭对账单 ' + id + '？closed 为终态，不可重算/新增调整单。', '关闭对账单');
  if (!okc) return;
  busy.value = true;
  try {
    const r = await call('statement_close', { statement_id: id });
    if (r.ok) { ElMessage.success('对账单已关闭'); await afterStatementChange(id); } else err(r);
  } finally { busy.value = false; }
}

// ── 调整单 ──
const adjForm = reactive({ statement_id: '', amount_fen: 0, reason: '', evidence_file_ids: '' });
const adjReview = reactive({ adj_id: '', decision: 'approve', note: '' });
const adjLookup = reactive({ statement_id: '' });
const adjLookupMeta = ref(null);
const adjRows = ref([]);

async function requestAdjustment() {
  const statement_id = adjForm.statement_id.trim();
  if (!statement_id) { ElMessage.warning('请填写对账单号 statement_id'); return; }
  const amount = Number(adjForm.amount_fen);
  if (!Number.isInteger(amount) || amount === 0 || Math.abs(amount) > 100000000) {
    ElMessage.warning('amount_fen 须为非零整数（分），绝对值 ≤ 100000000'); return;
  }
  const reason = adjForm.reason.trim();
  if (!reason || reason.length > 200) { ElMessage.warning('reason 必填且 ≤200 字'); return; }
  busy.value = true;
  try {
    const r = await call('adjustment_request', {
      statement_id, amount_fen: amount, reason, evidence_file_ids: splitList(adjForm.evidence_file_ids)
    });
    if (r.ok) {
      ElMessage.success('调整单已提交：' + r.data.adj_id + '（maker=' + (r.data.maker || '-') + '，对账单转 ' + (r.data.statement_status || 'disputed') + '）');
      adjReview.adj_id = r.data.adj_id;
      adjLookup.statement_id = statement_id;
      await loadStatements();
      if (detail.value && detail.value.statement && detail.value.statement.statement_id === statement_id) await openStatement(statement_id);
      await loadStatementAdjustments();
    } else err(r);
  } finally { busy.value = false; }
}
async function submitAdjReview() {
  const adj_id = adjReview.adj_id.trim();
  if (!adj_id) { ElMessage.warning('请填写调整单号 adj_id'); return; }
  const okc = await confirmBox('确认对调整单 ' + adj_id + ' 执行「' + adjReview.decision + '」复核？复核人须为当前登录账号且不能与发起人相同。', '复核调整单');
  if (!okc) return;
  busy.value = true;
  try {
    const r = await call('adjustment_approve', { adj_id, decision: adjReview.decision, note: adjReview.note.trim() });
    if (r.ok) {
      ElMessage.success('复核完成：' + r.data.status + '（adjustment_fen=' + r.data.adjustment_fen + '，payable_fen=' + r.data.payable_fen + '，checker=' + (r.data.checker || '-') + '）');
      await loadStatements();
      if (adjLookupMeta.value && adjLookupMeta.value.statement_id === r.data.statement_id) await loadStatementAdjustments();
      if (detail.value && detail.value.statement && r.data.statement_id === detail.value.statement.statement_id) await openStatement(r.data.statement_id);
    } else err(r);
  } finally { busy.value = false; }
}
async function loadStatementAdjustments() {
  const statement_id = adjLookup.statement_id.trim();
  if (!statement_id) { ElMessage.warning('请填写对账单号 statement_id'); return; }
  busy.value = true;
  try {
    const r = await call('statement_get', { statement_id });
    if (r.ok) { adjLookupMeta.value = r.data.statement || null; adjRows.value = r.data.adjustments || []; } else err(r);
  } finally { busy.value = false; }
}
async function decideAdjustment(adj, decision) {
  let note = '';
  if (decision === 'reject') {
    const n = await askReason('驳回调整单', true);
    if (n == null) return;
    note = n;
  } else {
    const okc = await confirmBox('确认通过调整单 ' + adj.adj_id + '（' + fy(adj.amount_fen) + ' 元）？通过后对账单保持 disputed，需再次确认。', '复核通过');
    if (!okc) return;
  }
  busy.value = true;
  try {
    const r = await call('adjustment_approve', { adj_id: adj.adj_id, decision, note });
    if (r.ok) {
      ElMessage.success('复核结果：' + r.data.status + '，对账单应付更新为 ' + fy(r.data.payable_fen) + ' 元');
      await loadStatements();
      if (detail.value && detail.value.statement && detail.value.statement.statement_id === r.data.statement_id) await openStatement(r.data.statement_id);
      if (adjLookupMeta.value && adjLookupMeta.value.statement_id === r.data.statement_id) await loadStatementAdjustments();
    } else err(r);
  } finally { busy.value = false; }
}

// ── 全流程演示导航 ──
function goTab(t) { tab.value = t; }
function goExport() { router.push({ path: '/region-ops', query: { tab: 'export' } }); }

onMounted(() => { loadLedger(1); loadStatements(1); });
</script>

<style scoped>
:deep(.el-form-item) { margin-bottom: 8px; }
</style>
