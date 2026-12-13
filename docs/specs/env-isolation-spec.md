# dev/prod 环境隔离设计 spec（P3-60 阶段1 · 2026-12-10 定稿）

> **状态**：设计定稿；**阶段2 暂缓（2026-12-13 用户裁定——创建 dev 环境涉及计费/商务决策）**；阶段3 准备项 2/3/5 已落地（代码保留，默认行为仍 prod）。恢复条件=商务确认后创建 dev 环境并给出 `DEV_ENV_ID`。
> **背景**：P3-60——当前单一 CloudBase 环境 `cloud1-d9gkefwcp5c777088`，测试写操作（造数/清理/部署验证）直落生产数据。一期缓解=只读优先+写库四件套（confirm+范围白名单+单次上限+dry-run 预览）+回读纪律（见 tech-debt P3-60 行）。
> **目标**：测试/开发写操作全部走 dev 环境，prod 仅业务流量+只读运维。

## 1. 环境规划

| 项 | prod（现有） | dev（新建） |
|---|---|---|
| 环境 ID | `cloud1-d9gkefwcp5c777088` | 待创建（下称 `{{DEV_ENV_ID}}`，建议命名 `zhaoren-dev`） |
| 用途 | 线上业务 + 只读运维 | 全部测试/开发/造数/清理 |
| 创建方式 | 已存在 | **用户在 CloudBase 控制台创建**（阶段 2；涉及计费决策，AI 不代操作） |

**计费提示（阶段 2 前必读）**：dev 环境按用量计费（云函数/存储/调用次数）；若仅用于阶段性测试，可选按量付费并在闲置期销毁重建（init-db 可重建全部集合与 seed），避免包月闲置成本。

## 2. 前端环境切换（miniprogram 侧）

现状：`miniprogram/envList.js` 已是环境 ID 唯一来源（SSOT），`app.js` `wx.cloud.init({ env: CLOUD_ENV })`。

设计：**本地覆盖文件机制**（防误提交）：

```js
// envList.js（改造后）
let CLOUD_ENV = 'cloud1-d9gkefwcp5c777088'; // prod（默认, 唯一提交态）
try {
  // envList.local.js 不入库(.gitignore), 本地开发/测试时手动创建:
  //   module.exports = { CLOUD_ENV: '{{DEV_ENV_ID}}' };
  CLOUD_ENV = require('./envList.local.js').CLOUD_ENV;
} catch (e) { /* 无 local 覆盖 = prod */ }
module.exports = { CLOUD_ENV };
```

- `.gitignore` 增加 `miniprogram/envList.local.js`。
- **刻意不做的方案**：①运行期按 `envVersion` 自动切（体验版/开发版连 dev）——会破坏「体验版验 prod」的真机回归纪律；②构建期注入——增加构建链复杂度。本地覆盖文件最简且防误连 prod。
- 体验版/正式版**永远走 prod**（local 文件不会进上传包，因为 require 的 local 文件仅在开发者工具本机存在——上传前须删掉 local 或确认 tool 不打包本地缺失依赖：上传前删除 local 文件列入流程 4 检查项）。

## 3. 云函数双部署（21 个 + _shared）

- 部署通道：`wx-cloud-deploy` 技能（DevTools CLI）+ `scripts/tcb-exec.js`（findEnvId）均需支持 `--target dev|prod` 参数（阶段 3 改造，dev 默认从 `envList.js` 或命令行取 `{{DEV_ENV_ID}}`）。
- 部署顺序（dev 首建）：`init-db` → `user-login` → 核心链（order-create/order-action/order-timer/payment-mock/demand-*/home-action）→ 辅助（im-*/blog-action/partner-*/safety-report/evaluation-submit/notice 相关）→ 定时器（zz-warmup/order-timer 触发器）→ admin 组（admin-action/admin-web）。
- **双漂移防线**：沿用现有「部署后 SHA 回读」纪律，**双环境分别回读**（`tcb fn code download` 带各自 env-id），deploy-log 行注明双环境 SHA。
- **触发器配额⚠️**：prod 现有触发器约 112 次/24h（P0-3 曾触及）；dev 复制 order-timer/zz-warmup 触发器将**双倍消耗账户配额**。阶段 3 决策：dev 侧触发器降频（order-timer 5min→30min / warmup 关闭）或按需临时创建。**建环境前先在控制台核对当前触发器余量**。

