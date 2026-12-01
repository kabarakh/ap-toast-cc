<script setup lang="ts">
import { useFullscreen } from '@vueuse/core';
import { hierarchy, tree, type HierarchyPointNode } from 'd3-hierarchy';
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute } from 'vue-router';

import Button from 'primevue/button';

import { downloadPng, downloadSvg, serializeSvg } from './svg-export';
import type { UnlockTreeNode } from '@/domain/unlock-tree';

interface ChartNode {
  node: UnlockTreeNode | null;
  children: ChartNode[];
}

const props = withDefaults(defineProps<{ roots: UnlockTreeNode[]; highlightedIds?: ReadonlySet<number> }>(), {
  highlightedIds: () => new Set<number>(),
});
const { t, d } = useI18n();

const ROW_HEIGHT = 26;
const COLUMN_WIDTH = 230;
const MARGIN = 16;
const NODE_RADIUS = 6;
const LABEL_OFFSET = 10;
const CHARACTER_WIDTH = 7;
const LABEL_GAP = 6;
const MAX_LINK_START = COLUMN_WIDTH - 40;

const labelWidth = (name: string): number =>
  Math.min(MAX_LINK_START, LABEL_OFFSET + name.length * CHARACTER_WIDTH + LABEL_GAP);

const toChartNode = (node: UnlockTreeNode): ChartNode => ({ node, children: node.children.map(toChartNode) });

const layout = computed(() => {
  const root = hierarchy<ChartNode>({ node: null, children: props.roots.map(toChartNode) });
  const positioned = tree<ChartNode>().nodeSize([ROW_HEIGHT, COLUMN_WIDTH])(root);
  const nodes = positioned.descendants().filter((point) => point.data.node !== null);
  const minX = Math.min(0, ...nodes.map((point) => point.x));
  const maxX = Math.max(0, ...nodes.map((point) => point.x));
  const maxDepth = Math.max(1, ...nodes.map((point) => point.depth));
  const toX = (point: HierarchyPointNode<ChartNode>) => MARGIN + (point.depth - 1) * COLUMN_WIDTH;
  const toY = (point: HierarchyPointNode<ChartNode>) => MARGIN + point.x - minX;
  const byId = new Map(nodes.map((point) => [(point.data.node as UnlockTreeNode).id, point]));
  const linkPath = (source: HierarchyPointNode<ChartNode>, target: HierarchyPointNode<ChartNode>): string => {
    const sourceX = toX(source) + labelWidth(source.data.node?.name ?? '');
    const sourceY = toY(source);
    const targetX = toX(target);
    const targetY = toY(target);
    const middleX = (sourceX + targetX) / 2;
    return `M${sourceX},${sourceY} C${middleX},${sourceY} ${middleX},${targetY} ${targetX},${targetY}`;
  };
  return {
    width: MARGIN * 2 + maxDepth * COLUMN_WIDTH,
    height: MARGIN * 2 + maxX - minX,
    nodes: nodes.map((point) => ({ data: point.data.node as UnlockTreeNode, x: toX(point), y: toY(point) })),
    links: positioned
      .links()
      .filter((link) => link.source.data.node !== null)
      .map((link) => ({
        key: `${link.source.data.node?.id}-${link.target.data.node?.id}`,
        path: linkPath(link.source, link.target),
        partial: link.target.data.node?.kind === 'partial',
        forecast: link.target.data.node?.kind === 'locked',
        admin: link.target.data.node?.adminLink === true,
        missingSender: (link.target.data.node?.missingSender ?? null) !== null,
      })),
    otherLinks: nodes.flatMap((target) =>
      (target.data.node?.otherSenderIds ?? []).flatMap((senderId) => {
        const source = byId.get(senderId);
        return source ? [{ key: `${senderId}-${target.data.node?.id}-other`, path: linkPath(source, target) }] : [];
      }),
    ),
    alternativeLinks: nodes.flatMap((target) =>
      (target.data.node?.alternativeFinderIds ?? []).flatMap((finderId) => {
        const source = byId.get(finderId);
        return source
          ? [{ key: `${finderId}-${target.data.node?.id}-alternative`, path: linkPath(source, target) }]
          : [];
      }),
    ),
  };
});

const MIN_ZOOM = 0.05;
const MAX_ZOOM = 3;
const ZOOM_STEP = 1.25;

const frame = useTemplateRef<HTMLDivElement>('frame');
const scroller = useTemplateRef<HTMLDivElement>('scroller');
const chart = useTemplateRef<SVGSVGElement>('chart');
const { isFullscreen, isSupported: fullscreenSupported, toggle: toggleFullscreen } = useFullscreen(frame);
const route = useRoute();
const zoom = ref(1);
const exporting = ref(false);

