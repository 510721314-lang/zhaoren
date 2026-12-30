# 健康时空（个人健康档案管理）数据模型与安全规则设计稿

| 项 | 内容 |
|---|---|
| 版本/状态 | v0.1 / **设计稿·未实施** |
| 日期 | 2026-12-29 |
| 依据 | [personal-health-archive-design.md](file:///c:/zhaoren/docs/jiankang/personal-health-archive-design.md) v0.2 §5（已收敛为指针）；[personal-health-archive-decisions.md](file:///c:/zhaoren/docs/jiankang/personal-health-archive-decisions.md) v0.1（D-02/D-07 默认假设）；`cloudfunctions/init-db/index.js` 实测（39 集合）；v6.4 手册 §17/§22/§23（`docs/CMS/健康及生活养生资讯CMS_技术开发设计运维手册_v6.4.md`） |
| 阶段边界 | 仅设计；**不修改 `init-db`、不创建集合/索引、不改安全规则、不写数据库/云存储**；下文全部集合/索引均标「设计拟增（未落地）」 |
| 评审记录 | 已 T-9 双专家终审（整改记录见 [review-report.md](file:///c:/zhaoren/docs/jiankang/personal-health-archive-review-report.md)） |

## 1. 范围与基线

- 现有基线（实测）：`cloudfunctions/init-db/index.js` `COLLECTIONS` 声明 32 个 + 运行时 7 个 = **39 集合**；本设计**不改现有任何集合**。
- 命名/冲突核验（2026-12-30）：现有 39 集合与 `INDEXES` 均无 `health_*` 前缀；本设计 11 个拟增集合、索引名与现有集合/索引无重名冲突。
- 本设计**设计拟增 11 个集合（未落地）**：`health_profile`、`health_consent`、`health_document`、`health_recognition_task`、`health_metric`、`health_chat_session`、`health_chat_message`、`health_ticket`、`health_audit_log`、`health_export_job`（P3 可选）、`health_config`。
- 统一命名：正式模块名「健康时空」；集合统一 `health_*` 前缀；字段风格沿用项目既有 `openid` / `created_at` / `updated_at` / `_id`（字符串 ID）约定。
- 安全总则：全部 `health_*` 集合对客户端**全私有**（`{"read": false, "write": false}`）；读写只经云函数（管理员权限）并做本人/角色校验；日志与审计不落健康原文/数值（T-6 细化）。
- 与 v6.4 健康域关系按 D-02 默认假设「统一健康域」处理，收敛映射见 §8。

## 2. 集合总览（设计拟增，未落地）

| # | 集合 | 用途 | 主要写入方（拟） | 状态 |
|---|---|---|---|---|
| 1 | `health_profile` | 用户健康时空账户与个人资料（昵称、脱敏手机号、病史/过敏密文） | `health-action` | 设计拟增（未落地） |
| 2 | `health_consent` | 授权版本与留证（追加式、不覆盖） | `health-action` | 设计拟增（未落地） |
| 3 | `health_document` | 健康资料主表（原件 + 结构化数据 + 版本） | `health-action` / `health-worker` | 设计拟增（未落地） |
| 4 | `health_recognition_task` | 异步识别任务与重试记录 | `health-action` / `health-worker` | 设计拟增（未落地） |
| 5 | `health_metric` | 日常监测记录（血压/体重/血糖） | `health-action` | 设计拟增（未落地） |
| 6 | `health_chat_session` | 知安会话（通用问答 / 当次照片解读） | `health-action` / `health-worker` | 设计拟增（未落地） |
| 7 | `health_chat_message` | 知安消息、参考来源、风险分级、反馈 | `health-action` / `health-worker` | 设计拟增（未落地） |
| 8 | `health_ticket` | 用户反馈与安全告警工单 | `health-action` / `health-admin` | 设计拟增（未落地） |
| 9 | `health_audit_log` | 操作审计（后台 + C 端/系统关键动作；只追加、无健康原文） | `health-admin` / `health-action` / `health-worker` | 设计拟增（未落地） |
| 10 | `health_export_job` | 数据导出任务（P3 可选） | `health-action` / `health-timer` | 设计拟增（未落地，P3） |
| 11 | `health_config` | 健康域运行参数单一源（`doc('global')`） | `health-admin` | 设计拟增（未落地） |

## 3. 字段字典（设计稿；实施时以代码与 `init-db` 台账为准）

### 3.1 `health_profile`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `_id` | string | 是 | 主键 |
| `openid` | string | 是 | 微信用户 openid（唯一） |
| `nickname` | string | 否 | 昵称 |
| `phone_enc` | string | 否 | 手机号密文（AES-256-GCM） |
| `phone_mask` | string | 否 | 脱敏展示值（如 `138****0826`） |
| `phone_hash` | string | 否 | 手机号确定性 HMAC（检索用，不存明文；默认假设） |
| `age_verified` | boolean | 是 | 是否已确认年满 18 周岁（服务端校验结果） |
| `medical_history_enc` | string | 否 | 本人补充病史密文 |
| `allergy_enc` | string | 否 | 过敏信息密文 |
| `status` | string | 是 | `active` / `frozen` / `deleted`（`frozen` 时 C 端请求返回 `FORBIDDEN`，见 T-4 §3.3） |
| `last_active_at` | number | 否 | 最近活跃时间（后台脱敏列表「最近活跃」数据源） |
| `client_request_id` | string | 否 | 首登/更新幂等键（T-4 §3.4） |
| `created_at` / `updated_at` | number | 是 | 服务端时间戳（毫秒） |

### 3.2 `health_consent`（追加式，不可覆盖）

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `_id` | string | 是 | 主键 |
| `openid` | string | 是 | 用户 |
| `scope` | string | 是 | `account`（账号/协议） / `record`（建档处理医疗资料） / `photo_session`（当次照片解读） |
| `version` | string | 是 | 协议/授权书版本号 |
| `granted` | boolean | 是 | 本次是否为授权（true 授权 / false 撤回记录） |
| `granted_at` / `revoked_at` | number | 否 | 授权/撤回时间 |
| `session_id` | string | 否 | `photo_session` 关联的会话 ID |
| `source` / `device` / `ip_hash` / `evidence_note` | string | 否 | 最小化留证（不存明文 IP/凭据） |
| `client_request_id` | string | 否 | 幂等键（T-4 §3.4） |

### 3.3 `health_document`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `_id` | string | 是 | 主键 |
| `openid` | string | 是 | 归属用户 |
| `type` | string | 是 | `lab_report` / `medical_record` / `physical_exam` / `imaging_report` / `prescription_other` / `other`（默认假设 D-11） |
| `title` / `institution` | string | 否 | 资料名称 / 医疗机构 |
| `doc_date` | string | 否 | 业务日期 `YYYY-MM-DD` |
| `date_unknown` | boolean | 否 | 日期未知标记 |
| `status` | string | 是 | `draft` / `pending_review` / `archived` / `deleted`（状态机流转以 T-4 为准） |
| `version` | number | 是 | 当前版本号，从 1 起 |
| `source_version` | number | 否 | 来源版本号（编辑后保留） |
| `original_files` | array | 是 | `[{fileID, page_no, mime, size, sha256?}]`（按页只读原件，私有存储） |
| `structured_data` | object | 否 | 按类型的结构化内容（见 §3.1 模板） |
| `draft_by_type` | object | 否 | 类型切换时的多类型草稿（key=type） |
| `versions` | array | 否 | 历史版本快照（`[{version, source_version, structured_data, saved_at}]`；U-06：P0 仅展示当前版本与来源版本号，历史列表 P1 只读开放） |
| `client_request_id` | string | 否 | 最近一次写操作幂等键（T-4 §3.4） |
| `low_confidence_fields` | array | 否 | 低置信字段路径/页码提示 |
| `task_id` | string | 否 | 来源识别任务 ID |
| `source` | string | 是 | `manual`（手动整理）/ `recognition`（识别）/ `photo_save`（知安保存） |
| `created_at` / `updated_at` / `archived_at` / `deleted_at` / `delete_expire_at` | number | 否 | 时间戳；`delete_expire_at` 为保留期到期清理时间 |

**资料类型字段模板（默认假设，D-11/U-01）**

| 类型 | `structured_data` 结构 | 状态 |
|---|---|---|
| `lab_report` 检验报告 | `{ items: [{ name, value, unit, ref_range, flag, unknown }] }`（原型实测字段；`unknown=true` 表示无法辨认保存为未知） | 已锁定 |
| `medical_record` 病历 | `{ dept, chief_complaint, present_illness, diagnosis, treatment_advice }` | 最小集，标【待产品确认】 |
| `physical_exam` 体检报告 | `{ summary, abnormal_items: [{ name, value, unit, ref_range, flag }] }` | 最小集，标【待产品确认】 |
| `imaging_report` / `prescription_other` / `other` | 通用字段 + 备注/原文说明（占位，D-11 迭代） | 待补（U-02） |

### 3.4 `health_recognition_task`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `_id` | string | 是 | 主键 |
| `task_no` | string | 是 | 展示编号（如 T2318，唯一） |
| `openid` | string | 是 | 归属用户 |
| `document_id` | string | 是 | 关联 `health_document._id` |
| `idempotency_key` | string | 是 | 幂等键（`openid + client_request_id`，同人唯一） |
| `status` | string | 是 | `queued` / `processing` / `pending_review` / `failed` / `archived` / `cancelled`（以 T-4 状态机为准） |
| `pages` | number | 是 | 原件页数（1..10） |
| `model` / `duration_ms` | string/number | 否 | 模型版本 / 耗时 |
| `error_code` / `error_msg` | string | 否 | 失败原因（脱敏） |
| `retry_count` / `attempts` | number/array | 否 | 重试次数与每次尝试记录（`{at, model, duration_ms, ok, error_code}`） |
| `created_at` / `updated_at` / `finished_at` | number | 否 | 时间戳 |

### 3.5 `health_metric`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `_id` | string | 是 | 主键 |
| `openid` | string | 是 | 归属用户 |
| `type` | string | 是 | `bp` / `weight` / `glucose` |
| `systolic` / `diastolic` | number | 否 | 血压双值（mmHg，`bp` 必填） |
| `value` / `unit` | number/string | 否 | 体重 kg / 血糖 mmol/L（`weight`/`glucose` 必填） |
| `scene` | string | 否 | 血糖测量场景：`fasting`/`before_meal`/`after_meal`/`bedtime`/`random`/`unknown`（默认假设 U-03） |
| `measured_at` | number | 是 | 测量时间 |
| `source` | string | 是 | `manual`（本期仅 manual；`device` 预留） |
| `note` | string | 否 | 备注 |
| `client_request_id` | string | 否 | 写操作幂等键（T-4 §3.4） |
| `created_at` / `updated_at` / `deleted_at` | number | 否 | 时间戳 |

### 3.6 `health_chat_session` / `health_chat_message`

| 集合 | 字段 |
|---|---|
| `health_chat_session` | `_id`、`openid`、`mode`（`general`/`photo_read`）、`risk_level`（`low`/`medium`/`high`/`emergency`）、`photo_file_ids[]`、`photo_saved`（bool）、`photo_consent_id`、`created_at`、`updated_at`、`closed_at` |
| `health_chat_message` | `_id`、`session_id`、`openid`、`role`（`user`/`assistant`）、`content`、`refs[]`（`{title, source, url?, published_at?}`，默认假设 U-12）、`is_sample_label`（bool，AI 标识）、`risk_level`、`feedback`（可空/对象）、`created_at` |

### 3.7 `health_ticket` / `health_audit_log` / `health_export_job` / `health_config`

| 集合 | 字段 |
|---|---|
| `health_ticket` | `_id`、`ticket_no`（展示号 F/Q，唯一）、`openid`、`kind`（`user_feedback`/`safety_alert`）、`category`、`description`、`priority`、`status`（`pending`/`processing`/`replied`/`closed`，以 T-4 为准）、`assignee`、`replies[]`、`timeline[]`、`replied_at`、`client_request_id`、`created_at`、`updated_at`、`closed_at` |
| `health_audit_log` | `_id`、`event_no`（展示号 A，唯一）、`actor_type`（`admin`/`user`/`system`）、`operator_id`、`operator_name`、`operator_role`、`openid`（C 端/系统事件主体，可空）、`action`、`target_type`、`target_id`、`result`、`detail_redacted`（脱敏摘要，**不存健康原文/数值**）、`created_at` |
| `health_export_job` | `_id`、`openid`、`status`、`file_id`、`expire_at`、`created_at`（P3，默认不实施） |
| `health_config` | `_id: 'global'`；`upload_max_files`（默认 10）、`upload_max_bytes`（默认 20MB）、`retention_days`（默认 30，待法务 D-07）、`photo_retention_hours`（默认 24）、`ticket_retention_days`（默认 180）、`audit_retention_days`（默认 180）、`export_expire_days`（默认 7）、`model_budget_daily`/`model_budget_monthly`、`daily_chat_limit`（默认 50）、`daily_photo_limit`（默认 20）、`risk_policy_version`、`consent_current_version`（同意当前版本源）、`updated_by`/`updated_at`；改配置须审计（T-6） |

## 4. 索引设计（设计稿；实施时登记 `init-db` 的 `INDEXES` 并 listIndexes 实证）

| 集合 | 索引名（拟） | 键 | 唯一 | 依据 |
|---|---|---|---|---|
| `health_profile` | `uk_openid` | `openid:1` | 是 | 一人一档 |
| `health_profile` | `idx_phone_hash` | `phone_hash:1` | 否 | 手机号检索（不存明文） |
| `health_consent` | `idx_openid_scope_version` | `openid:1, scope:1, version:1, granted_at:-1` | 否 | 查当前有效授权/版本 |
| `health_document` | `idx_openid_doc_date` | `openid:1, doc_date:-1` | 否 | 档案时间线倒序 |
| `health_document` | `idx_openid_type_status` | `openid:1, type:1, status:1` | 否 | 类型筛选/待校对 |
| `health_document` | `idx_openid_created` | `openid:1, created_at:-1` | 否 | 最近资料 |
| `health_recognition_task` | `uk_task_no` | `task_no:1` | 是 | 展示编号唯一 |
| `health_recognition_task` | `uk_idempotency` | `openid:1, idempotency_key:1` | 是 | 重复提交归并 |
| `health_recognition_task` | `idx_openid_created` | `openid:1, created_at:-1` | 否 | 任务列表 |
| `health_recognition_task` | `idx_status_created` | `status:1, created_at:1` | 否 | worker 扫描/巡检 |
| `health_metric` | `idx_openid_type_measured` | `openid:1, type:1, measured_at:-1` | 否 | 趋势/历史 |
| `health_metric` | `uk_openid_type_measured` | `openid:1, type:1, measured_at:1` | 是（默认假设，收敛 v6.4） | 同人同类型同时间幂等 |
| `health_chat_session` | `idx_openid_updated` | `openid:1, updated_at:-1` | 否 | 历史会话 |
| `health_chat_message` | `idx_session_created` | `session_id:1, created_at:1` | 否 | 会话消息 |
| `health_chat_message` | `idx_openid_created` | `openid:1, created_at:-1` | 否 | 我的历史 |
| `health_ticket` | `uk_ticket_no` | `ticket_no:1` | 是 | 工单展示号 |
| `health_ticket` | `idx_kind_status_created` | `kind:1, status:1, created_at:-1` | 否 | 后台工单列表 |
| `health_ticket` | `idx_openid_created` | `openid:1, created_at:-1` | 否 | 我的反馈 |
| `health_audit_log` | `idx_created` | `created_at:-1` | 否 | 审计列表 |
| `health_audit_log` | `idx_operator_created` | `operator_id:1, created_at:-1` | 否 | 按操作人查 |
| `health_audit_log` | `idx_target` | `target_type:1, target_id:1` | 否 | 按对象查 |

> 唯一索引只声明设计意图，线上是否建成须实施时 `listIndexes` 回读实证（core §7）。

## 5. 加密与密钥轮换（设计稿）

- 算法：AES-256-GCM（敏感字段：`phone_enc`、`medical_history_enc`、`allergy_enc`；如后续扩展身高/体重/诊断等同样加密）。
- 密钥：存云函数**环境变量**（如 `HEALTH_ENC_KEY_V1` / `HEALTH_ENC_KEY_V2`），**不进仓库、不进集合、不写 config.json**（v6.4 §22.4 基线）。
- 轮换：双版本并行——旧密钥读、新密钥写，回填新版本字段后再下线旧密钥；解密失败率 >0.1% 告警（v6.4 §22.3）。
- 展示：列表/后台只返回 `phone_mask` 与统计数字；日志/埋点/审计不输出健康数值、诊断、病史明文；`health_audit_log.detail_redacted` 仅脱敏摘要。
- 传输：仅 HTTPS/云函数调用；原件仅云函数签发短时效临时链接（默认 300s，可配置）。

## 6. 数据库/存储安全规则设计稿（本阶段不执行）

```jsonc
// 设计拟增（未落地）：全部 health_* 集合统一全私有，客户端直连一律拒绝
{ "read": false, "write": false }
```

- 云存储：原件目录私有（如 `health/<openid>/<document_id>/<uuid>.jpg`），禁止公开读/列举；下载/查看只经云函数校验 `openid` 归属后签发临时链接；文件名不可预测。
- 集合访问：全部经 `health-action` / `health-admin` / `health-worker` / `health-timer` 云函数（管理员 SDK 绕过规则），云函数内 `getWXContext().OPENID` 为身份源，禁止信任前端传 `openid`。
- 后台：默认不返回原件 URL、结构化健康值；仅 `phone_mask`、计数、状态、脱敏工单摘要；所有敏感操作写 `health_audit_log`。
- **本阶段不修改控制台/CLI 任何规则**；实施时须单独获批并按项目既有安全规则变更纪律执行。
- 验收映射（逐条落 T-7）：全私有/直连拒绝 → design §9.2 #3、T-7 §2 #3；后台默认脱敏 → #12；原件私有+临时链接 → #3/#7。

## 7. 保留期与级联删除（默认假设，D-07 待法务）

| 对象 | 删除方式 | 保留期（默认假设，可切换） | 级联/说明 |
|---|---|---|---|
| `health_document` + 原件文件 | 逻辑删（`status=deleted`）→ 保留期 → 物理删（DB + 云存储） | 30 天（待法务） | `delete_expire_at` 到期由 `health-timer` 清理；删除写审计 |
| `health_recognition_task` | 随资料逻辑删保留记录；到期物理删 | 30 天 | 保留重试/错误审计价值；不级联删用户其他资料 |
| `health_chat_message` / `health_chat_session` | 用户删除会话逻辑删 → 到期物理删；照片不保存时按短留存删 | 30 天（待法务） | 当次照片未选保存：按会话保留期（默认 24 小时，待 T-6）删除原图 |
| `health_metric` | 逻辑删 → 到期物理删 | 30 天 | 用户可单条删除 |
| `health_ticket` | 结单后保留 | 180 天（待法务） | 工单原文脱敏；审计日志更长 |
| `health_audit_log` | 只追加，不删 | ≥180 天（待法务） | 不含健康原文 |
| `health_export_job` / 导出文件 | 到期物理删 | 7 天（默认） | 仅本人下载 |
| 账号注销 | 级联清理全部 `health_*`（逻辑删→保留期→物理删） | D-12 待法务 | 注销入口 P3 实施 |

> 全部期限数字为默认假设，法务确认后改 `health_config.retention_days` 等配置并回写 T-6/T-10。

## 8. v6.4 健康域收敛映射（D-02 默认假设：统一健康域）

| v6.4 设计对象 | 处置结论 | 映射/说明 |
|---|---|---|
| `health_profiles`（一人一档） | **替代**为 `health_profile` | openid 同源；`consentVersion/consentAt/consentWithdrawnAt` 迁入追加式 `health_consent`；`birthYear/gender/heightCm` 纳入 `health_profile` 可选扩展字段（P2 体质子域使用）；`weightEnc`/`chronicTags`/`allergyTags` 对应密文字段与病史/过敏密文 |
| `health_records`（体重/血压/血糖/睡眠/步数/运动） | **替代**为 `health_metric` | type 映射：weight→weight、bp→bp、sugar→glucose；sleep/step/exercise 暂不纳入 P0（体质子域 P2 扩展 type）；(openid+type+measuredAt) 联合唯一沿用 |
| `constitution_results`（体质检测结果） | **保留复用**（不改造表名） | 属体质子域（BMI/九种体质），P0 不实施；P2 并入统一健康域，共享加密/同意/删除基线；问卷原始 answers 90 天物理删沿用 v6.4 §17.2 |
| `api-health-profile` / `api-health-constitution` / `api-health-admin` | **废弃**（设计不采用） | 由 `health-action` / `health-admin` / `health-worker` 替代；`consent`/`export`/`clear_all` 等 action 能力并入 `health-action`（T-4 定义） |
| `health_config` | **复用** | 统一为健康域运行参数单一源；预算、保留期、阈值、风险策略版本统一收口 |
| 加密/同意/删除/导出口径（§17.1/§22） | **复用** | AES-256-GCM + 环境变量密钥 + 双版本轮换；单独同意/可撤回/可删除/可导出；安全规则全 `{read:false,write:false}`；日志无明文 |
| 未成年人口径 | **按 D-12 默认假设统一** | 原型与 D-12 默认 18 岁以下硬拒绝建档（v6.4 原为 <14 拒绝、14–18 监护人文案）；如 T-10 改 D-12 则回写 T-6 |
| 读者端分包 `pages-v2/pkg-health-profile` | **废弃名称**，统一为 `pkgHealth` | 页面与入口以 [frontend-ia.md](file:///c:/zhaoren/docs/jiankang/personal-health-archive-frontend-ia.md) 为准 |
| 内容域联动（体质标签→资讯推荐） | **不纳入 P0** | P2 若启用须满足「非广告定向 + 可关闭」硬约束（v6.4 §17.5） |

## 9. 实施时须同步的台账/门禁（本阶段不做）

1. `cloudfunctions/init-db/index.js`：`COLLECTIONS` 追加 11 个集合、`INDEXES` 追加 §4 索引；同步 `scripts/check-collections-consistency.js` 相关集合清单。
2. `docs/DATA_MODEL.md` 同源机械数字（39→拟增后数字）与 `scripts/check-prd-drift.js` 口径同步。
3. 备份导出白名单（`admin-action` EXPORT_COLLECTIONS / 备份脚本集合清单）纳入新增集合；新增安全规则变更须单独授权。
4. 部署：云函数走 DevTools CLI 串行；密钥走云函数环境变量（禁止进仓库/`config.json`）。
5. 以上行动均**须另行立项与用户批准**，不在本设计任务范围。

## 10. 验收映射（对应 design §9.2）

| design §9.2 条目 | 本设计支撑点 |
|---|---|
| 1 未同意建档不落库 | `health_consent` + 云函数写前校验（T-4） |
| 2 单独同意版本留证/撤回拒绝 | `health_consent` 追加式 + `granted`/`revoked_at` |
| 3 直连集合/原件被拒 | §6 全私有规则 + 私有存储 + 临时链接 |
| 4 上传双校验/幂等归并 | `upload_max_files`/`upload_max_bytes` 配置 + `uk_idempotency` |
| 6 待校对不进行时间线/确认归档 | `health_document.status` + `archived_at` |
| 7 低置信/未知/草稿/版本不改原件 | `low_confidence_fields`/`draft_by_type`/`source_version`/`original_files` 只读 |
| 11 反馈工单闭环 | `health_ticket` + 状态机（T-4） |
| 12 后台脱敏 + 审计 | `phone_mask` + `health_audit_log` + 后台接口不返回原文 |
| 13 概览口径/费用 | `health_config` + 统计口径（design §12.2，T-5/T-7 校准） |
