<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, watch } from 'vue'
import { api, type Rule, type RuleProvider } from '../api/mihomo'
import { toast } from '../composables/toast'
import { useBackendTask } from '../composables/useBackendTask'

const task = useBackendTask()
const rules = shallowRef<Rule[]>([])
const providers = ref<RuleProvider[]>([])
const remote = computed(() => providers.value.filter((p) => p.vehicleType === 'HTTP'))
const search = ref('')
const loading = ref(false)
const updating = ref<string | null>(null)
const busy = computed(() => loading.value || updating.value !== null)
/** Rendering tens of thousands of rows at once is slow, so show them in pages. */
const PAGE = 500
const limit = ref(PAGE)

async function load() {
  loading.value = true
  try {
    const [r, p] = await Promise.all([api.rules(), api.ruleProviders()])
    rules.value = r.rules
    providers.value = Object.values(p.providers).sort((a, b) => a.name.localeCompare(b.name))
  } catch (error) {
    if (task.current()) toast(error instanceof Error ? error.message : String(error), 'error')
  } finally {
    loading.value = false
  }
}

onMounted(load)

watch(search, () => (limit.value = PAGE))

const matches = computed(() => {
  const q = search.value.trim().toLowerCase()
  if (!q) return null
  const indices: number[] = []
  const list = rules.value
  for (let index = 0; index < list.length; index++) {
    const rule = list[index]
    if (
      rule.type.toLowerCase().includes(q) ||
      rule.payload.toLowerCase().includes(q) ||
      rule.proxy.toLowerCase().includes(q)
    ) indices.push(index)
  }
  return indices
})

const count = computed(() => matches.value?.length ?? rules.value.length)
const visible = computed(() => {
  const list = rules.value
  if (!matches.value) return list.slice(0, limit.value).map((rule, index) => ({ index, rule }))
  return matches.value.slice(0, limit.value).map((index) => ({ index, rule: list[index] }))
})

async function update(list: RuleProvider[]) {
  if (busy.value) return
  const failed: string[] = []
  for (const { name } of list) {
    if (!task.current()) return
    updating.value = name
    try {
      await api.updateRuleProvider(name)
    } catch (error) {
      failed.push(`${name}（${error instanceof Error ? error.message : String(error)}）`)
    }
  }
  if (!task.current()) return
  updating.value = null
  const updated = list.length - failed.length
  if (failed.length) toast(`已更新 ${updated} 个规则集，失败：${failed.join('、')}`, 'error')
  else toast(list.length === 1 ? `${list[0].name} 已更新` : `已更新 ${updated} 个规则集`)
  if (updated) await load()
}
</script>

<template>
  <div class="page">
    <div class="page-header">
      <h1>规则 <span class="muted count">{{ rules.length }}</span></h1>
      <div class="toolbar">
        <input v-model="search" placeholder="搜索类型、内容、策略" class="search" />
        <button :disabled="busy" @click="load">{{ loading ? '刷新中…' : '刷新' }}</button>
      </div>
    </div>

    <section v-if="providers.length" class="card">
      <div class="page-header section-header">
        <h2>规则集合（rule-providers）</h2>
        <button v-if="remote.length" class="small" :disabled="busy" @click="update(remote)">更新全部远程规则集</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>名称</th>
              <th>行为</th>
              <th>来源</th>
              <th>规则数</th>
              <th>更新时间</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="p in providers" :key="p.name">
              <td>{{ p.name }}</td>
              <td><span class="badge">{{ p.behavior }}</span></td>
              <td><span class="badge">{{ p.vehicleType }}</span></td>
              <td>{{ p.ruleCount }}</td>
              <td class="muted">{{ p.updatedAt ? new Date(p.updatedAt).toLocaleString() : '' }}</td>
              <td>
                <button class="small" :disabled="busy" @click="update([p])">
                  {{ updating === p.name ? '更新中…' : '更新' }}
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <section class="card table-card">
      <p v-if="!visible.length" class="empty">{{ loading ? '加载中…' : '没有规则' }}</p>
      <div v-else class="table-wrap">
        <table class="stack-table">
          <thead>
            <tr>
              <th class="col-wide">#</th>
              <th>类型</th>
              <th>内容</th>
              <th>策略</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="{ rule, index } in visible" :key="index">
              <td class="muted col-wide">{{ index + 1 }}</td>
              <td data-label="类型"><span class="badge">{{ rule.type }}</span></td>
              <td class="wrap" data-label="内容">
                {{ rule.payload }}
                <span v-if="rule.size && rule.size > 0" class="muted">（{{ rule.size }} 条）</span>
              </td>
              <td data-label="策略">{{ rule.proxy }}</td>
            </tr>
          </tbody>
        </table>
        <div v-if="count > visible.length" class="more">
          <button @click="limit += PAGE">再显示 {{ Math.min(PAGE, count - visible.length) }} 条（共 {{ count }} 条）</button>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.count {
  font-size: 14px;
  font-weight: 400;
}


.section-header {
  margin-bottom: 8px;
}

.table-card {
  padding: 0;
}

.more {
  padding: 12px;
  text-align: center;
}
</style>
