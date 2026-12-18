import { createRouter, createWebHashHistory } from 'vue-router'
import { activeBackend, backendFromLocation, saveBackend } from './api/backend'

// Hash history: works from any sub-path (mihomo external-ui, GitHub Pages)
// without server-side rewrites.
export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', name: 'overview', component: () => import('./views/OverviewView.vue'), meta: { title: '概览' } },
    { path: '/proxies', name: 'proxies', component: () => import('./views/ProxiesView.vue'), meta: { title: '代理' } },
    { path: '/connections', name: 'connections', component: () => import('./views/ConnectionsView.vue'), meta: { title: '连接' } },
    { path: '/rules', name: 'rules', component: () => import('./views/RulesView.vue'), meta: { title: '规则' } },
    { path: '/logs', name: 'logs', component: () => import('./views/LogsView.vue'), meta: { title: '日志' } },
    { path: '/config', name: 'config', component: () => import('./views/ConfigView.vue'), meta: { title: '配置' } },
    { path: '/setup', name: 'setup', component: () => import('./views/SetupView.vue'), meta: { title: '后端' } },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
})

const fromLink = backendFromLocation()
if (fromLink) saveBackend(fromLink)

router.beforeEach((to) => {
  if (to.name !== 'setup' && !activeBackend.value) return { name: 'setup' }
})

router.afterEach((to) => {
  const title = to.meta.title as string | undefined
  document.title = title ? `${title} · mihomo panel` : 'mihomo panel'
})