const clampZoom = (value: number): number => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value));
const zoomIn = () => (zoom.value = clampZoom(zoom.value * ZOOM_STEP));
const zoomOut = () => (zoom.value = clampZoom(zoom.value / ZOOM_STEP));
const resetZoom = () => (zoom.value = 1);
const fitToView = () => {
  const element = scroller.value;
  if (!element) {
    return;
  }
  const availableWidth = element.clientWidth - 2;
  const availableHeight = element.clientHeight - 2;
  zoom.value = clampZoom(Math.min(1, availableWidth / layout.value.width, availableHeight / layout.value.height));
};

watch(isFullscreen, async () => {
  await nextTick();
  fitToView();
});

const fileName = (extension: string): string => `unlock-tree-${String(route.params.slug ?? 'room')}.${extension}`;

const exportMarkup = (): string | null => {
  const element = chart.value;
  if (!element) {
    return null;
  }
  const background = getComputedStyle(element).getPropertyValue('--p-content-background').trim() || '#ffffff';
  return serializeSvg(element, layout.value.width, layout.value.height, background);
};

const exportSvg = () => {
  const markup = exportMarkup();
  if (markup) {
    downloadSvg(markup, fileName('svg'));
  }
};

const exportPng = async () => {
  const markup = exportMarkup();
  if (!markup) {
    return;
  }
  exporting.value = true;
  try {
    await downloadPng(markup, layout.value.width, layout.value.height, fileName('png'));
  } finally {
    exporting.value = false;
  }
};

const tooltip = (node: UnlockTreeNode): string =>
  [
    node.name,
    node.game,
    node.discordName ?? '',
    t(`lockStatus.${node.lockStatus}`),
    node.unlockTime ? d(new Date(node.unlockTime), 'dateTime') : '',
    node.goaled ? t('unlockTree.goaled') : '',
    ...node.adminUnlocks.map((admin) =>
      admin.foundByName === null
        ? t('unlockTree.adminUnlockOpen', { locker: admin.lockerName })
        : t('unlockTree.adminUnlockFound', {
            locker: admin.lockerName,
            finder: admin.foundByName,
            time: admin.foundAt ? d(new Date(admin.foundAt), 'dateTime') : t('unlockTimeSource.unknown'),
          }),
    ),
    node.missingSender
      ? t('unlockTree.missingSender', {
          name: node.missingSender.name,
          status: t(`lockStatus.${node.missingSender.lockStatus}`),
        })
      : '',
    ...node.openUnlocks.map((copy) =>
      t('unlockTree.openUnlock', { location: copy.locationName, finder: copy.finderName, sphere: copy.sphere }),
    ),
  ]
    .filter((line) => line.length > 0)
    .join('\n');
</script>

<template>
  <div ref="frame" class="unlock-tree-frame" :class="{ 'unlock-tree-frame-fullscreen': isFullscreen }">
    <div class="unlock-tree-toolbar">
      <Button
        icon="pi pi-search-minus"
        size="small"
        text
        :aria-label="t('unlockTree.zoomOut')"
        v-tooltip.bottom="t('unlockTree.zoomOut')"
        @click="zoomOut"
      />
      <Button
        :label="`${Math.round(zoom * 100)} %`"
        size="small"
        text
        :aria-label="t('unlockTree.resetZoom')"
        v-tooltip.bottom="t('unlockTree.resetZoom')"
        data-testid="unlock-tree-zoom"
        @click="resetZoom"
      />
      <Button
        icon="pi pi-search-plus"
        size="small"
        text
        :aria-label="t('unlockTree.zoomIn')"
        v-tooltip.bottom="t('unlockTree.zoomIn')"
        @click="zoomIn"
      />
      <Button
        icon="pi pi-arrows-alt"
        size="small"
        text
        :label="t('unlockTree.fit')"
        data-testid="unlock-tree-fit"
        @click="fitToView"
      />
      <Button
        v-if="fullscreenSupported"
        :icon="isFullscreen ? 'pi pi-window-minimize' : 'pi pi-window-maximize'"
        size="small"
        text
        :label="isFullscreen ? t('unlockTree.exitFullscreen') : t('unlockTree.fullscreen')"
        data-testid="unlock-tree-fullscreen"
        @click="toggleFullscreen"
      />
      <span class="unlock-tree-toolbar-spacer" />
      <Button
        icon="pi pi-download"
        size="small"
        text
        label="SVG"
        :aria-label="t('unlockTree.exportSvg')"
        v-tooltip.bottom="t('unlockTree.exportSvg')"
        data-testid="unlock-tree-export-svg"
        @click="exportSvg"
      />
      <Button
        icon="pi pi-image"
        size="small"
        text
        label="PNG"
        :loading="exporting"
        :aria-label="t('unlockTree.exportPng')"
        v-tooltip.bottom="t('unlockTree.exportPng')"
        data-testid="unlock-tree-export-png"
        @click="exportPng"
      />
    </div>
    <div ref="scroller" class="unlock-tree-scroll">
      <svg
        ref="chart"
        :width="layout.width * zoom"
        :height="layout.height * zoom"
        :viewBox="`0 0 ${layout.width} ${layout.height}`"
        role="img"
        :aria-label="t('unlockTree.title')"
        data-testid="unlock-tree"
      >
        <path
          v-for="link in layout.links"
          :key="link.key"
          :d="link.path"
          class="unlock-tree-link"
          :class="{
            'unlock-tree-link-partial': link.partial,
            'unlock-tree-link-forecast': link.forecast,
            'unlock-tree-link-admin': link.admin,
            'unlock-tree-link-missing-sender': link.missingSender,
          }"
        />
        <path v-for="link in layout.otherLinks" :key="link.key" :d="link.path" class="unlock-tree-link-other" />
        <path
          v-for="link in layout.alternativeLinks"
          :key="link.key"
          :d="link.path"
          class="unlock-tree-link-alternative"
        />
        <g
          v-for="point in layout.nodes"
          :key="point.data.id"
          :transform="`translate(${point.x},${point.y})`"
          class="unlock-tree-node"
          :class="[
            `unlock-tree-node-${point.data.kind}`,
            {
              'unlock-tree-node-goaled': point.data.goaled,
              'unlock-tree-node-highlighted': highlightedIds.has(point.data.id),
            },
          ]"
          :data-highlighted="highlightedIds.has(point.data.id) || undefined"
          :data-slot-name="point.data.name"
        >
          <title>{{ tooltip(point.data) }}</title>
          <circle v-if="highlightedIds.has(point.data.id)" :r="NODE_RADIUS + 4" class="unlock-tree-node-halo" />
          <circle :r="NODE_RADIUS" />
          <text :x="LABEL_OFFSET" dy="0.35em">{{ point.data.name }}</text>
        </g>
      </svg>
    </div>
  </div>
