<script setup lang="ts">
import { storeToRefs } from 'pinia';
import { computed, onUnmounted, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import Checkbox from 'primevue/checkbox';
import Message from 'primevue/message';

import UnlockTreeChart from '@/components/ui/UnlockTreeChart.vue';

import { buildUnlockForest, forestLinkKinds } from '@/domain/unlock-tree';
import { useCurrentRoomStore } from '@/stores/current-room';
import { useDependenciesStore } from '@/stores/dependencies';
import { useStatisticsStore } from '@/stores/statistics';
import { useTableFiltersStore } from '@/stores/table-filters';

const { unlockForest } = storeToRefs(useStatisticsStore());
const { mySlots, slots, isHelper, room } = storeToRefs(useCurrentRoomStore());
const { highlightMySlots, showLockedForecast } = storeToRefs(useTableFiltersStore());
const dependenciesStore = useDependenciesStore();
const { dependencies } = storeToRefs(dependenciesStore);
const highlightedIds = computed(() => new Set(highlightMySlots.value ? mySlots.value.map((slot) => slot.id) : []));
const { t } = useI18n();

const canForecast = computed(() => isHelper.value && (room.value?.hasSeed ?? false));
const forecastActive = computed(() => canForecast.value && showLockedForecast.value);

watch(
  forecastActive,
  (active) => {
    if (active) {
      void dependenciesStore.open();
    } else {
      dependenciesStore.close();
    }
  },
  { immediate: true },
);
onUnmounted(() => dependenciesStore.close());

const forest = computed(() =>
  forecastActive.value && dependencies.value
    ? buildUnlockForest(slots.value, dependencies.value.blockers)
    : unlockForest.value,
);
const linkKinds = computed(() => forestLinkKinds(forest.value.roots));
</script>

<template>
  <section class="unlock-tree-panel">
    <p class="app-muted">{{ t('unlockTree.intro') }}</p>
    <div class="unlock-tree-options">
      <label v-if="mySlots.length > 0" class="app-toolbar">
        <Checkbox v-model="highlightMySlots" binary data-testid="highlight-my-slots" />
        {{ t('unlockTree.highlightMySlots') }}
      </label>
      <label v-if="canForecast" class="app-toolbar">
        <Checkbox v-model="showLockedForecast" binary data-testid="show-locked-forecast" />
        {{ t('unlockTree.showLockedForecast') }}
      </label>
    </div>
    <p v-if="forecastActive" class="app-muted">{{ t('unlockTree.forecastIntro') }}</p>
    <ul class="unlock-tree-legend">
      <li><span class="legend-dot legend-slotlock" />{{ t('unlockTree.legend.slotlock') }}</li>
      <li><span class="legend-dot legend-start" />{{ t('unlockTree.legend.start') }}</li>
      <li><span class="legend-dot" />{{ t('unlockTree.legend.unlocked') }}</li>
      <li><span class="legend-dot legend-partial" />{{ t('unlockTree.legend.partial') }}</li>
      <li><span class="legend-dot legend-goaled" />{{ t('unlockTree.legend.goaled') }}</li>
      <li v-if="forecastActive"><span class="legend-dot legend-locked" />{{ t('unlockTree.legend.locked') }}</li>
      <li v-if="linkKinds.admin">
        <span class="legend-line legend-line-admin" />{{ t('unlockTree.legend.adminLink') }}
      </li>
      <li v-if="linkKinds.missingSender">
        <span class="legend-line legend-line-missing-sender" />{{ t('unlockTree.legend.missingSender') }}
      </li>
      <li v-if="highlightedIds.size > 0"><span class="legend-dot legend-mine" />{{ t('unlockTree.legend.mine') }}</li>
    </ul>
    <Message v-if="forest.roots.length === 0" severity="info">{{ t('unlockTree.empty') }}</Message>
    <UnlockTreeChart v-else :roots="forest.roots" :highlighted-ids="highlightedIds" />
    <p v-if="forest.lockedSlotCount > 0" class="app-muted" data-testid="unlock-tree-still-locked">
      {{
        forecastActive
          ? t('unlockTree.lockedWithoutLocation', { count: forest.lockedSlotCount })
          : t('unlockTree.stillLocked', { count: forest.lockedSlotCount })
      }}
    </p>
  </section>
</template>

<style scoped>
.unlock-tree-panel {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}

.unlock-tree-options {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem 1.5rem;
}

.unlock-tree-legend {
  display: flex;
  flex-wrap: wrap;
  gap: 1rem;
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: 0.875rem;
}

.unlock-tree-legend li {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
}

.legend-dot {
  display: inline-block;
  width: 0.75rem;
  height: 0.75rem;
  border-radius: 50%;
  border: 2px solid var(--p-surface-500);
  background: var(--p-content-background);
}

.legend-slotlock {
  background: var(--p-primary-color);
  border-color: var(--p-primary-color);
}

.legend-start {
  border-color: var(--p-sky-500);
}

.legend-partial {
  border-color: var(--p-orange-500);
  border-style: dashed;
}

.legend-goaled {
  background: var(--p-green-500);
  border-color: var(--p-green-600);
}

.legend-locked {
  background: var(--p-surface-200);
  border-color: var(--p-surface-400);
  border-style: dashed;
}

.legend-line {
  display: inline-block;
  width: 1.5rem;
  border-top: 2px dashed;
}

.legend-line-admin {
  border-top-color: var(--p-primary-color);
  border-top-style: dotted;
}

.legend-line-missing-sender {
  border-top-color: var(--p-red-400);
}

.legend-mine {
  box-shadow: 0 0 0 2px var(--p-yellow-500);
}
</style>
