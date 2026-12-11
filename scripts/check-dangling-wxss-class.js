#!/usr/bin/env node
/**
 * check-dangling-wxss-class.js — WXML 引用类必须在 WXSS 有定义（悬空类门禁，P3-69）
 *
 * 事故背景（2026-12-11）：
 *   partner-detail.wxml:15 引用 .pd__avatar-img，但 partner-detail.wxss 全文无此规则，
 *   <image> 回退默认 320×240 且被 flex 挤压成窄高形，海报头像溢出撑爆头部卡（v1.6.55 才补齐）。
 *   check-avatar-binding 只防「avatar 渲染成文本节点」，不防悬空类 —— 本门禁补盲区。
 *
 * 判定口径（与 check-silent-catch 同款「存量基线 + 禁新增」）：
 *   - 违规 = WXML 引用的类在任何 wxss / JS '.foo' 查询钩子 / 白名单中都找不到定义，
 *     且不在 dangling-class-baseline.json 存量基线内 → FAIL（exit 1）。
 *   - 基线内违规 → 提示存量计数，exit 0；清掉一处后跑 --update 收窄基线。
 *   - 新增悬空类（如本轮 pd__avatar-img）立即被拦。
 *
 * 解析规则：
 *   1. 定义池 = miniprogram 下全部 .wxss 的 .foo 选择器（剥离注释与 url(...)，含
 *      miniprogram_npm 以放行第三方组件类）+ 全部 .js 中 '.foo' 形式字符串
 *      （createSelectorQuery 等 DOM 查询钩子）+ 白名单 EXEMPT。
 *   2. 引用池 = 全部业务 WXML 的 class / hover-class 属性（hover-class="none" 为微信
 *      保留值，豁免）。按空白拆 token 后三分法：
 *      - 纯静态 token → 必须命中定义池；
 *      - token 含 {{...}}：仅查**三元结果侧**的字符串字面量（条件侧字面量是比较值
 *        不是类名，如 {{gender_pref === '不限' ? 'is-on' : ''}} 只查 is-on）；
 *        含数据绑定标识符的表达式（{{item.cls}}）与动态前缀残余（op__node--{{x}}）
 *        记 dynamic 豁免。
 *   3. 嵌套三元（a ? 'x' : b ? 'y' : 'z'）按顶层 ? 递归拆解。
 *
 * 已知边界：只拦「任何 wxss 都没定义」；不拦「定义在错误作用域」（styleIsolation
 * 隔离致组件内不生效），留观察。基线刷新属显式评审动作：--update 后必须 review diff。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', 'miniprogram');
const BASELINE = path.resolve(__dirname, 'dangling-class-baseline.json');
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', '.tmp']);
const CLASS_ATTR_RE = /(?<![\w-])(hover-class|class)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
const EXPR_RE = /\{\{([\s\S]*?)\}\}/g;
const STR_LIT_RE = /(['"])((?:(?!\1)[^\\])*)\1/g;
const WXSS_CLASS_RE = /\.([A-Za-z_][A-Za-z0-9_-]*)/g;
const JS_SELECTOR_RE = /['"]\.([A-Za-z_][A-Za-z0-9_-]*)['"]/g;
const EXT_CLASSES_RE = /externalClasses\s*:\s*\[([^\]]*)\]/g;
const IDENT_RE = /[A-Za-z_$][A-Za-z0-9_$]*/g;

// 白名单豁免（逐条带依据；新增前先人工核实类名的真实来源）
const EXEMPT = new Set([
  'none', // hover-class="none" = 微信保留值，表示禁用悬停态
]);

function walk(dir, exts, out) {
  for (const name of fs.readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const full = path.join(dir, name);
    const stat = fs.statSync(full);
    if (stat.isDirectory()) walk(full, exts, out);
    else if (exts.some((e) => name.endsWith(e))) out.push(full);
  }
  return out;
}

function lineOf(text, index) {
  let line = 1;
  for (let i = 0; i < index; i++) if (text.charCodeAt(i) === 10) line++;
  return line;
}

// 找顶层（括号深度 0）字符：'?' 或 ':'，引号/括号内跳过
function topLevelChar(expr, target, from) {
  let depth = 0, quote = null;
  for (let i = from || 0; i < expr.length; i++) {
    const ch = expr[i];
    if (quote) { if (ch === quote) quote = null; continue; }
    if (ch === '\'' || ch === '"') { quote = ch; continue; }
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth--;
    else if (ch === target && depth === 0) return i;
  }
  return -1;
}

// 从表达式提取「类名候选」字面量：只取三元结果侧（consequent/alternate），
// 条件侧字面量是比较值不是类名（{{gender_pref === '不限' ? 'is-on' : ''}} 只查 is-on）。
// 嵌套三元/括号内三元递归拆解；纯数据绑定（{{item.cls}}）不可静态验证 → 整段豁免。
function resultLiterals(expr, out) {
  const q = topLevelChar(expr, '?');
  if (q === -1) {
    const lits = [];
    const cleaned = expr.replace(STR_LIT_RE, (all, _q, body) => { lits.push(body); return ' '; });
    IDENT_RE.lastIndex = 0;
    if (IDENT_RE.test(cleaned)) return out; // 数据绑定 → 动态豁免
    for (const l of lits) out.push(l);
    return out;
  }
  const colonIdx = topLevelChar(expr, ':', q + 1);
  if (colonIdx === -1) {
    resultLiterals(expr.slice(q + 1), out); // 异常形态兜底：整段按结果侧处理
  } else {
    resultLiterals(expr.slice(q + 1, colonIdx), out); // consequent
    resultLiterals(expr.slice(colonIdx + 1), out);    // alternate（可含嵌套三元）
  }
  return out;
}

