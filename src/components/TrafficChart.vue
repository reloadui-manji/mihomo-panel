<script setup lang="ts">
import { computed } from 'vue'
import { formatSpeed } from '../format'

const props = defineProps<{
  up: number[]
  down: number[]
  /** Number of points the chart spans (one per second). */
  size: number
}>()

const WIDTH = 600
const HEIGHT = 160

const max = computed(() => Math.max(1024, ...props.up, ...props.down))

function path(values: number[]): string {
  if (!values.length) return ''
  const step = WIDTH / Math.max(1, props.size - 1)
  const offset = props.size - values.length
  return values
    .map((v, i) => {
      const x = (offset + i) * step
      const y = HEIGHT - (v / max.value) * (HEIGHT - 8)
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`
    })
    .join(' ')
}

const upPath = computed(() => path(props.up))
const downPath = computed(() => path(props.down))
</script>

<template>
  <div class="chart">
    <div class="legend">
      <span><i class="swatch down"></i>下载</span>
      <span><i class="swatch up"></i>上传</span>
      <span class="muted">峰值 {{ formatSpeed(max) }}</span>
    </div>
    <svg :viewBox="`0 0 ${WIDTH} ${HEIGHT}`" preserveAspectRatio="none" role="img" aria-label="最近一分钟的流量">
      <line v-for="i in 3" :key="i" x1="0" :x2="WIDTH" :y1="(HEIGHT / 4) * i" :y2="(HEIGHT / 4) * i" class="grid-line" />
      <path :d="downPath" class="line down" />
      <path :d="upPath" class="line up" />
    </svg>
  </div>
</template>

<style scoped>
.chart svg {
  width: 100%;
  height: 160px;
  display: block;
}

.legend {
  display: flex;
  gap: 16px;
  font-size: 12px;
  margin-bottom: 8px;
}

.swatch {
  display: inline-block;
  width: 10px;
  height: 3px;
  border-radius: 2px;
  margin-right: 6px;
  vertical-align: middle;
}

.swatch.up,
.line.up {
  background: var(--up);
  stroke: var(--up);
}

.swatch.down,
.line.down {
  background: var(--down);
  stroke: var(--down);
}

.line {
  fill: none;
  stroke-width: 2;
  vector-effect: non-scaling-stroke;
  stroke-linejoin: round;
}

.grid-line {
  stroke: var(--border);
  stroke-width: 1;
  vector-effect: non-scaling-stroke;
}
</style>