## 4. 数据库与配置双份

- `init-db` 在 dev 跑全量（建索引+seed+`quick_check`）——索引清单以现行 `INDEX LEDGER`（51 条，`.tmp-tcb/index_ledger.json`）为准镜像到 dev。
- `admin_config` 双份：dev 独立集合，seed 后用**prod 导出→dev 导入**工具对齐（写 `scripts/config-clone.js`：prod 读→过滤敏感键→dev 写→逐键 diff 回执）。
- 唯一索引 6 个（uk_order_no/uk_pay_no/uk_account/uk_post_openid/uk_subject_qid/uk_openid_subject_chapter）在 dev 同样必须实测存在（`listIndexes` 引擎回执，禁代码扫描推断）。

## 5. admin-web 侧

- dev 环境 `admin-web` 云函数独立部署 → HTTP 访问服务地址不同 → 前端 `BASE_URL` 构建/运行时切换（现有 admin-web-frontend 的 BASE_URL 统一策略上加 `VITE_ENV_TARGET`）。
- dev 侧 admin_openids 白名单独立 seed（可只放测试身份）；admin_web_key 独立生成（与 prod 不同值）。

## 6. 测试纪律（dev 就绪后生效）

- 一切测试写操作（造数/清理/部署验证/seed/purge）走 dev；prod 侧仅保留只读回执类操作（fn detail/code download/nosql find）。
- 现行写库四件套+`_id` 点名软删纪律**继续适用于 dev**（dev 数据也要可解释可清理）。
- 真机回归仍连 prod（体验版永远 prod）；开发联调连 dev（开发者工具 + local 覆盖）。

## 7. 迁移步骤序（阶段 3 执行清单，逐步先说后做）

1. 用户创建 dev 环境（阶段 2）→ 回执 `{{DEV_ENV_ID}}`
2. `envList.js` 改造 + `.gitignore` + local 覆盖机制（3 行级改动）—— ✅ 2026-12-10 已落地
3. `scripts/tcb-exec.js` findEnvId 参数化（--target）—— ✅ 2026-12-13 已落地（dev 缺失 `DEV_ENV_ID` 即拒）
4. dev 全量部署 21 函数（分批，每批 SHA 双回读）+ init-db（索引 51 条镜像+seed）
5. admin_config 克隆（config-clone.js）+ admin-web 网关验证 —— ✅ 2026-12-13 脚本就绪（单向/敏感跳过/dry-run 默认/写入回读；待 dev 环境实跑）
6. dev 触发器降频创建 + 触发器配额复核
7. 演练：dev 造数→清理→回读 0；prod 只读基线 diff（前后无写变化）
8. 台账收口：tech-debt P3-60 移已闭环区（附 dev 环境回执）+ deploy-log/CHANGELOG

## 8. 风险清单

| 风险 | 缓解 |
|---|---|
| 双部署漂移（dev 旧版误判 prod 行为） | SHA 双回读纪律；deploy-log 双环境标注 |
| 触发器/用量配额双倍 | dev 触发器降频；建环境前核对余量；配额<1 万时禁并行部署（现行纪律沿用） |
| local 覆盖误入上传包 | 上传前检查项：确认 envList.local.js 不存在（流程 4 增加检查） |
| admin_config 双份配置漂移 | config-clone.js 逐键 diff；改动 prod 配置后同步 dev（或注明 dev 偏离） |
| dev 误连 prod 数据（克隆时写错向） | config-clone 只允许 prod→dev 单向；dev→prod 禁止（脚本硬编码方向） |
| dev 费用闲置 | 按量付费；闲置期销毁重建（init-db 可重建） |