// ── 定义池 ──
const defs = new Set(EXEMPT);
let wxssCount = 0;
for (const file of walk(ROOT, ['.wxss'], [])) {
  wxssCount++;
  let text = fs.readFileSync(file, 'utf8');
  text = text.replace(/\/\*[\s\S]*?\*\//g, ' '); // 剥离注释
  text = text.replace(/url\([^)]*\)/g, ' ');     // 剥离 url(...)（防云存储域名误判）
  WXSS_CLASS_RE.lastIndex = 0;
  let m;
  while ((m = WXSS_CLASS_RE.exec(text))) defs.add(m[1]);
}
let jsCount = 0;
for (const file of walk(ROOT, ['.js'], [])) {
  const text = fs.readFileSync(file, 'utf8');
  JS_SELECTOR_RE.lastIndex = 0;
  let m;
  while ((m = JS_SELECTOR_RE.exec(text))) { defs.add(m[1]); jsCount++; }
  // externalClasses: ['ext-class', ...] 声明（组件外部样式钩子，引用时无 '.' 前缀）
  EXT_CLASSES_RE.lastIndex = 0;
  let ext;
  while ((ext = EXT_CLASSES_RE.exec(text))) {
    for (const c of ext[1].split(',')) {
      const name = c.trim().replace(/^['"]|['"]$/g, '');
      if (name) { defs.add(name); jsCount++; }
    }
  }
}

// ── 存量基线（file::cls 对，行号漂移免疫）──
let baseline = new Set();
if (fs.existsSync(BASELINE)) {
  const j = JSON.parse(fs.readFileSync(BASELINE, 'utf8'));
  baseline = new Set(j.items || []);
}

// ── 引用池：业务 WXML class / hover-class 属性 ──
const wxmlFiles = walk(ROOT, ['.wxml'], []).filter((f) => !f.includes(`${path.sep}miniprogram_npm${path.sep}`));
const violations = [];
let staticTokens = 0, dynamicExpr = 0;

for (const file of wxmlFiles) {
  const text = fs.readFileSync(file, 'utf8');
  const rel = path.relative(path.resolve(ROOT, '..'), file).replace(/\\/g, '/');
  CLASS_ATTR_RE.lastIndex = 0;
  let attr;
  while ((attr = CLASS_ATTR_RE.exec(text))) {
    const value = attr[2] !== undefined ? attr[2] : attr[3];
    const line = lineOf(text, attr.index);
    // ① 逐个 {{...}} 表达式：查三元结果侧字面量（候选必须命中定义池）
    EXPR_RE.lastIndex = 0;
    let expr;
    while ((expr = EXPR_RE.exec(value))) {
      dynamicExpr++;
      for (const cls of resultLiterals(expr[1], [])) {
        for (const c of cls.split(/\s+/)) {
          if (!c) continue;
          staticTokens++;
          if (!defs.has(c) && !EXEMPT.has(c)) {
            violations.push({ file: rel, line, cls: c, src: 'expr' });
          }
        }
      }
    }
    // ② 静态 token：插值替换为占位符后再按空白拆 —— 含占位符的 token
    //    （动态前缀 op__node--{{x}}）无法静态验证，豁免；纯静态 token 必查
    const working = value.replace(EXPR_RE, '\u0000');
    for (const tok of working.split(/\s+/)) {
      if (!tok || tok.includes('\u0000')) continue;
      staticTokens++;
      if (!defs.has(tok) && !EXEMPT.has(tok)) {
        violations.push({ file: rel, line, cls: tok, src: 'static' });
      }
    }
  }
}

const keyOf = (v) => v.file + '::' + v.cls;
const fresh = violations.filter((v) => !baseline.has(keyOf(v)));
const legacy = violations.length - fresh.length;

if (process.argv.includes('--update')) {
  const items = [...new Set(violations.map(keyOf))].sort();
  const payload = {
    note: '悬空类存量基线（check-dangling-wxss-class.js 禁新增口径，同 check-silent-catch）；键=文件::类名。刷新须 review diff 并在 commit 写明理由。',
    updated_at: new Date().toISOString().slice(0, 10),
    count: items.length,
    items
  };
  fs.writeFileSync(BASELINE, JSON.stringify(payload, null, 2) + '\n');
  console.log('[check-dangling-wxss-class] 基线已刷新: ' + items.length + ' 项（更新前基线 ' + baseline.size + ' 项）——请 review diff');
  process.exit(0);
}

if (fresh.length) {
  console.error('[check-dangling-wxss-class] FAIL: 新增悬空类 ' + fresh.length + ' 处（基线外）');
  for (const v of fresh) {
    console.error('  ' + v.file + ':' + v.line + '  .' + v.cls + '  (' + (v.src === 'expr' ? '插值字面量' : '静态 token') + ')');
  }
  console.error('修复口径：①在对应 wxss 补规则（如头像图宽高 100% 四要素模式）；②确属 JS 动态拼类 → 在 JS 用 \'.foo\' 选择器；③确需豁免 → EXEMPT 白名单（带依据）或评审后入基线。');
  process.exit(1);
}
console.log('[check-dangling-wxss-class] OK: ' + wxmlFiles.length + ' 个 WXML，静态 token ' + staticTokens + ' / dynamic 表达式 ' + dynamicExpr + '，新增悬空类 0；存量基线 ' + legacy + ' 处（dangling-class-baseline.json，禁新增）');
