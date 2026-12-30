# 健康时空（个人健康档案管理）云函数接口与状态机契约

| 项 | 内容 |
|---|---|
| 版本/状态 | v0.1 / **设计稿·未实施**（T-4 产出，接口契约与状态机唯一权威源） |
| 日期 | 2026-12-29 |
| 依据 | [design.md](file:///c:/zhaoren/docs/jiankang/personal-health-archive-design.md) v0.2 §4/§6/§7/§9.2；[data-model.md](file:///c:/zhaoren/docs/jiankang/personal-health-archive-data-model.md) v0.1；[frontend-ia.md](file:///c:/zhaoren/docs/jiankang/personal-health-archive-frontend-ia.md) v0.1 §7；[decisions.md](file:///c:/zhaoren/docs/jiankang/personal-health-archive-decisions.md) v0.1（D-05 默认独立 `health-admin`、D-06 默认脱敏、D-04/D-07/D-12 待外部输入） |
| 阶段边界 | 仅设计；**不新增/修改云函数代码、不改网关路由、不建集合/索引、不部署**；云函数名/action 数均标「设计拟增（未落地）」 |
| 评审记录 | 已 T-9 双专家终审（整改记录见 [review-report.md](file:///c:/zhaoren/docs/jiankang/personal-health-archive-review-report.md)） |

## 1. 范围与硬约束

- 小程序端请求链沿用：`utils/cloud.js` → `app.cloudCall` → `wx.cloud.callFunction`；统一返回 `{ ok, code, msg, data }`；**写操作不重试、读操作重试、单次超时 12s**。
- 后台链路：`admin-web-frontend` → `admin-web` HTTP 网关（**CloudBase HTTP 3s 硬限**）→ `health-admin`（设计拟增，未落地）。**后台接口不得做长耗时同步处理**：识别/问答/导出等一律异步化，网关只做入队与状态查询。
- 身份源：C 端只认 `getWXContext().OPENID`（**禁止信任前端传 `openid`**）；后台只认 `admin-web` 会话 + `admin_accounts` RBAC，白名单来自云端配置。
- 全部 `health_*` 集合客户端直连全拒（`{read:false, write:false}`）；读写只经云函数。
- 所有写操作默认走「鉴权 → 授权（同意/18+）→ 校验 → 幂等 → 落库/审计 → 返回」链路；任一失败 fail-closed，不落健康数据。

## 2. 云函数总览（设计拟增 4 个，未落地）

| 云函数 | 调用方 | 职责 | 备注 |
|---|---|---|---|
| `health-action` | 小程序 | C 端全部读写 action（见 §4） | 直连 `callFunction`，12s 限 |
| `health-admin` | `admin-web` 网关 | 后台 5 页查询与写操作（见 §5、T-5） | D-05 默认独立 + 网关前缀路由（拟 `/health/*`）；复用心跳会话/RBAC/审计 |
| `health-worker` | 内部调用/入队触发 | OCR/多模态识别、知安问答、安全分级、引用整理、状态回写 | 不对外暴露；模型密钥走环境变量 |
| `health-timer` | 定时触发器 | 保留期到期物理删、会话照片清理、导出过期清理、超时任务巡检、统计预聚合（P2） | 游标分页 + 防重复触发（参考 `order-timer` 模式） |

> 备选分支（D-05 若改 B）：后台 action 并入现有 `admin-action`（当前实测 35 个 `action_*.js`），届时本文件 §5 的 action 清单迁移为 `admin-action` 白名单项，C 端/worker 契约不变。

## 3. 统一约定

### 3.1 返回结构

```jsonc
{ "ok": true, "code": "OK", "msg": "", "data": { } }
// 失败：{ "ok": false, "code": "CONSENT_REQUIRED", "msg": "请先同意健康档案服务协议", "data": null }
```

### 3.2 错误码（设计稿；实施时对齐项目既有错误码表）

| code | HTTP/语义 | 触发条件 |
|---|---|---|
| `OK` | 成功 | — |
| `INVALID_PARAM` | 参数错误 | 缺参/类型/范围/枚举非法（含日期晚于当前、指标越界） |
| `UNAUTHENTICATED` | 未登录 | 无 OPENID / 后台无有效会话 |
| `FORBIDDEN` | 无权限 | 非本人数据、角色不足、越权访问 |
| `AGE_RESTRICTED` | 年龄限制 | 未满 18 周岁或未完成年龄确认，拒绝建档 |
| `CONSENT_REQUIRED` | 缺少单独同意 | 写建档/资料前未授予 `record` 当前版本同意 |
| `PHOTO_CONSENT_REQUIRED` | 缺少当次照片授权 | 照片解读未授予 `photo_session` 同意 |
| `NOT_FOUND` | 不存在 | 资料/任务/工单不存在或已物理删 |
| `INVALID_STATE` | 非法流转 | 当前状态不允许该动作（如已归档再取消） |
| `TOO_MANY_FILES` | 文件数超限 | 上传 > `upload_max_files`（默认 10） |
| `FILE_TOO_LARGE` | 单文件超限 | 单张 > `upload_max_bytes`（默认 20MB） |
| `UNSUPPORTED_TYPE` | 文件类型不支持 | 不在 jpeg/png/heic 白名单 |
| `IDEMPOTENT_REPLAY` | 幂等命中 | 重复提交归并：直接返回原结果（`ok:true`，data 带 `replayed:true`） |
| `RATE_LIMITED` | 限流 | 超过单用户/单日次数，返回 `retry_after` |
| `BUDGET_EXCEEDED` | 预算熔断 | 达到日/月预算阈值，降级或拒绝 |
| `AI_UNAVAILABLE` | 模型降级 | 模型不可用，返回降级文案（不阻断档案查看/记录） |
| `INTERNAL_ERROR` | 服务异常 | 未预期异常（日志脱敏，不回传堆栈） |

### 3.3 鉴权与授权

- 本人校验：所有 C 端 action 以 `OPENID` 过滤 `openid` 字段，**不得由前端指定身份**；查不到或不属于本人统一返回 `NOT_FOUND`/`FORBIDDEN`（防枚举，默认 `NOT_FOUND`）。
- 建档/资料写操作前校验：`health_profile.age_verified === true` 且 `health_consent(scope=record, granted=true, version=当前版本)`；否则 `AGE_RESTRICTED`/`CONSENT_REQUIRED`。**首登年龄确认例外**：未建档时仅 `profile_save(age_confirm=true)` 可作为首登确认入口写入 `health_profile.age_verified=true`（唯一豁免入口），其余建档/资料写 action 一律先校验；`age_confirm` 缺失或 false 返回 `AGE_RESTRICTED`。
- 冻结用户：`health_profile.status === 'frozen'` 时 C 端请求统一返回 `FORBIDDEN`（msg：账号已冻结），不落库；后台解冻（`user_unfreeze`，写审计）后恢复。
- 照片解读：`photo_read_consent` 成功后才允许对应 `session_id` 的图片处理；未授权不得上传或调用模型。
- 撤回授权：`consent_save(granted=false)` 追加撤回记录后，后续建档/资料写操作立即 `CONSENT_REQUIRED`（已归档资料保留但可查看/删除，符合 T-6 口径）。
- 后台：`health-admin` 逐 action 校验 `admin-web` 会话 + 角色权限矩阵（T-5 §4）；敏感字段按 T-5 §5 脱敏白名单返回；写操作必写 `health_audit_log`。

### 3.4 幂等键

- 统一幂等键：`client_request_id`（客户端生成 UUID/雪花），服务端以 `openid + action + client_request_id` 归并（存储于任务/业务记录或幂等表；设计默认对写操作生效）。
- 上传/识别：`upload_confirm` 以 `openid + idempotency_key` 唯一（`uk_idempotency`），重复提交返回同一任务/资料。
- 归档、删除、反馈提交、工单结单、撤回授权：同一 `client_request_id` 重复调用返回首次结果并标 `replayed:true`，不重复写审计（审计仅记一次首执）。

## 4. `health-action` action 清单（C 端；设计拟增，未落地）

> 列：action｜入参（关键）｜出参（关键）｜幂等｜页面/用例映射（design §9.2 编号）

| # | action | 入参 | 出参 | 幂等/限制 | 页面/验收 |
|---|---|---|---|---|---|
| 1 | `profile_get` | — | `{age_verified, nickname, phone_mask, has_consent, current_consent_version, status}` | 读 | 首页/我的/登录；#1/#2 |
| 2 | `profile_save` | `{nickname?, phone_code?, medical_history?, allergy?, age_confirm?, client_request_id}` | `{profile 摘要（脱敏）}` | 幂等；手机号/病史加密存 `*_enc`；**首登唯一年龄确认入口**（`age_confirm=true` 写 `age_verified=true`，否则 `AGE_RESTRICTED`） | 登录/我的；#2 |
| 3 | `consent_get` | `{scope?}` | `{items:[{scope, version, granted, granted_at}]}` | 读 | 登录/我的；#2 |
| 4 | `consent_save` | `{scope, version, granted, client_request_id}` | `{consent 摘要}` | 幂等；只追加不覆盖 | 登录/我的/照片解读；#2/#9 |
| 5 | `upload_prepare` | `{file_count, total_size, ext[], client_request_id}` | `{allowed, max_files, max_bytes, upload_dir_hint?}` | 校验数量/大小/类型白名单；限流 | 上传；#4 |
| 6 | `upload_confirm` | `{idempotency_key, files:[{fileID,page_no,mime,size}], client_request_id}` | `{document_id, task_id, task_no, status}` | `uk_idempotency` 归并；双端校验；去 EXIF/文件头校验 | 上传/识别任务；#4 |
| 7 | `document_list` | `{keyword?, type?, date_from?, date_to?, cursor?, page_size≤20}` | `{items:[{_id,type,title,institution,doc_date,status,version,page_count,low_conf_count}], next_cursor}` | 只返回本人；**时间线仅 `archived`**；`pending_review`/`draft` 经 `task_list`/`review_get` 获取（不进时间线） | 首页；#6 |
| 8 | `document_detail` | `{document_id}` | `{document 全量（本人）, original_urls 短时效（≤300s）, pending_task?}` | 本人校验；不发永久 URL | 详情/核对；#3/#6 |
| 9 | `document_update` | `{document_id, patch（按 type 白名单字段）, client_request_id}` | `{version, source_version, updated_at}` | 幂等；version+1；不改原件 | 详情编辑；#7 |
| 10 | `document_delete` | `{document_id, client_request_id}` | `{deleted_at, delete_expire_at}` | 幂等；逻辑删→保留期→物理删（D-07） | 详情删除；#7 |
| 11 | `task_list` | `{cursor?, page_size≤20}` | `{items:[{_id,task_no,document_id,status,pages,error_code,created_at}], next_cursor}` | 本人 | 任务页/首页角标；#5/#6 |
| 12 | `task_retry` | `{task_id, client_request_id}` | `{task_id, status, retry_count}` | 仅 `failed` 且 `retry_count < 3`；幂等；非法流转 `INVALID_STATE` | 任务页；#5 |
| 13 | `task_cancel` | `{task_id, client_request_id}` | `{task_id, status}` | 可取消状态见 §6.1；幂等 | 任务页；#5 |
| 14 | `task_manual` | `{task_id, client_request_id}` | `{document_id, status}` | 仅 `failed`；创建/转 `draft`（`source=manual`），任务转 `cancelled` | 任务页；#5 |
| 15 | `review_get` | `{document_id}` | `{document（含原件页 URL）, low_confidence_fields, task}` | 本人；仅 `pending_review`/`draft` 可核对 | 核对页；#6/#7 |
| 16 | `review_save` | `{document_id, structured_data, type?, client_request_id}` | `{document 摘要, version}` | 幂等；类型切换存 `draft_by_type`；version+1 | 核对页；#7 |
| 17 | `review_archive` | `{document_id, confirm_read, confirm_accurate, client_request_id}` | `{status:"archived", archived_at}` | 幂等；双勾选必选；`pending_review` 或 `draft` → `archived`（草稿经 `review_get`/`review_save` 校对后归档） | 核对页；#6/#7 |
| 18 | `metric_list` | `{type, measured_from?, measured_to?}` | `{items:[...], trend（按 type 汇总）}` | 本人；按 `measured_at` 倒序 | 日常/监测；#10 |
| 19 | `metric_create` | `{type, value?, systolic?, diastolic?, scene?, measured_at, note?, client_request_id}` | `{metric}` | 幂等；范围校验（见 §4.1）；同人同类型同时间唯一 | 监测；#10 |
| 20 | `metric_update` | `{metric_id, patch, client_request_id}` | `{metric}` | 幂等；仅本人未删除；范围校验 | 监测；#10 |
| 21 | `metric_delete` | `{metric_id, client_request_id}` | `{deleted_at}` | 幂等；逻辑删 | 监测；#10 |
| 22 | `chat_history` | `{session_id?}` | `{sessions 摘要}` 或 `{messages:[...], refs, risk_level, is_sample_label}` | 本人 | 知安；#8 |
| 23 | `chat_send` | `{session_id?, message, client_request_id}` | `{session_id, message_id, status:"queued/answered", risk_level, reply?}` | 限流/预算熔断；异步返回或 worker 回写；模型不可用 `AI_UNAVAILABLE` 降级文案 | 知安；#8 |
| 24 | `chat_feedback` | `{message_id, feedback, client_request_id}` | `{ok}` | 幂等 | 知安；#8 |
| 25 | `photo_read_consent` | `{session_id?, consent_version, granted, client_request_id}` | `{session_id, consent_id, granted}` | 创建 `photo_session` 同意记录；未授权不得调模型 | 知安照片解读；#9 |
| 26 | `photo_read_save_result` | `{session_id, document_id?, save:boolean, client_request_id}` | `{saved, document_id?（save=true 时生成 draft）}` | 幂等；不保存则原图按短留存删（T-6/T-3） | 知安照片解读；#9 |
| 27 | `ticket_create` | `{category, description, client_request_id}` | `{ticket_no, ticket_id, status}` | 幂等；限流；`kind=user_feedback` | 我的/反馈；#11 |
| 28 | `ticket_list` | `{cursor?, page_size≤20}` | `{items:[{ticket_no,kind,category,status,replies,created_at}], next_cursor}` | 本人 | 我的/反馈；#11 |
| 29 | `export_request` | `{client_request_id?}` | `{job_id, status}` | 幂等；**P3 默认不实施**（默认假设） | P3；§7.1 用户权利 |
| 30 | `account_delete` | `{confirm_text, client_request_id}` | `{status, effective_at}` | 幂等；**P3 默认不实施**（D-12 待法务） | P3；§7.1 |

> `document_detail` 等返回的 `original_urls` 为云函数临时链接（默认 300s 过期）。

### 4.1 字段校验规则（默认假设）

| 项 | 规则 |
|---|---|
| 上传 | 图片白名单 `jpeg/png/heic`；数量 ≤10；单张 ≤20MB；服务端校验文件头与大小（不仅信前端）；图片去 EXIF 定位等元数据（T-6 要求） |
| 日期 | `doc_date` / `measured_at` 不得晚于当前时间；`doc_date` 可标 `date_unknown=true` |
| 病历/检验/体检字段 | 按 T-3 §3 模板；`unknown=true` 仅用于无法辨认的检验结果；`flag` 枚举见 T-1 |
| 血压 | `systolic`/`diastolic` 整数 mmHg，范围默认 `systolic 60–260`、`diastolic 40–160` 且 systolic > diastolic（默认假设，可配置） |
| 体重 | `value` kg 小数 1 位，范围默认 `2–400` |
| 血糖 | `value` mmol/L 小数 1 位，范围默认 `1–40`；`scene` 六值枚举（U-03）；`unknown` 默认 |
| 文本 | `nickname` ≤20 字；`note` ≤200 字；`description` ≤500 字；超长 `INVALID_PARAM` |

## 5. `health-admin` action 清单（概要；详见 T-5）

| # | action | 说明 |
|---|---|---|
| 1 | `overview_get` | 运营概览指标（口径见 design §12.2；k 匿名 n<5 不出数） |
| 2 | `user_list` | 用户列表（仅脱敏字段） |
| 3 | `user_freeze` / `user_unfreeze` | 冻结/解冻（写审计；理由必填） |
| 4 | `user_detail` | 用户脱敏详情（计数/状态；不返回健康原文/原件 URL） |
| 5 | `task_list` / `task_detail` | 识别任务列表/明细（脱敏） |
| 6 | `task_retry` | 后台重试（仅 failed，写审计） |
| 7 | `ticket_list` / `ticket_detail` | 工单列表/明细（脱敏摘要；原文展示按 T-5 §5 规则打码） |
| 8 | `ticket_assign` / `ticket_reply` / `ticket_close` | 分派/回复/结单（写审计；均幂等） |
| 9 | `audit_list` | 审计日志查询（按操作人/对象/时间） |
| 10 | `admin_list` / `admin_role_update` / `admin_disable` | 员工权限列表/变更/停用（系统管理员；写审计） |
| 11 | `config_get` / `config_update` | `health_config.global` 读取/修改（写审计） |

> 后台写操作全部 POST/等价写方法，统一经 `admin-web` 网关鉴权；每个 action 须在 `health-admin` 内二次校验角色与白名单（不依赖前端隐藏按钮）。
>
> 页面/验收映射（→ T-5 §11）：`overview_get` #1/#11；`user_list`/`user_detail` #2；`user_freeze`/`user_unfreeze` #4；`task_list`/`task_detail` #5；`task_retry` #5；`ticket_*` #6/#7；`audit_list` #8；`admin_list` #9/#13；`admin_role_update`/`admin_disable` #9；`config_get`/`config_update` #12。

## 6. 状态机（唯一定义源）

> 本章为健康时空识别任务/资料/工单/授权的**唯一状态定义源**；design §4.7、T-5、T-7 引用本章，冲突以本章为准。状态枚举值同步于 T-3 字段字典。

### 6.1 识别任务 `health_recognition_task.status`

| 状态 | 含义 | 允许动作 |
|---|---|---|
| `queued` | 已入队待处理 | worker 取走 → `processing`；用户 `task_cancel` → `cancelled` |
| `processing` | 识别中 | 成功 → `pending_review`；失败 → `failed`；用户 `task_cancel` → `cancelled`（取消后 worker 回写须幂等忽略） |
| `pending_review` | 待本人核对 | `review_archive` → `archived`；`task_cancel` → `cancelled`（草稿资料一并标记删除） |
| `failed` | 识别失败 | `task_retry`（`retry_count<3`）→ `queued`；`task_manual` → `cancelled`（生成/转手动 draft）；`task_cancel` → `cancelled` |
| `archived` | 已归档（终态） | 无（不可重试/取消） |
| `cancelled` | 已取消（终态） | 无 |

**非法流转一律 `INVALID_STATE`**（含重试超上限、对终态操作、跨状态提交）。重试上限默认 3 次（`retry_count` 每次 `failed→queued` +1，`attempts[]` 追加）。

### 6.2 健康资料 `health_document.status`

| 状态 | 含义 | 允许流转 |
|---|---|---|
| `draft` | 草稿（手动整理/知安保存/类型切换草稿不单独建状态） | 经 `review_get`/`review_save` 校对后 `review_archive` → `archived`（与 `pending_review` 同路径，双勾选必选）；删除 → `deleted` |
| `pending_review` | 待核对（**不出现在档案时间线**） | `review_archive` → `archived`；取消任务 → `deleted`；删除 → `deleted` |
| `archived` | 已归档（可在时间线/详情查看） | 编辑保留 `archived`（version+1）；删除 → `deleted` |
| `deleted` | 逻辑删（保留期到期物理删，D-07 默认 30 天） | 无（不可恢复入口本期不做） |

### 6.3 工单 `health_ticket.status`

| 状态 | 含义 | 允许流转 |
|---|---|---|
| `pending` | 待处理 | 分派 → `processing`；直接结单 → `closed` |
| `processing` | 处理中 | 回复 → `replied`；结单 → `closed` |
| `replied` | 已回复待确认 | 用户/管理员关闭 → `closed`；再回复保持 `replied` |
| `closed` | 已结单（终态） | 无 |

`safety_alert`（高风险系统工单）创建即 `pending` 并标 `priority=high`，须后台处理；用户不可关闭系统工单（`FORBIDDEN`）。

### 6.4 授权 `health_consent`（追加式，非状态机）

- 每次 `consent_save` 追加一条记录：`granted=true`（授权）或 `granted=false` + `revoked_at`（撤回）；**不覆盖历史**。
- 当前有效授权 = 该 `scope` 最新一条记录 `granted=true` 且 `version` 为当前版本；撤回后立即失效（fail-closed）。
- 版本升级时旧版本记录保留作留证（T-6 §3）。

## 7. 关键时序

### 7.1 上传 → 识别 → 校对 → 归档

1. 客户端选图（≤10 张/单张 ≤20MB）→ `upload_prepare` 校验配额/限流。
2. 客户端上传云存储私有目录 → `upload_confirm`（幂等键）创建 `health_document(draft)` + `health_recognition_task(queued)`，返回 `task_id/task_no`。
3. `health-worker` 异步处理：`queued→processing`，下载私有原件 → OCR/结构化 → 写 `structured_data`/`low_confidence_fields` → `pending_review`；失败写 `failed` + `error_code`。
4. 用户 `review_get` 看原件与字段 → `review_save` 校正（版本+1）→ `review_archive`（双勾选）→ `archived`，任务 `archived`。
5. 任一步失败/取消：任务 `failed`/`cancelled`，资料保持 `draft`/`deleted` 按 §6 规则；用户可重试（≤3）/重拍/手动整理/取消。

### 7.2 知安问答与当次照片解读

1. 通用问答：`chat_send`（限流/预算检查）→ 异步/直返；紧急风险 `emergency` 输出紧急就医提示并创建 `safety_alert` 工单；`refs` 空时返回「资料不足，不编造」类降级文案；回答带 AI 标识与反馈入口。
2. 照片解读：`photo_read_consent(granted=true, version)` 创建当次授权 → `chat_send`/`chat_history` 带 `session_id` 处理 → `photo_read_save_result`：`save=true` 生成 `draft` 资料进入核对；`save=false` 不建档，原图按短留存（默认 24h，待 T-6 法务）删除。

### 7.3 反馈 → 工单 → 回复

`ticket_create`（幂等）→ `pending` → 后台 `ticket_assign` → `processing` → `ticket_reply` → `replied` → 用户可见回复 → `ticket_close` → `closed`；每步写审计。

## 8. 限流与预算熔断接口约束（默认假设 D-10）

- 配置源：`health_config.global`：`upload_max_files=10`、`upload_max_bytes=20MB`、`retention_days=30`、`photo_retention_hours=24`、`ticket_retention_days=180`、`audit_retention_days=180`、`export_expire_days=7`、`model_budget_daily`/`model_budget_monthly`、`daily_chat_limit=50`、`daily_photo_limit=20`、`risk_policy_version`、`consent_current_version`（与 T-3 §3.7 一致）。
- 超限返回：`RATE_LIMITED`（带 `retry_after` 秒）/ `BUDGET_EXCEEDED`（带降级说明）；前端展示友好提示，不阻断档案查看/日常记录。
- 触发熔断时：`chat_send`/照片解读降级为提示稍后再试或走缓存/模板；`upload_confirm` 仍可执行（识别任务排队不调外部模型时不算预算）；预算消耗以 worker 实际调用为准，记入 `health_audit_log` 或统计表（P2 预聚合）。
- 模型降级：`health-worker` 可切备用模型/模板；问答返回 `AI_UNAVAILABLE` 降级文案并保留反馈入口。

## 9. 契约测试与检查清单（实施时）

| 类别 | 检查项 | 预期 |
|---|---|---|
| 入口契约 | 每个 action 的必填参数缺失/非法类型 | 返回 `INVALID_PARAM`，无副作用 |
| 鉴权 | 未登录/后台无会话/冻结用户（`status=frozen`） | `UNAUTHENTICATED`；未授权角色或冻结用户 `FORBIDDEN` |
| 越权 | A 用户请求 B 的 `document_id/task_id/metric_id/ticket_id` | 统一 `NOT_FOUND`/`FORBIDDEN`，不泄露存在性 |
| 同意门禁 | 未 `record` 同意调 `upload_confirm`/`document_update`；撤回后再次调用 | `CONSENT_REQUIRED`；撤回后写操作全部拒绝 |
| 年龄门禁 | 未 `age_verified` 调建档/资料写；`profile_save` 未带 `age_confirm=true` | `AGE_RESTRICTED`（首登 `profile_save(age_confirm=true)` 为唯一豁免） |
| 幂等 | 同一 `client_request_id`/`idempotency_key` 并发重复 | 仅一次副作用，返回 `replayed:true` 或原结果 |
| 非法流转 | 对 `archived`/`cancelled` 任务重试/取消；对已归档资料重复归档 | `INVALID_STATE` |
| 校验 | 11 张图 / 21MB / 非白名单类型；越界指标；未来日期 | 对应错误码，不落库 |
| 限流/预算 | 超过日限次/预算阈值 | `RATE_LIMITED`/`BUDGET_EXCEEDED`，不调用模型 |
| 脱敏 | 后台接口任意 action | 响应不含健康原文/原件 URL/明文手机号 |
| 状态写回 | worker 迟到/重复回写 | 幂等忽略，不覆盖已取消/已归档任务 |
| 网关时限 | 后台 action 同步耗时 | <3s；长任务入队异步 |

## 10. 与验收清单（design §9.2）映射

| 验收条目 | 本契约落点 |
|---|---|
| #1 未同意不落库 | §3.3、§4 #6/#9/#10 同意门禁 |
| #2 单独同意版本/撤回 | §4 #3/#4、§6.4 |
| #3 直连拒绝 | §1、§3.3、T-3 §6 |
| #4 双校验/幂等归并 | §4 #5/#6、§9 |
| #5 失败可重试/重拍/手动/取消 | §6.1、§4 #12~#14 |
| #6 待校对不进时间线 | §6.2、§4 #7/#15/#17 |
| #7 低置信/未知/草稿/版本 | §4 #9/#16/#17、§4.1 |
| #8 问答风险/引用/反馈 | §7.2、§4 #22~#24 |
| #9 照片解读授权/不保存 | §7.2、§4 #25/#26 |
| #10 监测三类/趋势/越界 | §4 #18~#21、§4.1 |
| #11 反馈工单闭环 | §6.3、§7.3、§4 #27/#28、§5 #7/#8 |
| #12 后台脱敏/审计 | §3.3、§5；T-5 §5/§6 |
| #13 概览口径/费用 | §5 #1、§8、T-5 |
| #14 真机/包体/回归 | 非接口范围（T-7 承接） |

## 11. 待确认项

| 编号 | 事项 | 默认假设/责任方 | 落点 |
|---|---|---|---|
| API-1 | 现有错误码命名对齐 | 实施时映射到项目 `_shared` 既有错误码表 | 实施评审 |
| API-2 | 幂等键落地方式（业务表字段 vs 独立幂等表） | 默认写操作在业务文档/任务表留 `client_request_id`；通用写操作按需用幂等表 | 实施评审 |
| API-3 | `export_request` / `account_delete` 实施期 | 默认 P3（D-12 待法务）；接口先占位不实施 | T-8/T-10 |
| API-4 | 任务重试上限/限流阈值具体数值 | 默认重试 3 次、单用户日问答 50 次、照片解读 20 次（待 D-10 拍板与报价复算） | T-8/T-10 |
| API-5 | 血糖/血压/体重数值范围 | 默认见表 §4.1，产品/医学顾问确认后写 `health_config` | T-10 |
| API-6 | 照片解读不保存短留存时长 | 默认 24 小时（待法务 D-07/T-6） | T-6/T-10 |
