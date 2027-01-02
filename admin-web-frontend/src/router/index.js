// router/index.js · fail-closed 权限路由 · 对齐蓝图 8 菜单 21 页
import { createRouter, createWebHashHistory } from 'vue-router';

const routes = [
  { path: '/login', component: () => import('../views/Login.vue'), meta: { noAuth: true } },
  {
    path: '/',
    component: () => import('../views/Layout.vue'),
    redirect: '/dashboard',
    children: [
      // ── 1. 工作台 ──
      { path: 'dashboard', component: () => import('../views/Dashboard.vue'), meta: { title: '工作台' } },

      // ── 2. 订单与履约 ──
      { path: 'orders', component: () => import('../views/Orders.vue'), meta: { title: '订单列表' } },
      { path: 'dispute', component: () => import('../views/Dispute.vue'), meta: { title: '纠纷处理' } },
      { path: 'no-show', component: () => import('../views/NoShow.vue'), meta: { title: '爽约申诉' } },
      { path: 'safety-log', component: () => import('../views/SafetyLog.vue'), meta: { title: '安全报备' } },
      { path: 'insurance', component: () => import('../views/Insurance.vue'), meta: { title: '保险记录' } },

      // ── 3. 用户与耍伴 ──
      { path: 'users', component: () => import('../views/Users.vue'), meta: { title: '发单用户' } },
      { path: 'partners', component: () => import('../views/Partners.vue'), meta: { title: '耍伴管理' } },
      { path: 'review', component: () => import('../views/Review.vue'), meta: { title: '耍伴审核' } },
      { path: 'partner-profile-review', component: () => import('../views/PartnerProfileReview.vue'), meta: { title: '资料审核' } },

      // ── 4. 财务与资产 ──
      { path: 'finance', component: () => import('../views/Finance.vue'), meta: { title: '财务与资产' } },

      // ── 5. 内容中心 ──
      { path: 'demand', component: () => import('../views/Demand.vue'), meta: { title: '需求广场' } },
      { path: 'blog', component: () => import('../views/Blog.vue'), meta: { title: '博客管理' } },
      { path: 'comment', component: () => import('../views/Comment.vue'), meta: { title: '评论管理' } },

      // ── 6. 安全与风控 ──
      { path: 'report', component: () => import('../views/Report.vue'), meta: { title: '举报处理' } },
      { path: 'conversation', component: () => import('../views/Conversation.vue'), meta: { title: '会话监管' } },
      { path: 'kefu', component: () => import('../views/Kefu.vue'), meta: { title: '客服工作台' } },
      { path: 'audit', component: () => import('../views/Audit.vue'), meta: { title: '行为审计' } },

      // ── 6.5 区域联营（2027-01-02 P0 技术遗留补齐：前端接线） ──
      { path: 'region-admin', component: () => import('../views/RegionAdmin.vue'), meta: { title: '区域运营' } },
      { path: 'partner-admin', component: () => import('../views/PartnerAdmin.vue'), meta: { title: '合作方管理（区域联营）' } },
      { path: 'region-ops', component: () => import('../views/RegionOpsCenter.vue'), meta: { title: '区域看板/导出/工单' } },
      { path: 'region-settlement', component: () => import('../views/RegionSettlement.vue'), meta: { title: '区域结算与对账' } },

      // ── 7. 运营配置 ──
      { path: 'config', redirect: '/operations' },  // 旧入口跳转
      { path: 'operations', component: () => import('../views/Operations.vue'), meta: { title: '运营配置' } },
      // 2026-12-12 试点管控独立页(量级控制 + 范围说明)
      { path: 'pilot', component: () => import('../views/Pilot.vue'), meta: { title: '试点管控' } },
      { path: 'reason-types', component: () => import('../views/ReasonTypes.vue'), meta: { title: '理由文案' } },
      { path: 'config-log', component: () => import('../views/ConfigLog.vue'), meta: { title: '参数变更日志' } },
      { path: 'legal', component: () => import('../views/Legal.vue'), meta: { title: '法律合规' } },
      { path: 'exam', component: () => import('../views/Exam.vue'), meta: { title: '认证考试管理' } },

      // ── 8. 系统管理 ──
      { path: 'notice', component: () => import('../views/Notice.vue'), meta: { title: '通知群发' } },
      { path: 'export', component: () => import('../views/Export.vue'), meta: { title: '导出任务' } },
      { path: 'accounts', component: () => import('../views/Accounts.vue'), meta: { title: '账号管理', r1Only: true } },
    ]
  }
];

const router = createRouter({ history: createWebHashHistory(), routes });

// fail-closed: 未登录(无 admin_web_key 且无账号 token)所有路径 → login
router.beforeEach((to, _from, next) => {
  const key = localStorage.getItem('admin_web_key');
  const token = localStorage.getItem('admin_token');
  const authed = !!(key || token);
  if (!to.meta.noAuth && !authed) { next('/login'); return; }
  // R1 专属页(账号管理): 非 R1 fail-closed 回工作台(对齐 Legal.vue 口径; key 模式无 admin_role 缺省即 R1)
  if (to.meta.r1Only && (localStorage.getItem('admin_role') || 'R1') !== 'R1') { next('/dashboard'); return; }
  if (to.path === '/login' && authed) next('/dashboard');
  else next();
});

export default router;
