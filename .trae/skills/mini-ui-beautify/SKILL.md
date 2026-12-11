---
name: mini-ui-beautify
description: 原生微信小程序存量项目UI美化——设计token收敛、交互细节、适配兼容、体验评分闭环。
---

# 原生微信小程序 UI 美化（存量项目）

## 适用场景
项目已开发完成，需统一视觉、补交互细节、修适配问题、跑上线前体验评分。

## 工作流（严格按顺序）
1. **扫描**：遍历所有 .wxss，列出硬编码十六进制色值、魔法间距数字，输出《问题清单》。
2. **建 token**：在 app.wxss 写入颜色/间距/圆角/阴影/字号 CSS 变量，并配 prefers-color-scheme 暗色块。
3. **逐页替换**：每个 page 的 wxss 改用 var(--*)，改完即在开发者工具自定义编译该页验收。
4. **交互补齐**：按钮加 hover-class（禁止手写重 hover）；列表/详情生成骨架屏；空数据出空状态组件。
5. **适配**：全局加 safe-top / safe-bottom；字号改相对单位；检查 line-height 倍数。
6. **体检**：跑 Audits + Trace，输出《性能清单》—— setData 合并、图片尺寸/WebP/lazy-load、阴影降级。
7. **真机复检**：刘海、安全区、暗色、微信字体放大、低网速骨架屏。

## 硬性约束
- 仅用 rpx；不引入未声明 npm 包；WeUI 需显式 @import。
- 动效只用 opacity / transform / CSS animation，不写 JS 逐帧。
- 点击区 ≥ 88rpx；颜色对比度满足 AA。
- setData 只传变化字段，禁止整列重设。
- 所有改动必须附：文件路径、改前/改后、需在开发者工具复检的项。

## 头像/定尺寸图渲染走查（2026-12-11 v1.6.52→55 头像溢出批次实证）
- **四要素模式**（缺一即布局失控风险）：①头像字段只走 `<image src>` 属性位，禁止渲染进文本节点（cloud:// fileID 可直接作 src）；②容器定死宽高 + border-radius + `overflow: hidden`；③img 设 `width/height: 100%`（不设则回退默认 320×240，被 flex 挤压成窄高形溢出）；④`mode="aspectFill"`。
- **悬空类走查**：WXML 引用的 class 必须在对应 WXSS 有定义（实证：partner-detail 的 `pd__avatar-img` 在 wxss 全文无规则，海报头像撑爆头部卡）。静态扫描法：grep WXML 的 `class="..."` 标识符 → 逐个到同页 wxss 确认存在。check-avatar-binding 门禁只防文本渲染，**不防悬空类**。
- **同族缺陷批次修复防漏项**：修同族 UI 缺陷（如某类头像位）禁止只修报障页——先全仓 grep 同类引用点（class 前缀/同字段）列清单逐个过，否则漏网页面真机才暴露（v1.6.52 修 3 处漏 partner-detail，v1.6.55 才补齐）。
