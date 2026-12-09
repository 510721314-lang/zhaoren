# TRAE 提示词包（prompt-pack）

把本项目（TRAE + CloudBase 微信云开发 + 微信开发者工具 + GitHub）验证过的架构规范、编码习惯、踩坑解法，
沉淀成可直接粘贴给 TRAE 的提示词，让 AI 按团队成熟模式生成代码。

## 使用方式

1. 判断任务类型，打开对应提示词文件；
2. 把「提示词正文」整段粘贴到对话开头；
3. 在后面追加你的具体任务（页面路径、云函数名、需求描述）；
4. 涉及部署 / 推送 / 上传时，阅读该文件「执行与验证」段，按顺序执行并留证。

## 文件索引

| 文件 | 场景 | 关键约束来源 |
|---|---|---|
| `P1-cloudfunction.md` | 新增/修改云函数、action 分发、入口契约 | 规则 §4 / §18 / §19；技能 cloud-function-split、wechat-cloudfunction-deploy |
| `P2-miniprogram-page.md` | 新增/修改小程序页面与组件 | 规则 §1 / §2 / §5；技能 mp-privacy-release、miniprogram-development |
| `P3-deploy-readback.md` | 云函数部署、体验版上传、git push 与回读 | 规则 §4 / §44；技能 wx-cloud-deploy、tcb-readback-verify |
| `P4-e2e-regression.md` | 模拟器自动化回归、造数与清理 | 规则 §42 / §47 / §48；技能 miniprogram-automation-test |
| `P5-data-config.md` | admin_config / 集合 / 索引 / 数据清理 | 规则 §19 / §43；技能 zhaoren-config-sync |
| `P6-pre-release-audit.md` | 提审前审计与台账登记 | 规则 §36 / §46；技能 zhaoren-audit、miniprogram-audit |
| `P7-openai-full-bug-scan.md` | 外部 AI（OpenAI 等）分批投喂源码做只读全量 BUG 扫描 | 规则 §3 / §6 / §7；本文件第 1–8 节项目事实快照 |

## 维护纪律

- 本目录**只写可复用的通用模式**，不写一次性会话结论；实例结论进 `docs/CHANGELOG.md`。
- 硬约束**引用规则编号**（如 §48），不复制规则全文，避免两份真相漂移。
- 规则或技能更新后，检查本目录是否出现矛盾表述；有矛盾以规则为准并同步修订这里。
- 新增提示词沿用统一结构：适用场景 → 角色与上下文 → 硬约束 → 流程 → 验证清单 → 禁止事项 → 输出格式。
