# 会话存档｜2026-12-10 · P7 专家评审问题清单 + OBS-01 索引台账 + P3-60 立项 + P3-52 修复

## 目标

依据专家对 P7（`docs/prompt-pack/P7-openai-full-bug-scan.md`）项目的两份评审（`bug-scan-report-20261209.md`、`session-log/20261209-project-review.md`）产出待解决问题清单；用户批准后执行：OBS-01 索引台账生成（只读 tcb）、P3-60 共库风险二期立项登记、P3-52 财务页断网错误态修复。

## 结论

- 专家清单 11 项去重核对：3 项已闭环（P2-01 doc-links L1 当前 HEAD 实测 7/7 PASS 不复现；ARCHITECTURE/TECH_DESIGN 页数已由 `3c0e5c54` 纠偏；A/B 已随门禁全绿），8 项待办（P3-55/56/57 安全类待真机、D4 拍摄 GPS 阻塞、iOS 批次、P3-52/53/54、云端核验补全、共库二期）。
- OBS-01 闭环：设计台账 51 条 + 云端只读扫描 44 集合 → **INDEX LEDGER OK（51 条全部实证存在）**，2 条 WARN（`legal_doc`/`service_sop` 设计超前，预期）；6 个唯一索引线上实证。
- P3-60 已登记（dev/prod 共库 → 二期立项）。
- P3-52 已修复并部署 admin-web，**待人工浏览器复验**。

## 证据（命令与实测值）

- `node scripts/dump-index-ledger.js .tmp-tcb/index_ledger.json` → ok 51 indexes
- `node scripts/tcb-scan-indexes.js` → 44 集合全量 listIndexes 落盘 `.tmp-tcb/indexes-actual.json`（tcb 凭据有效，未触发设备码）
- `node scripts/check-index-ledger.js` → `INDEX LEDGER OK: 台账 51 条全部在云端实际索引中(缓存 indexes-actual.json), 2 条 WARN` EXIT=0
- `build-admin-web.ps1` → ✓ built in 6.31s，产物同步 public
- DevTools CLI deploy admin-web → `admin-web │ true │ 55 │ '827.8 KB'`（首次失败：IDE 凭据失效 `需要重新登录 code 10` → `cli login -f image` 扫码后重试成功）
- `tcb fn detail admin-web` → 状态「部署完成」/ 运行环境 Nodejs16.13 / 超时 20s 未变
- `npm run verify:offline` → EXIT=0（1315 用例 / A/B 473 = 237+236 / 113 known / ATTEST head=`fa487ff2`）
- 体验版回读（真机 u0 简介页）：**v1.6.45 / 提交时间 2026-12-9 23:15:28**，与 deploy-log 一致（§0 偏差 4 闭环）

## 改动与提交

- `92bf4c31` docs(docs)：H-T-7.24 并发会话产物入库（bug-scan + project-review + README/CODE_DOC_MAPPING 索引各 +2 行）
- `fa487ff2` docs(changelog)：登记 H-T-7.24 入库
- 本次收尾 commit 1（业务代码）：`admin-web-frontend/src/views/Finance.vue`（P3-52：3 个 error ref + friendlyErr 文案映射 + 概览 el-alert(重试)/el-empty + 流水/提现 el-alert 旧数据失效标注 + el-empty，净增约 28 行）
- 本次收尾 commit 2（docs）：`tech-debt-inventory-20261123.md`（头部 7→9 项订正 + P3-60 新增 + P3-52 状态改「已修待人工浏览器复验」）、`deploy-log.md`（2026-12-10 admin-web 行）、`CHANGELOG.md`、本 session-log
- push 后同通道 `git ls-remote origin master` 核对 SHA == 本地 HEAD（core §44）

## 未决项

1. **P3-52 人工浏览器复验**（用户执行）：断网刷新财务页三区显中文错误态 → 恢复网络点重试回填。复验通过后回填 P3-52 为「已验证」。
2. P3-55/56/57 真机竞态（D5）与 D4 拍摄（GPS 阻塞）待排期；iOS 待验批次（拍摄凭证/弹层修复/P3-46/P3-58）未排期。
3. 云端核验补全（专家评审 §3 余项）：admin 角色白名单、其余云函数代码 SHA 全量回读。
4. P3-60 二期实现环境隔离（仅立项，未排期）。
5. OBS-02 提示音测试桩（低优先，可不做）。

## 下次入口

读现行 HANDOFF「下一步」→ `npm run verify:offline`；人工复验 P3-52 后回填台账；下一个候选任务按优先级：D5 真机竞态（P3-55/56/57）或云端核验补全。
