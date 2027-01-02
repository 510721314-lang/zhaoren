# 提审冻结期规则（v1.6.x · 2026-10 起）

> **按需检索**：2026-11-15 起本文件不再常驻注入（front-matter 已移除），触发场景见 `.trae/rules/project_rules-20261013.md` 索引。

> **2026-11-04 裁定：不设提审冻结期**；§3 配额门控暂停适用，其余条款继续有效（详见 HANDOFF T-8.13）。

## 1. 真值优先级（冲突时按此裁决）
1. 云端回读：`tcb fn detail` / `tcb fn code download` / 控制台用量实测
2. 仓库台账：`docs/HANDOFF-20261213.md`（正文）+ `docs/HANDOFF-20261213-b.md`（2026-12-13 收工增量）+ `docs/HANDOFF-20261214.md`（2026-12-14 收工增量）+ `docs/HANDOFF-20261220.md`（2026-12-20 收工增量）+ `docs/HANDOFF-20261222.md`（2026-12-22 收工增量）+ `docs/HANDOFF-20261227.md`（2026-12-27 台账订正增量）+ `docs/HANDOFF-20261231.md`（2026-12-31 交接）+ `docs/HANDOFF-20270102.md`（2027-01-02 新任务交接投喂提示词，最新增量，冲突以最新为准）→ `docs/CHANGELOG.md` → `docs/tech-debt-inventory-20261123.md`
3. 助手记忆与历史对话

出现不一致时，先回读再回写台账；禁止只改记忆而不改台账。

## 2. 每轮开工顺序（只读，先于任何写操作）
1. 读现行 HANDOFF 的「下一步」与未闭合项编号
2. `npm run verify:offline` 取基线（失败即停，不得绕过）
3. 声明本轮改动上限：≤3 文件 / ≤30 行；超出先问

## 3. 冻结期禁止
- 禁止改 `app.json` / `project.config.json` / `project.private.config.json`（另见 miniprogram-config-guard.md）；新增页面只能追加
- 配额余量不足 1 万：禁止并行触发部署、触发器变更、备份重跑；并行只允许只读核查
- 任何 `_shared` 规范源字节变化，必须跑对应 `sync-*.ps1` 并复检 `SHARED SYNC ALL OK`
- 禁止以记忆或助理口径代替云端回读下结论
- 提审提交、加购、支付等人工动作，AI 不代点
- commit/push 与体验版上传：2026-12-06 起用户授权 AI 直接执行，无需每次单独批准（push 仍守 §44 同通道复核）；提审、加购、支付等人工动作 AI 不代点。细则见 `docs/HANDOFF-20261213.md` §0（H-T-0.11）。

## 4. 知识库入口（按需检索，不整篇灌入）
- 交接与待办：`docs/HANDOFF-20261213.md`（正文）+ `docs/HANDOFF-20261213-b.md` + `docs/HANDOFF-20261214.md` + `docs/HANDOFF-20261220.md` + `docs/HANDOFF-20261222.md` + `docs/HANDOFF-20261227.md` + `docs/HANDOFF-20261231.md` + `docs/HANDOFF-20270102.md`（最新交接提示词，最新增量，冲突以最新为准）
- 变更与回归结论：`docs/CHANGELOG.md`
- 技术债：`docs/tech-debt-inventory-20261123.md`（现行唯一；`…20261105.md` 为历史归档）
- 部署记录：`docs/deploy-log.md` ／ 功能验收：`docs/FUNCTION-REGISTRY.md`
- 提审填报：`docs/runbooks/pre-release-filing-checklist.md`
- 运维 SOP：`docs/runbooks/`
- 场景技能：`.trae/skills/`
