# 个人健康档案管理（健康簿）设计任务拆解与审定计划 v0.2

| 项 | 内容 |
|---|---|
| 版本/状态 | v0.2 / 已按双专家审定修订，待用户决策 |
| 日期 | 2026-12-29 |
| 依据 | 设计文档 [personal-health-archive-design.md](file:///c:/zhaoren/docs/jiankang/personal-health-archive-design.md) v0.1；原型全部页面实测读取结果（证据索引见设计文档 §11）；项目现状以 `docs/ARCHITECTURE.md`、`docs/DATA_MODEL.md`、`miniprogram/app.json`、`cloudfunctions/init-db/index.js`、`admin-web-frontend` 实测为准；v6.4 手册 §17/§22/§23（`docs/CMS/健康及生活养生资讯CMS_技术开发设计运维手册_v6.4.md`） |
| 阶段边界 | **仅产出设计文档、契约、方案与任务拆解；不修改任何业务代码、配置、数据库、云函数与部署** |
| 后续门 | 用户决策通过本计划后，才进入设计任务执行；代码实施须另行立项与审批 |
| 评审记录 | v0.1 双代理审定记录见 [personal-health-archive-review-v0.1.md](file:///c:/zhaoren/docs/jiankang/personal-health-archive-review-v0.1.md) |

## 1. 目标与交付物

**目标**：把已读取的「健康簿」原型与初始设计文档，推进为可评审、可拆解实施、可验收的设计基线；所有关键决策项在用户拍板后闭环。本阶段**不实施代码**。

**交付物（均在 `docs/jiankang/`，均为「设计稿·未实施」）**：
1. `personal-health-archive-design.md` v0.2：需求规格、原型逐页规格定稿；§5/§6 收敛为指针（数据模型以 T-3 为准、接口以 T-4 为准）
2. `personal-health-archive-frontend-ia.md`：前端接入与信息架构设计（T-2 产出）
3. `personal-health-archive-data-model.md`：数据模型/索引/安全规则/加密/保留期设计稿（T-3 产出）
4. `personal-health-archive-api-contract.md`：云函数 action 契约、鉴权、幂等、错误码、异步任务状态机（T-4 产出）
5. `personal-health-archive-admin-rbac.md`：后台 5 业务页+登录页规格、角色权限矩阵、审计埋点、脱敏边界、会话接入（T-5 产出）
6. `personal-health-archive-compliance.md`：敏感个人信息合规、同意版本、用户权利、AI 合规、供应商要求、资质清单（T-6 产出）
7. `personal-health-archive-test-acceptance.md`：测试策略、契约/越权/真机/成本验收用例（T-7 产出）
8. `personal-health-archive-roadmap.md`：分期实施计划、依赖、风险、上线门槛（T-8 产出）
9. `personal-health-archive-review-report.md`：最终双专家审定与 2/2 整改闭环（T-9 产出；与 v0.1 记录分文件）
10. `personal-health-archive-decision-brief.md`：供用户决策的一页摘要与决策项结果（T-10 产出）
11. `personal-health-archive-decisions.md`：D-01~D-12 决策台账（T-0 创建并持续维护，记录状态/选项/默认假设/拍板结果/日期）

**已产出（不属待执行任务）**：
- `personal-health-archive-tasks.md`（本文件，v0.2）
- `personal-health-archive-review-v0.1.md`（本次双专家对任务拆解 v0.1 + 设计文档 v0.1 的审定记录）

## 2. 任务拆解

> 主责列：AI=设计主笔；用户=拍板/提供外部输入；专家 A/B=双代理审定。未拍板决策按「默认假设」推进时，须在 `decisions.md` 标注假设与可切换点。

| 编号 | 任务 | 主责/协作 | 输入 | 输出 | 依赖 | 验收标准（DoD） |
|---|---|---|---|---|---|---|
| T-0 | 立项边界与决策基线 | 用户拍板 / AI 记录 | 设计文档 §8 D-01~D-12 | 初始化 `personal-health-archive-decisions.md`：每项状态（已拍板/默认假设/暂缓）、选项、日期 | 无 | 12 项均有状态与结论；未决项写明默认假设与影响，不写决策包正文 |
| T-1 | 需求规格与原型逐页规格定稿 | AI / 用户确认 | 设计文档 §0/§3/§0.1、§11 证据索引、D-11 | 设计文档 v0.2：资料类型模板（先锁定检验/病历/体检三类，其余按 D-11 待补）、状态全集（任务/工单/授权）、统计口径、血糖场景枚举、原件查看/删除/版本历史规则；待定义/待确认统一台账 | T-0；D-11 | 已确认模板无【待定义】【待确认】悬空；未确认项在台账中有默认假设与责任方；每页字段/交互/异常可被开发直接引用 |
| T-2 | 项目接入与前端信息架构设计 | AI / 用户确认设计师 | `miniprogram/app.json` 实测（主包 20 页 + 3 分包共 39 页、5 项 tabBar）、设计文档 §7.2、D-01/D-03 | `personal-health-archive-frontend-ia.md`：`pkgHealth` 页面清单、入口/返回/退出路径、底导航方案、app.json 拟增注册清单（仅设计）、隐私声明补充项、旧数字订正清单（设计文档 v0.2 同步） | T-0 D-01/D-03；T-1 | 新增页面路径/入口/返回路径逐一列出；不改 tabBar 论证成立；零代码改动；所有拟增数字标「设计拟增（未落地）」 |
| T-3 | 数据模型与安全规则设计 | AI / 用户确认法务口径 | 设计文档 §5、`cloudfunctions/init-db/index.js` 实测（39 集合）、D-02/D-07 | `personal-health-archive-data-model.md`：集合字段字典、索引、加密字段与密钥轮换、数据库/存储安全规则设计稿、保留期与级联删除、v6.4 健康域收敛映射（复用/替代/废弃结论） | T-1；D-02 | 字段/索引与现有集合无冲突；每条安全规则映射验收用例编号；明确本阶段不执行控制台/CLI 规则变更；v6.4 收敛映射逐项有结论 |
| T-4 | 云函数接口与状态机设计 | AI | 设计文档 §4/§6、`cloudfunctions/_shared` 鉴权/审计规范、D-05 | `personal-health-archive-api-contract.md`：`health-action`/`health-admin`/`health-worker`/`health-timer`（含并入 `admin-action` 备选分支）action 清单、入参/出参/错误码/幂等键、识别任务状态机（唯一定义源）、重试/取消/归档时序、引用来源结构与风险分级枚举接口、限流与预算熔断接口约束 | T-1/T-3；D-05 | 每个 action 映射页面/验收用例；鉴权/幂等/列表越权/非法流转 checklist 全过；符合 CloudBase 3s 网关/12s 单次限制；状态机与 T-1/T-5 引用一致 |
| T-5 | 运营后台设计与 RBAC 矩阵 | AI / 用户确认 D-06 | 设计文档 §3.3、admin-web 现状（实测 34 个 .vue，口径在文档注明）、D-05/D-06 | `personal-health-archive-admin-rbac.md`：5 业务页+1 登录页与弹层规格、角色权限矩阵、脱敏白名单、审计事件字典、员工会话/登录接入与审计、后台导入导出/批量操作取舍、工单枚举 | T-1/T-4；D-05/D-06 | 后台默认不返回健康原文；每个写操作有审计事件；登录页/会话/冻结/工单闭环均有验收步骤；角色矩阵覆盖原型角色 |
| T-6 | 合规、隐私与 AI 安全设计 | AI / 用户提供法务与供应商输入 | 设计文档 §4.4/§7.1、D-04/D-07/D-08/D-12 | `personal-health-archive-compliance.md`：同意文本与版本清单、18+ 校验、用户权利流程（查阅/更正/删除/导出/注销/撤回）、AI 风险分级与提示模板、引用来源展示规范、供应商 DPA/不训练/留存要求、类目与资质清单、备份与恢复/观测/安全运维要求 | T-1；D-04/D-07/D-08/D-12 | 每条要求映射实现/验收点；明确不构成诊断与紧急处理路径；法务待确认项单列「待人工确认清单」；无凭据明文 |
| T-7 | 测试与验收方案设计 | AI | T-1~T-6、D-04/D-10 | `personal-health-archive-test-acceptance.md`：契约测试、越权/直连/隐私测试、真机验收（iOS/Android）、异常与降级、成本与用量验算（按原型样例假设，标注待报价复算）、备份恢复演练；覆盖设计 §9.2 全部 14 条 | T-1~T-6；D-04/D-10（可用假设） | 14 条验收清单全部细化到可执行步骤与预期结果；每条标注验证通道（开发者工具/真机/后台/CLI）；成本假设与复算触发条件写明 |
| T-8 | 分期计划、工作量与风险设计 | AI / 用户确认 D-09 | T-1~T-7、D-09/D-10/D-12 | `personal-health-archive-roadmap.md`：P0~P3 任务包、依赖、上线门槛、回滚与观测指标、限流/预算熔断、风险台账 | T-1~T-7；D-09/D-10/D-12 | 每期可独立验收；不跳合规与真机门禁；风险项有责任任务与缓解措施 |
| T-9 | 最终双专家审定与整改 | 专家 A/B 独立审定 / AI 整改 | T-1~T-8 全部产物 | `personal-health-archive-review-report.md`：问题表（2/2 才立项）、整改变更清单、验证者修正；1/1 问题登记与核实结论 | T-1~T-8 | 2/2 问题全部修复或写明不修理由；1/1 问题有登记与裁决；无未回应项 |
| T-10 | 决策包汇总 | AI / 用户拍板 | 全部产物、`decisions.md` | `personal-health-archive-decision-brief.md`：一页决策摘要；逐项含选项/影响/推荐/风险/不决策后果；建议执行顺序 | T-0~T-9 | 用户可仅凭该文档做出批准/修改/暂缓决定 |
| T-11 | 文档治理与门禁验收 | AI | 全部新文档 | 同步 `docs/README.md` 文档地图、`CODE_DOC_MAPPING.md`（新增「待实施设计文档」映射）、追加 `docs/CHANGELOG.md`；单独 docs 提交；运行 `node scripts/check-doc-links.js` 与 `npm run verify:offline` 记录 EXIT | T-10（可按批次增量执行） | 文档地图/映射/CHANGELOG 同步完成；链接校验与门禁均记录实测结果；提交与推送按 §9 纪律执行 |

## 3. 执行顺序（以 §2 依赖表为唯一源）

```
T-0（决策台账；可用默认假设）
  ↓
T-1（需求定稿）
  ├─ T-2（前端接入）
  ├─ T-3（数据模型）
  ├─ T-6（合规）——依赖 T-1 + D-04/D-07/D-08/D-12
  └─ T-4（接口契约）——依赖 T-1 + T-3 + D-05
        ↓
      T-5（后台/RBAC）——依赖 T-1 + T-4 + D-05/D-06
        所有 T-1~T-6 完成后
        ↓
      T-7（测试验收）→ T-8（分期计划）→ T-9（最终双专家审定）→ T-10（决策包）→ T-11（治理与门禁）
```

并行说明：T-2、T-3、T-6 可在 T-1 完成后并行；T-4 需等 T-3；T-5 需等 T-4；T-7/T-8/T-9/T-10 严格串行。

## 4. 本阶段不做的事（边界）

- 不修改 `miniprogram/**`、`cloudfunctions/**`、`admin-web-frontend/**`、`app.json`、`project.config.json`、`project.private.config.json`、`sitemap.json`、`ext.json`；不写数据库/索引/云存储规则；不部署、不上传体验版、不提审。
- 不新增依赖、不执行 npm 构建、不创建集合或索引、不改 admin_config、不改现有「找人帮忙」业务代码。
- 不纳入设计 §0.1 的非目标：在线问诊/开处方/医保结算/药品配送/挂号、家庭共享、真实支付、社交/订单主业改造。
- 不改现有台账同源数字；新文档中拟增集合/云函数/action/页面数量一律标注「设计拟增（未落地）」，不与现有 39 集合/21 云函数等混算。
- 现有设计文档中的旧口径数字（如 45 页、4 项 tabBar、38 集合、32 后台视图、33 action）仅在 T-1/T-2 产出 v0.2 时按实测订正，不在本任务拆解中直接改业务文档。
- 凭据纪律：prototype 演示口令不写入仓库；文档只写「演示口令由用户提供/向用户申请复核」。

## 5. 并行批次（供用户决策）

| 批次 | 内容 | 交付 | 前置 |
|---|---|---|---|
| 批次 0 | T-0 决策台账（用户拍板或授权默认假设） | `decisions.md` | 用户确认 |
| 批次 1 | T-1 →（T-2、T-3 并行） | `design.md` v0.2、`frontend-ia.md`、`data-model.md` | T-0 |
| 批次 2 | T-4 → T-5、T-6 | `api-contract.md`、`admin-rbac.md`、`compliance.md` | 批次 1 |
| 批次 3 | T-7 → T-8 | `test-acceptance.md`、`roadmap.md` | 批次 2 |
| 批次 4 | T-9 最终双专家审定 + 整改 | `review-report.md` | 批次 3 |
| 批次 5 | T-10 → T-11 | `decision-brief.md`、README/映射/CHANGELOG 同步、门禁结果 | 批次 4 |

## 6. 审定机制与本轮结果

- 机制：按 `zhaoren-tech-review` 双代理评审；代理 A 事实核验、代理 B 完整性与偏离审查；2/2 确认才立项整改，1/1 由主对话裁决或登记。
- 本轮审定对象：任务拆解 v0.1 + 设计文档 v0.1；记录见 [personal-health-archive-review-v0.1.md](file:///c:/zhaoren/docs/jiankang/personal-health-archive-review-v0.1.md)。
- 本轮已修订：T-0/T-10 决策台账与决策包拆分、T-2 独立交付物、依赖表与图示统一、D-02/D-11 等决策映射、后台登录页/会话覆盖、安全运维承接、文档治理任务 T-11、写作约定与门禁 DoD、待定义/待确认统一口径、v0.1 审定与终审报告分文件。

## 7. 待用户决策事项

1. 是否批准本任务拆解（v0.2）与批次顺序。
2. 决策方式二选一：
   - A. 先由用户拍板 D-01~D-12（至少 D-01/D-02/D-03/D-05/D-11），再按批准项执行设计任务；
   - B. 授权先按「默认假设」推进批次 1~5 设计文档（在 `decisions.md` 标明假设与可切换点），最后在 T-10 决策包一次性拍板（推荐 B，可先形成可评审设计基线）。
3. 是否同意「最终终审报告与 v0.1 审定记录分文件」及 T-11 文档治理纳入本阶段。

（本文件为设计任务拆解计划，不含代码、配置与数据库改动。）
