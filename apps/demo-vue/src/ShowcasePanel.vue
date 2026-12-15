<script setup lang="ts">
import { StramienChart } from '@stramien/charts/vue';
import { type GridApi, type GridDensity, type GridOptions, StramienGrid } from '@stramien/vue';
import { computed, onBeforeUnmount, ref, shallowRef } from 'vue';
import { DEMO_THEME_BASE, type DemoThemeId, getDemoThemeClass } from './demo-data';
import {
  type AnyRow,
  INSTANT_SAMPLE,
  parseInstantJson,
  REGION_CHART_REFERENCE_LINES,
  REGION_CHART_TITLE,
  REGION_CHART_VALUES,
  SHOWCASES,
  showcaseHeightMode,
  showcaseOptions,
} from './showcases';

const props = defineProps<{
  id: string;
  theme: DemoThemeId;
  density: GridDensity;
  /** Phone layout: the "try this" list starts closed and the grid takes its rows' height. */
  narrow: boolean;
}>();
const sc = SHOWCASES.find((s) => s.id === props.id)!;

const rows = ref<Record<string, unknown>[] | null>(null);
const json = ref(INSTANT_SAMPLE);
const error = ref('');
const version = ref(0);
const showcaseApi = shallowRef<GridApi<AnyRow> | null>(null);
const options = computed(
  () => showcaseOptions(sc, rows.value ? { rowData: rows.value } : {}) as GridOptions<AnyRow>,
);

let stop: (() => void) | null = null;
function onGridReady(e: { api: GridApi<AnyRow> }): void {
  stop?.();
  stop = sc.start?.(e.api) ?? null;
  showcaseApi.value = e.api;
}
onBeforeUnmount(() => stop?.());

function showJson(): void {
  const parsed = parseInstantJson(json.value);
  if ('error' in parsed) {
    error.value = parsed.error;
    return;
  }
  error.value = '';
  rows.value = parsed.rows;
  // A fresh grid: the columns are picked again from the new rows
  version.value++;
}
</script>

<template>
  <div role="region" :aria-labelledby="`tab-btn-${id}`">
    <div class="demo-showcase-intro">
      <h2>{{ sc.title }}</h2>
      <details class="demo-try" :open="!narrow">
        <summary>{{ sc.tagline }}</summary>
        <ul>
          <li v-for="tip in sc.tryThis" :key="tip">{{ tip }}</li>
        </ul>
      </details>
    </div>
    <div v-if="id === 'instant'" class="demo-instant">
      <textarea v-model="json" spellcheck="false" aria-label="JSON rows" />
      <div class="demo-instant-actions">
        <button type="button" class="demo-btn-primary" @click="showJson">Show in Grid</button>
        <span role="alert">{{ error }}</span>
      </div>
    </div>
    <div
      v-if="id === 'charts' && showcaseApi"
      class="demo-charts-deck"
      :class="getDemoThemeClass(theme)"
    >
      <StramienChart
        :api="showcaseApi"
        type="column"
        :title="REGION_CHART_TITLE"
        category="region"
        :values="REGION_CHART_VALUES"
        :reference-lines="REGION_CHART_REFERENCE_LINES"
        :height="220"
        click-action="filter"
      />
      <StramienChart
        :api="showcaseApi"
        type="donut"
        title="Revenue Share by Product"
        category="product"
        :values="['revenue']"
        :height="220"
        click-action="filter"
      />
    </div>
    <section
      class="demo-showcase-grid"
      :class="[{ 'demo-showcase-grid-fit': sc.fitContent }, getDemoThemeClass(theme)]"
    >
      <StramienGrid
        :key="version"
        v-bind="options"
        :height-mode="showcaseHeightMode(sc, narrow)"
        :theme="DEMO_THEME_BASE[theme]"
        :density="density"
        @grid-ready="onGridReady"
      />
    </section>
  </div>
</template>