</template>

<style scoped>
.unlock-tree-frame {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

.unlock-tree-frame-fullscreen {
  height: 100vh;
  padding: 0.5rem;
  background: var(--p-content-background);
}

.unlock-tree-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.25rem;
}

.unlock-tree-toolbar-spacer {
  flex: 1;
}

.unlock-tree-scroll {
  overflow: auto;
  max-height: 75vh;
  border: 1px solid var(--p-content-border-color);
  border-radius: var(--p-content-border-radius);
}

.unlock-tree-frame-fullscreen .unlock-tree-scroll {
  flex: 1;
  max-height: none;
}

.unlock-tree-link {
  fill: none;
  stroke: var(--p-surface-400);
  stroke-width: 1.25;
}

.unlock-tree-link-partial {
  stroke-dasharray: 4 3;
}

.unlock-tree-link-other {
  fill: none;
  stroke: var(--p-surface-400);
  stroke-width: 1;
  stroke-dasharray: 1 3;
  stroke-linecap: round;
  opacity: 0.8;
}

.unlock-tree-link-admin {
  stroke: var(--p-primary-color);
  stroke-dasharray: 8 3 2 3;
}

.unlock-tree-link-missing-sender {
  stroke: var(--p-red-400);
  stroke-dasharray: 5 4;
}

.unlock-tree-link-forecast {
  stroke-dasharray: 6 4;
  opacity: 0.7;
}

.unlock-tree-link-alternative {
  fill: none;
  stroke: var(--p-surface-400);
  stroke-width: 1;
  stroke-dasharray: 1 4;
  stroke-linecap: round;
  opacity: 0.45;
}

.unlock-tree-node circle {
  fill: var(--p-content-background);
  stroke: var(--p-surface-500);
  stroke-width: 2;
}

.unlock-tree-node text {
  font-size: 0.8rem;
  fill: var(--p-text-color);
  paint-order: stroke;
  stroke: var(--p-content-background);
  stroke-width: 4px;
  stroke-linejoin: round;
}

.unlock-tree-node-slotlock circle {
  fill: var(--p-primary-color);
  stroke: var(--p-primary-color);
}

.unlock-tree-node-slotlock text {
  font-weight: 700;
}

.unlock-tree-node-start circle {
  stroke: var(--p-sky-500);
}

.unlock-tree-node-partial circle {
  stroke: var(--p-orange-500);
  stroke-dasharray: 2 2;
}

.unlock-tree-node-locked circle {
  fill: var(--p-surface-200);
  stroke: var(--p-surface-400);
  stroke-dasharray: 3 2;
}

.unlock-tree-node-locked text {
  fill: var(--p-text-muted-color);
  font-style: italic;
}

.unlock-tree-node-goaled circle {
  fill: var(--p-green-500);
  stroke: var(--p-green-600);
}

.unlock-tree-node-goaled text {
  fill: var(--p-green-600);
  font-weight: 600;
}
.unlock-tree-node-highlighted circle.unlock-tree-node-halo {
  fill: none;
  stroke: var(--p-yellow-500);
  stroke-width: 3;
  stroke-dasharray: none;
}

.unlock-tree-node-highlighted text {
  font-weight: 700;
}
</style>
