<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Connection } from '../api/mihomo'
import worldSvg from '../assets/world.svg?raw'
import { destinationRegion, type Region } from '../geoip'

const worldPath = (name: string) =>
  worldSvg.match(new RegExp(`<path class="${name}"[^>]*\\bd="([^"]+)"`))?.[1] ?? ''
const WORLD_GRID = worldPath('grid')
const WORLD_LAND = worldPath('land')

const props = defineProps<{ connections: Connection[] }>()
const selected = ref('')

const destinations = computed(() => {
  const counts = new Map<Region, number>()
  let unknown = 0
  for (const connection of props.connections) {
    const region = destinationRegion(connection)
    if (region) counts.set(region, (counts.get(region) ?? 0) + 1)
    else unknown++
  }
  const places = [...counts].map(([region, count]) => ({ ...region, count }))
  places.sort((a, b) => b.count - a.count || a.code.localeCompare(b.code))
  return { places, unknown }
})

const active = computed(() => {
  const { places } = destinations.value
  return places.find((p) => p.code === selected.value) ?? places[0]
})

// The source is a schematic device below the map, not a guessed client location.
function arc(x: number, y: number) {
  const dx = x - 480
  const bend = Math.sign(dx) * Math.min(0.27, Math.abs(dx) / 800)
  const cx = (480 + x) / 2 - (394 - y) * bend
  const cy = (394 + y) / 2 - dx * bend
  return `M480 394 Q${cx} ${cy} ${x} ${y}`
}
</script>

<template>
  <details class="card connection-map" open>
    <summary>
      <h2>连接地图</h2>
      <span>{{ destinations.places.length }} 个国家和地区 · {{ connections.length }} 条连接</span>
      <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
        <path d="m3 6 5 5 5-5" fill="none" stroke="currentColor" stroke-width="1.5" />
      </svg>
    </summary>
    <div class="map-body">
      <div class="plot">
        <svg viewBox="0 0 960 440" role="img" aria-label="来源设备到目标 IP 所在国家和地区的连线">
          <path class="map-grid" stroke-width=".8" :d="WORLD_GRID" />
          <path class="map-land" stroke-linejoin="round" :d="WORLD_LAND" />
          <path
            v-for="p in destinations.places"
            :key="p.code"
            :d="arc(p.x, p.y)"
            class="route"
            :class="{ active: p === active }"
          />
          <g
            v-for="p in destinations.places"
            :key="p.code"
            :transform="`translate(${p.x} ${p.y})`"
            class="point"
            :class="{ active: p === active }"
            @pointerenter="selected = p.code"
            @click="selected = p.code"
          >
            <title>{{ p.name }} · {{ p.count }} 条连接</title>
            <circle r="13" opacity=".2" />
            <circle r="6" stroke="var(--surface)" stroke-width="2.5" />
          </g>
        </svg>
        <span
          v-if="active"
          class="callout"
          :style="{ '--x': `${active.x / 9.6}cqw`, top: `${active.y / 4.4}%` }"
        >{{ active.name }} · {{ active.count }}</span>
        <span v-if="active" class="origin">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true">
            <rect x="1.5" y="2.5" width="13" height="9" rx="1.5" />
            <path d="M8 12v2m-4 0h8" />
          </svg>
          来源设备
        </span>
      </div>
      <div class="ranking">
        <div class="labels"><span>目标国家 / 地区</span><span>连接数</span></div>
        <div v-if="active" class="places">
          <button
            v-for="p in destinations.places"
            :key="p.code"
            :aria-pressed="p === active"
            @click="selected = p.code"
            @focus="selected = p.code"
            @pointerenter="selected = p.code"
          >
            <span class="code">{{ p.code }}</span>
            <span class="name">{{ p.name }}</span>
            <span>{{ p.count }}</span>
            <i :style="{ width: `${100 * p.count / destinations.places[0].count}%` }"></i>
          </button>
        </div>
        <span v-else class="message">{{ connections.length ? '暂无可定位的目标 IP' : '暂无活动连接' }}</span>
        <div v-if="destinations.unknown" class="labels unknown" title="包含内网地址、没有目标 IP 或缺少地区信息的连接">
          <span>未定位</span><span>{{ destinations.unknown }}</span>
        </div>
      </div>
    </div>
  </details>
</template>

<style scoped>
.connection-map {
  container-type: inline-size;
}

summary,
.labels {
  display: flex;
  gap: 10px;
  align-items: center;
  color: var(--text-2);
  font-size: 12px;
}

summary {
  cursor: pointer;
  list-style: none;
}

summary::-webkit-details-marker {
  display: none;
}

h2 {
  color: var(--text);
}

summary svg {
  margin-left: auto;
}

details[open] summary svg {
  transform: rotate(180deg);
}

.map-body {
  display: grid;
  grid-template-columns: minmax(0, 1fr) max(25%, 210px);
  gap: 24px;
  margin-top: 12px;
}

.plot {
  container-type: inline-size;
  width: 100%;
  max-width: 880px;
  margin: auto;
  position: relative;
}

.plot > svg {
  display: block;
  width: 100%;
}

.map-grid {
  fill: none;
  stroke: var(--map-grid);
}

.map-land {
  fill: var(--map-land);
  stroke: var(--map-stroke);
}

.route {
  fill: none;
  stroke: var(--accent);
  stroke-width: 1.4;
  vector-effect: non-scaling-stroke;
  opacity: .65;
}

.point {
  cursor: pointer;
  fill: var(--accent);
}

.point.active circle:first-of-type {
  r: 18px;
}

.route.active {
  stroke-width: 2;
  opacity: 1;
}

.callout,
.origin {
  position: absolute;
  display: flex;
  align-items: center;
  gap: 5px;
  transform: translate(clamp(0px, var(--x) - 50%, 100cqw - 100%), -100%);
  margin-top: -9px;
  pointer-events: none;
  border-radius: 6px;
  font-size: 12px;
  padding: 3px 8px;
  white-space: nowrap;
  background: var(--accent);
  color: var(--on-accent);
}

.origin {
  top: 89.55%;
  left: 50%;
  transform: translate(-50%, -50%);
  margin-top: 0;
  background: var(--text);
  color: var(--surface);
}

.ranking {
  display: flex;
  flex-direction: column;
  min-height: 0;
  font-variant-numeric: tabular-nums;
}

.labels {
  justify-content: space-between;
  padding: 4px 8px;
}

.places {
  flex: 1;
  height: 0;
  overflow: auto;
}

.places button {
  display: grid;
  grid-template-columns: 26px 1fr auto;
  gap: 8px;
  align-items: center;
  width: 100%;
  text-align: left;
  border: 0;
  padding: 8px;
  font-size: 13px;
  position: relative;
}

.places button[aria-pressed="true"] {
  color: var(--accent);
  background: var(--accent-soft);
}

.places button:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}

.code {
  font-size: 11px;
  color: var(--text-2);
}

.name {
  overflow: hidden;
  text-overflow: ellipsis;
}

.places i {
  position: absolute;
  bottom: 0;
  height: 2px;
  border-radius: 2px;
  background: var(--accent);
  opacity: .5;
}

.unknown {
  margin-top: 4px;
}

.message {
  margin: auto;
  color: var(--text-2);
}

@container (max-width: 690px) {
  .map-body {
    grid-template-columns: 1fr;
    gap: 12px;
  }

  .places {
    flex: auto;
    height: auto;
    max-height: 148px;
  }

  .point circle:last-child {
    r: 8px;
  }
}
</style>
