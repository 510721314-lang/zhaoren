# 健康养生资讯 CMS · 验收清单（Checklist）

> 关联：[spec.md](./spec.md) ｜ [tasks.md](./tasks.md)
> 图例：✅ 模拟器/开发者工具可自证；🧑 必须人工或真机；☁️ 需云端回读

## A. 三层权限

- [ ] A1 ✅ 未登录调 `api-articles` 返回 200；未登录调任一运营函数被 invoke 规则拦下（403）
- [ ] A2 ✅ 内容账号未注册 → 401；停用账号 → 403；R1-R3 管理后台账号调内容函数 → 403（会话域隔离）
- [ ] A3 ✅ `denyPerms` 命中 → 403 且 `audit_logs` 有 `perm.denied`
- [ ] A4 ☁️ 任一业务集合客户端 `write:false` 生效（DevTools 直连写库被拒）
- [ ] A5 ☁️ 第 2 层实测：可配则验证行/列权限；不可配则在架构文档记录降级结论
- [ ] A6 ✅ 后台表单不存在 `status` 可编辑控件；构造越权字段提交被云函数白名单剔除
- [ ] A7 ✅ `dailyQuota` 打满 → 429；`perm.denied` 不占配额

## B. 三级审核

- [ ] B1 🧑 原创稿：编辑提交 → 主编复审 → 总编发布，三步各由对应账号完成
- [ ] B2 ✅ 编辑直接调 `approve` → 403；主编调 `publish` → 403
- [ ] B3 ✅ 复审人=作者 / 终审人=复审人 → 403 `self_review_denied`
- [ ] B4 ✅ 终审退回（`review_l3_reject`）附意见 → 回 `reviewing`，不可跳级
- [ ] B5 ✅ 含「根治」→ `riskLevel=sensitive`；未签署 `approve` → 403 `medical_gate_denied`
- [ ] B6 ✅ 含「国家级/100%有效」→ 提交即 400 并返回法条依据，不进审核流
- [ ] B7 ✅ 撤回重审后 `reviewerApproved` 清空，须重新签署
- [ ] B8 ✅ 备选稿链路同构（认领/保存/提交/复审/签署/一键发布）

## C. 采集

- [ ] C1 ✅ 非白名单域名 → 403 + `crawl_logs(stage=whitelist)`
- [ ] C2 ✅ robots：`Disallow:/a/b` + `Allow:/a/b/c` → `/a/b/c` 允许（最长前缀，同长 Allow 胜）
- [ ] C3 ✅ robots 抓取失败 → 保守限速 ≥5s；`robotsSnapshot` 有原文且 7 天刷新
- [ ] C4 ✅ 三级去重分别命中；simHash 命中只写日志待主编裁定
- [ ] C5 ✅ 批量 50 条入队 → 定时器分批消费；可恢复失败重试 3 次，不可恢复立即 failed
- [ ] C6 ✅ 图片转存后正文 src 全为 `cloud://`；失败进 `imgList` 且 `imgsMigrated=false`
- [ ] C7 ✅ 采集含 `<script>`/`onerror=`/`javascript:` 的页面 → `cleanHtml` 已净化，`rawHtml` 保留原文

## D. 发布与一致性

- [ ] D1 ✅ 缺 `categoryId` 或 `cover` → 400；`event.meta` 优先于 `publishMeta`
- [ ] D2 ✅ `keep_only` 稿正文仅「摘要+来源+原文链接」
- [ ] D3 ✅ 未来 `publishTime` → `scheduled` → 5 分钟内调度器转 `published`
- [ ] D4 ✅ 下架后读者端 list/detail 均不可见；重新上架恢复
- [ ] D5 ✅ 发布事务中断无悬挂数据；连点 5 次仅 1 篇（clientToken 幂等）
- [ ] D6 ✅ 认领竞态：两人同时 claim → 仅 1 人成功，另一人 409

## E. 审计

- [ ] E1 ☁️ 提交/保存/认领/复审/终审/签署/发布/下架/撤回/采集/拒绝/定时发布均有 `audit_logs`
- [ ] E2 ☁️ 每条含 operator、action、bizId、time、clientToken
- [ ] E3 ✅ `audit.read` 角色可见，editor 不可见

## F. 读者端 UI（小程序）

- [ ] F1 🧑 列表：分类横向切换、分页加载、置顶徽标、空态/骨架、暗色正常
- [ ] F2 🧑 详情：封面/标题/署名/时间/阅读量/正文/禁忌提示/来源与原文链接/免责声明
- [ ] F3 🧑 分享卡片标题与封面正确；iOS + Android 各验一遍
- [ ] F4 ✅ 浏览自增：刷新详情 `viewCount` +1，不重复计入节流窗口
- [ ] F5 ✅ 分包加载正常，主包体积无显著增长（< +50KB）

## G. 工程门禁

- [ ] G1 `npm run verify:offline` EXIT=0，A/B 与用例数无回退
- [ ] G2 `check-handlers` / `check-index-ledger` / `check-gate-mounts` / `test-manifest` 已登记 11 函数
- [ ] G3 `check-shared-sync` ALL OK（新增 health-* 模块已配 sync）
- [ ] G4 无新增空 catch；PS1 带 BOM（若新增 sync 脚本）
- [ ] G5 `app.json` diff 仅新增 subPackages 条目（不动 tabBar/已有 pages），重编译后登录/首页/分包加载回归
- [ ] G6 FUNCTION-REGISTRY / CHANGELOG / deploy-log 已留痕（单独 docs 提交）
