#!/usr/bin/env node
/**
 * check-avatar-binding.js — 头像字段渲染约束（防「字号不统一」类事故）
 *
 * 事故背景（2026-12-11）：
 *   消息页 .msg__avatar 是 88rpx 的 emoji 文本圆框，但 message.js 放行了 cloud:// fileID，
 *   照片头像的整串 fileID（avatar/1796…）被当作文本渲染，无溢出约束 → 撑爆卡片、字号巨大。
 *
 * 约束规则（对本仓库全部 WXML 强制）：
 *   1. 名字含 avatar 的字段禁止出现在元素文本节点（`>…{{expr}}…<`）——文本节点只允许
 *      emoji/图标类字段，且必须以 _icon / _emoji 结尾（如 avatar_icon）。
 *   2. 头像图只允许走属性位：`<image src="{{…avatar…}}" mode="aspectFill">`（image 原生支持 cloud:// fileID）。
 *   3. 违规即失败并打印 文件:行号，禁止提交。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', 'miniprogram');
const SKIP_DIRS = new Set(['node_modules', 'miniprogram_npm', '.git', 'dist', '.tmp']);
const TEXT_NODE_RE = />([^<>]*\{\{[\s\S]*?\}\}[^<>]*)</g;
const EXPR_RE = /\{\{([\s\S]*?)\}\}/g;
const IDENT_RE = /[A-Za-z_$][A-Za-z0-9_$]*/g;
const AVATAR_WORD_RE = /avatar/i;
const ICON_SUFFIX_RE = /(_icon|_emoji)$/i;

function walk(dir, out) {
  for (const name of fs.readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const full = path.join(dir, name);
    const stat = fs.statSync(full);
    if (stat.isDirectory()) walk(full, out);
    else if (name.endsWith('.wxml')) out.push(full);
  }
  return out;
}

function lineOf(text, index) {
  let line = 1;
  for (let i = 0; i < index; i++) if (text.charCodeAt(i) === 10) line++;
  return line;
}

const files = walk(ROOT, []);
const violations = [];

for (const file of files) {
  const text = fs.readFileSync(file, 'utf8');
  TEXT_NODE_RE.lastIndex = 0;
  let node;
  while ((node = TEXT_NODE_RE.exec(text))) {
    const segment = node[1];
    const segStart = node.index + 1;
    EXPR_RE.lastIndex = 0;
    let m;
    while ((m = EXPR_RE.exec(segment))) {
      const expr = m[1];
      IDENT_RE.lastIndex = 0;
      let id;
      while ((id = IDENT_RE.exec(expr))) {
        const name = id[0];
        if (!AVATAR_WORD_RE.test(name)) continue;
        if (ICON_SUFFIX_RE.test(name)) continue; // avatar_icon / avatar_emoji 允许
        violations.push({
          file: path.relative(path.resolve(ROOT, '..'), file),
          line: lineOf(text, segStart + m.index),
          name,
          expr: expr.trim().slice(0, 80)
        });
      }
    }
  }
}

if (violations.length) {
  console.error('[check-avatar-binding] FAIL: 头像字段被当作文本渲染 ' + violations.length + ' 处');
  for (const v of violations) {
    console.error('  ' + v.file + ':' + v.line + '  ' + v.name + '  →  {{' + v.expr + '}}');
  }
  console.error('修复口径：文本节点用 {{xxx_icon}}（emoji）；头像图改用 <image src="{{...avatar...}}" mode="aspectFill">。');
  process.exit(1);
}
console.log('[check-avatar-binding] OK: ' + files.length + ' 个 WXML，未发现头像文本渲染');
