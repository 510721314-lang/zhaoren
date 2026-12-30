# 健康时空 P0-4 字段模板与产品确认单（U-01~U-13）

| 项 | 内容 |
|---|---|
| 版本/状态 | v1.0 / **P0 材料·未实施·待产品/用户确认**（设计稿阶段） |
| 日期 | 2026-12-30 |
| 依据 | [design.md](file:///c:/zhaoren/docs/jiankang/personal-health-archive-design.md) §12.1/§12.3；[data-model.md](file:///c:/zhaoren/docs/jiankang/personal-health-archive-data-model.md) §3.3~§3.5；[decisions.md](file:///c:/zhaoren/docs/jiankang/personal-health-archive-decisions.md) D-11（已按默认假设拍板）；[roadmap.md](file:///c:/zhaoren/docs/jiankang/personal-health-archive-roadmap.md) P0-4 |
| 用途 | 产品/用户逐项确认待定义字段、枚举、统计口径与交互默认值；确认后回写设计文档，覆盖 U-01/U-02/U-03/U-06/U-07/U-08/U-09/U-11/U-12/U-13 与 IA-1~IA-5 |
| 边界 | 仅 docs；不改代码/接口；确认结果未填前保持默认假设，不阻塞 P0 材料流转 |

## 1. 确认规则

1. 每项先看「默认假设」，在「确认结论」列勾选「同意默认 / 修改为：____」，并填确认人与日期。
2. 确认后由 AI 回写对应设计文件并更新 CHANGELOG；未确认项保持默认假设并在台账标「待确认」。
3. 涉及 API 字段/错误码的变更，回写 T-4 契约与 T-7 验收用例；涉及集合字段的，回写 T-3。

## 2. 检验报告模板（已锁定，对照用）

| UI 字段 | `structured_data` key | 类型 | 必填 | 校验/说明 |
|---|---|---|---|---|
| 资料名称 | `title`（文档主表） | string | 是 | 1~40 字 |
| 资料日期 | `doc_date`（主表） | string `YYYY-MM-DD` / 未知 | 否 | 允许「日期未知」 |
| 医疗机构 | `institution`（主表） | string | 否 | ≤60 字 |
| 检验项目 | `items[]` | array | 是 | 至少 1 项（可手动添加/移除） |
| 项目名称 | `items[].name` | string | 是 | ≤40 字 |
| 结果 | `items[].value` | string | 是 | 支持数值/文本；`unknown=true` 时可为空并展示「未知」 |
| 单位 | `items[].unit` | string | 否 | ≤20 字 |
| 原报告参考范围 | `items[].ref_range` | string | 否 | ≤40 字 |
| 原报告标记 | `items[].flag` | string | 否 | 如 偏高/偏低/正常（按原报告文字） |
| 无法辨认 | `items[].unknown` | boolean | 否 | 默认 false；true 时结果按未知保存 |

## 3. 病历最小字段集（U-01，待产品确认）

| UI 字段 | key | 类型 | 必填 | 默认假设/校验 | 确认结论（待填） |
|---|---|---|---|---|---|
| 就诊日期 | `doc_date`（主表） | string `YYYY-MM-DD`/未知 | 否 | 日期未知可勾选 | ☐同意默认 ☐修改：___ |
| 医疗机构 | `institution`（主表） | string | 否 | ≤60 字 | ☐同意默认 ☐修改：___ |
| 科室 | `structured_data.dept` | string | 否 | ≤30 字，如「内科」 | ☐同意默认 ☐修改：___ |
| 主诉 | `structured_data.chief_complaint` | string | 否 | 多行文本，≤500 字 | ☐同意默认 ☐修改：___ |
| 现病史 | `structured_data.present_illness` | string | 否 | 多行文本，≤1000 字 | ☐同意默认 ☐修改：___ |
| 诊断 | `structured_data.diagnosis` | string | 否 | 多行文本，≤500 字 | ☐同意默认 ☐修改：___ |
| 处理意见 | `structured_data.treatment_advice` | string | 否 | 多行文本，≤500 字 | ☐同意默认 ☐修改：___ |

**待产品确认问题**：①是否需「医生签名/就诊号」字段？②诊断是否需结构化多条（诊断名称+编码）？③上述文本长度上限是否合适？

## 4. 体检报告最小字段集（U-01，待产品确认）

| UI 字段 | key | 类型 | 必填 | 默认假设/校验 | 确认结论（待填） |
|---|---|---|---|---|---|
| 体检日期 | `doc_date`（主表） | string `YYYY-MM-DD`/未知 | 否 | 日期未知可勾选 | ☐同意默认 ☐修改：___ |
| 体检机构 | `institution`（主表） | string | 否 | ≤60 字 | ☐同意默认 ☐修改：___ |
| 总检结论 | `structured_data.summary` | string | 否 | 多行文本，≤1000 字 | ☐同意默认 ☐修改：___ |
| 异常项列表 | `structured_data.abnormal_items[]` | array | 否 | 可为空数组；每项字段见下 | ☐同意默认 ☐修改：___ |
| 项目名称 | `abnormal_items[].name` | string | 是（项内） | ≤40 字 | ☐同意默认 ☐修改：___ |
| 结果 | `abnormal_items[].value` | string | 是（项内） | 支持数值/文本 | ☐同意默认 ☐修改：___ |
| 单位 | `abnormal_items[].unit` | string | 否 | ≤20 字 | ☐同意默认 ☐修改：___ |
| 参考范围 | `abnormal_items[].ref_range` | string | 否 | ≤40 字 | ☐同意默认 ☐修改：___ |
| 标记 | `abnormal_items[].flag` | string | 否 | 如 偏高/偏低/阳性 | ☐同意默认 ☐修改：___ |
| 无法辨认 | `abnormal_items[].unknown` | boolean | 否 | 默认 false | ☐同意默认 ☐修改：___ |

**待产品确认问题**：①是否需「体检套餐/科室/医生」字段？②是否需保存影像检查描述（或统一归检查报告模板）？

## 5. 检查报告 / 处方和医嘱 / 其他资料（U-02，D-11 迭代，不阻塞 P0）

| 类型 | 默认最小字段集 | 待补内容 | 确认结论（待填） |
|---|---|---|---|
| `imaging_report` 检查报告 | 通用字段（名称/类型/日期/机构）+ 备注 | 描述/印象/检查部位（待产品补） | ☐同意暂用通用字段 ☐补充：___ |
| `prescription_other` 处方和医嘱 | 通用字段 + 备注 | 药品列表/用法/医嘱（待产品补） | ☐同意暂用通用字段 ☐补充：___ |
| `other` 其他资料 | 通用字段 + 备注 | 无 | ☐同意默认 |

> 通用字段：资料名称（必填）、资料类型、资料日期（可未知）、医疗机构、原件页、备注。

## 6. 血糖测量场景枚举（U-03）

| code | 展示文案（拟） | 排序 | 确认结论（待填） |
|---|---|---|---|
| `fasting` | 空腹 | 1 | ☐同意 ☐修改：___ |
| `before_meal` | 餐前 | 2 | ☐同意 ☐修改：___ |
| `after_meal` | 餐后2小时 | 3 | ☐同意 ☐修改：___ |
| `bedtime` | 睡前 | 4 | ☐同意 ☐修改：___ |
| `random` | 随机 | 5 | ☐同意 ☐修改：___ |
| `unknown` | 未知（默认值，原型样例） | 6 | ☐同意 ☐修改：___ |

## 7. 其余待确认项（产品/用户确认单）

| 编号 | 事项 | 默认假设 | 待确认问题 | 确认结论（待填） | 影响文件 |
|---|---|---|---|---|---|
| U-04 | 取消识别任务是否保留原件 | 取消时保留原件与任务记录至保留期（D-07），标 `cancelled`；用户可另行删除 | 取消后是否允许从任务页直接删除原件？ | ☐同意默认 ☐修改：___ | api-contract §6、test-acceptance |
| U-06 | 资料详情是否展示版本历史 | P0 仅展示当前版本与来源版本号；历史版本只读列表 P1 开放（数据已存 `versions[]`） | P0 是否需要“历史版本”入口占位？ | ☐同意默认 ☐修改：___ | design §12.4、data-model §3.3 |
| U-07 | 趋势图是否同时展示舒张压 | 血压趋势同时展示收缩压 + 舒张压双线（原型仅收缩压） | 双线是否在 P1 还是 P2 上线？ | ☐同意默认 ☐修改：___ | frontend-ia、test-acceptance |
| U-08 | 后台导出/批量操作取舍 | 后台不提供个人健康数据导出路径；仅聚合统计（k 匿名 n<5 不出数）；批量仅限任务重试 | 运营概览导出汇总 CSV 是否允许（不含个人健康原文）？ | ☐同意默认 ☐修改：___ | admin-rbac §5、compliance |
| U-09 | 后台角色映射 | 4 角色（平台运营/技术运营/内容审核/系统管理员）按 T-5 §4 最小权限映射到 `admin_accounts` | 现有 `admin_accounts` 权限码是否支持 4 角色映射？需管理员提供现有权限码清单 | ☐同意默认 ☐修改：___ | admin-rbac §4、P1-4 |
| U-11 | 手机号登录与微信登录关系 | D-03 A：微信登录 + 手机号绑定（脱敏展示），登录页 18+ 勾选、协议勾选、授权开关；手机号绑定复用既有 `user-login` 能力（IA-5） | 手机号是否必填（不填能否仅微信登录）？ | ☐同意默认 ☐修改：___ | frontend-ia §6、api-contract §4 |
| U-12 | AI 引用来源结构与风险枚举 | 引用 `{title, source, url?, published_at?}`；风险 `low/medium/high/emergency`；emergency 转安全告警工单 | refs 是否需 `doc_id` 关联用户本人档案？ | ☐同意默认 ☐修改：___ | api-contract §4、compliance §6 |
| U-13 | 运营概览统计口径 | 见 design §12.2：活跃=周期内有登录或业务写操作去重；成功归档=周期内变 `archived` 的文档数；归档率分母=周期内识别任务完成数（含成功与待校对）；问答=assistant 成功返回条数；费用按单价×用量估算 | 归档率分母按「任务完成数」还是「上传任务数」？活跃周期默认 7 天还是 30 天？ | ☐同意默认 ☐修改：___ | design §12.2、admin-rbac、test-acceptance #11/#13 |
| IA-1 | 是否新增首页服务区入口 | 不新增首页入口、不改 tabBar，仅「我的」入口 | 是否需要在首页服务区增加文案入口（不改 tabBar）？ | ☐同意默认 ☐修改：___ | frontend-ia §2 |
| IA-2 | 血糖场景展示文案 | 按 §6 文案（空腹/餐前/餐后2小时/睡前/随机/未知） | 是否需加「餐后1小时」？ | ☐同意默认 ☐修改：___ | frontend-ia §5、data-model §3.5 |
| IA-3 | 趋势图舒张压 | 默认双线（同 U-07） | 与 U-07 合并确认 | ☐同意默认 ☐修改：___ | frontend-ia §5 |
| IA-4 | 分包内组件 vs 全局组件 | 分包内组件，避免污染全局组件；实施时评审 | 是否需要跨分包复用组件？ | ☐同意默认 ☐修改：___ | frontend-ia §5、P1-3 |
| IA-5 | 手机号绑定链路 | 复用既有 `user-login` 能力（D-03 A） | 是否需在 `pkgHealth` 内新增绑定页？ | ☐同意默认 ☐修改：___ | frontend-ia §6、P1-2 |

## 8. 确认签字栏

| 项 | 内容（待填） |
|---|---|
| 确认人（产品/用户） | 待填 |
| 确认日期 | 待填 |
| 确认方式 | ☐全部同意默认 ☐部分修改（在 §3~§7 逐项勾选）☐暂缓 |
| 需回写的文件 | design §12、data-model §3.3~§3.5、api-contract §4、frontend-ia §2~§6、test-acceptance、decisions 台账 |
| 回写后动作 | 更新 CHANGELOG；`node scripts/check-doc-links.js` 与 `npm run verify:offline` 复跑；如涉及 D-11 等拍板项变更，按 decisions 可切换点回填 |

> 本确认单只做字段/枚举/口径确认，不触发代码实施；未确认项保持默认假设并继续在 U-xx 台账跟踪。
