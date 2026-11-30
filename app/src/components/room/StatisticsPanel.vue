<script setup lang="ts">
import { storeToRefs } from 'pinia';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

import Column from 'primevue/column';
import DataTable from 'primevue/datatable';

import BarChart from '@/components/ui/BarChart.vue';
import DonutChart from '@/components/ui/DonutChart.vue';

import type { ChartPart } from '@/domain/charts';
import { useCurrentRoomStore } from '@/stores/current-room';
import { useStatisticsStore } from '@/stores/statistics';

interface StatisticCard {
  key: string;
  title: string;
  value: string;
  center: string;
  parts: ChartPart[];
  legend: boolean;
}

const { filteredStatistics: globalStatistics } = storeToRefs(useStatisticsStore());
const { hasSlotLock } = storeToRefs(useCurrentRoomStore());
const { t } = useI18n();

const percentage = (value: number) => t('statistics.percentage', { value });

const cards = computed<StatisticCard[]>(() => {
  const stats = globalStatistics.value;
  const cardList: StatisticCard[] = [
    {
      key: 'unlocked',
      title: t('statistics.unlocked'),
      value: `${stats.unlockedCount} / ${stats.lockableCount}`,
      center: percentage(stats.unlockedPercentage),
      legend: false,
      parts: [
        { key: 'unlocked', label: t('statistics.parts.unlocked'), value: stats.unlockedCount, color: 'unlocks' },
        {
          key: 'locked',
          label: t('statistics.parts.locked'),
          value: stats.lockableCount - stats.unlockedCount,
          color: 'rest',
        },
      ],
    },
    {
      key: 'goaled',
      title: t('statistics.goaled'),
      value: `${stats.goaledCount} / ${stats.slotCount}`,
      center: percentage(stats.goaledPercentage),
      legend: false,
      parts: [
        { key: 'goaled', label: t('statistics.parts.goaled'), value: stats.goaledCount, color: 'goal' },
        {
          key: 'open',
          label: t('statistics.parts.notGoaled'),
          value: stats.slotCount - stats.goaledCount,
          color: 'rest',
        },
      ],
    },
    {
      key: 'checks',
      title: t('statistics.checks'),
      value: `${stats.checksDone} / ${stats.checksTotal}`,
      center: percentage(stats.checksPercentage),
      legend: false,
      parts: [
        { key: 'done', label: t('statistics.parts.checksDone'), value: stats.checksDone, color: 'checks' },
        {
          key: 'open',
          label: t('statistics.parts.checksOpen'),
          value: stats.checksTotal - stats.checksDone,
          color: 'rest',
        },
      ],
    },
    {
      key: 'openChecks',
      title: t('statistics.openChecks'),
      value: String(stats.openChecksInOpenSlots + stats.openChecksInLockedSlots),
      center: '',
      legend: true,
      parts: [
        {
          key: 'openSlots',
          label: t('statistics.openChecksInOpenSlots'),
          value: stats.openChecksInOpenSlots,
          color: 'checks',
        },
        {
          key: 'lockedSlots',
          label: t('statistics.openChecksInLockedSlots'),
          value: stats.openChecksInLockedSlots,
          color: 'locked',
        },
      ],
    },
    {
      key: 'allChecks',
      title: t('statistics.allChecks'),
      value: `${stats.allChecksCount} / ${stats.slotCount}`,
      center: percentage(stats.allChecksPercentage),
      legend: false,
      parts: [
        { key: 'all', label: t('statistics.parts.allChecks'), value: stats.allChecksCount, color: 'checks' },
        {
          key: 'open',
          label: t('statistics.parts.openChecksLeft'),
          value: stats.slotCount - stats.allChecksCount,
          color: 'rest',
        },
      ],
    },
  ];
  if (hasSlotLock.value) {
    return cardList;
  }
  return cardList
    .filter((card) => card.key !== 'unlocked')
    .map((card) => ({ ...card, parts: card.parts.filter((part) => part.key !== 'lockedSlots') }));
});

const lockedBars = computed(() =>
  globalStatistics.value.playersByLockedCount.map((entry) => ({
    label: String(entry.lockedCount),
    value: entry.playerCount,
  })),
);
const unlockedBars = computed(() =>
  globalStatistics.value.playersByUnlockedCount.map((entry) => ({
    label: String(entry.slotCount),
    value: entry.playerCount,
  })),
);
</script>

<template>
  <section class="app-main statistics">
    <div class="app-stat-grid" data-testid="statistics">
      <div v-for="card in cards" :key="card.key" class="app-stat statistic" :data-testid="`statistics-${card.key}`">
        <DonutChart :parts="card.parts" :center="card.center" :size="76" />
        <div>
          <div class="statistic-title">{{ card.title }}</div>
          <div class="app-stat-value">{{ card.value }}</div>
          <ul v-if="card.legend" class="statistic-legend">
            <li v-for="part in card.parts" :key="part.key">
              <span class="chart-legend" :class="`chart-${part.color}`" />{{ part.label }}: {{ part.value }}
            </li>
          </ul>
        </div>
      </div>
    </div>
    <div v-if="hasSlotLock" class="distributions">
      <div class="app-card distribution">
        <h2>{{ t('statistics.playersByLocked') }}</h2>
        <BarChart
          :bars="lockedBars"
          color="locked"
          :x-label="t('statistics.lockedCount')"
          :y-label="t('statistics.playerCount')"
        />
        <DataTable :value="globalStatistics.playersByLockedCount" size="small" striped-rows>
          <Column field="lockedCount" :header="t('statistics.lockedCount')" />
          <Column field="playerCount" :header="t('statistics.playerCount')" />
        </DataTable>
      </div>
      <div class="app-card distribution">
        <h2>{{ t('statistics.playersByUnlocked') }}</h2>
        <BarChart
          :bars="unlockedBars"
          color="unlocks"
          :x-label="t('statistics.unlockedCount')"
          :y-label="t('statistics.playerCount')"
        />
        <DataTable
          :value="globalStatistics.playersByUnlockedCount"
          size="small"
          striped-rows
          data-testid="players-by-unlocked"
        >
          <Column field="slotCount" :header="t('statistics.unlockedCount')" />
          <Column field="playerCount" :header="t('statistics.playerCount')" />
        </DataTable>
      </div>
    </div>
  </section>
</template>

<style scoped>
.statistics {
  padding: 0;
  margin: 0;
}

.statistic {
  display: flex;
  align-items: center;
  gap: 1rem;
}

.statistic-title {
  color: var(--p-text-muted-color);
  font-size: 0.8125rem;
  font-weight: 500;
}

.statistic-legend {
  margin: 0.25rem 0 0;
  padding: 0;
  list-style: none;
  font-size: 0.875rem;
}

.distributions {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(22rem, 1fr));
  gap: 0.75rem;
  align-items: start;
}

.distribution {
  display: flex;
  flex-direction: column;
  gap: 1rem;
  padding: 1.125rem 1.25rem 1.25rem;
  min-width: 0;
}

.distribution h2 {
  font-size: 0.9375rem;
}
</style>
