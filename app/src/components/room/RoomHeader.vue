<script setup lang="ts">
import { storeToRefs } from 'pinia';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink, useRoute } from 'vue-router';

import Button from 'primevue/button';
import Message from 'primevue/message';
import Tag from 'primevue/tag';

import DateTimeText from '@/components/ui/DateTimeText.vue';
import SyncStatusText from '@/components/ui/SyncStatusText.vue';

import { useCurrentRoomStore } from '@/stores/current-room';
import { useLiveStore } from '@/stores/live';

const roomStore = useCurrentRoomStore();
const {
  room,
  isAdmin,
  isHelper,
  isPlayer,
  isArchived,
  canSeeLocations,
  hasSlotLock,
  syncRequested,
  slotsWithoutDiscord,
} = storeToRefs(roomStore);
const { isConnected } = storeToRefs(useLiveStore());
const { t } = useI18n();

const route = useRoute();

const tabs = computed(() => [
  { name: 'roster', section: '', label: t('room.tabs.roster'), visible: true },
  { name: 'players', section: 'players', label: t('room.tabs.players'), visible: true },
  { name: 'statistics', section: 'statistics', label: t('room.tabs.statistics'), visible: true },
  { name: 'unlock-tree', section: 'unlock-tree', label: t('room.tabs.unlockTree'), visible: hasSlotLock.value },
  { name: 'spheres', section: 'spheres', label: t('room.tabs.spheres'), visible: canSeeLocations.value },
  { name: 'locations-open', section: 'locations', label: t('room.tabs.locations'), visible: canSeeLocations.value },
  { name: 'my-slots', section: 'my-slots', label: t('room.tabs.mySlots'), visible: isPlayer.value },
  { name: 'control', section: 'control', label: t('room.tabs.control'), visible: isHelper.value },
  { name: 'admin', section: 'admin', label: t('room.tabs.admin'), visible: isHelper.value },
]);

const activeSection = computed(() => route.path.split('/')[3] ?? '');
</script>

<template>
  <header v-if="room" class="room-header">
    <div class="room-title-row">
      <h1 data-testid="room-title">{{ room.title }}</h1>
      <span class="room-live" :class="{ connected: isConnected }" data-testid="live-indicator">{{
        isConnected ? t('room.live') : t('room.offline')
      }}</span>
      <Tag v-if="isArchived" severity="secondary" icon="pi pi-box" data-testid="archived-tag">
        {{ t('room.archived') }}&nbsp;<DateTimeText :value="room.archivedAt" />
      </Tag>
      <span class="app-spacer" />
      <SyncStatusText v-if="!isArchived" :status="room.syncStatus" class="app-muted" />
      <Button
        v-if="isAdmin && !isArchived"
        :label="t('room.syncNow')"
        icon="pi pi-refresh"
        size="small"
        severity="secondary"
        outlined
        :loading="syncRequested || room.syncStatus.running"
        data-testid="sync-now"
        @click="roomStore.requestSync()"
      />
    </div>
    <div class="room-meta">
      <a :href="room.cheeseTrackerUrl" target="_blank" rel="noopener"
        >{{ t('room.cheeseLink') }}<span class="pi pi-arrow-up-right" aria-hidden="true"
      /></a>
      <a :href="room.archipelagoTrackerUrl" target="_blank" rel="noopener"
        >{{ t('room.archipelagoLink') }}<span class="pi pi-arrow-up-right" aria-hidden="true"
      /></a>
      <span
        v-tooltip.bottom="t('room.limits', { yellow: room.yellowLimitHours, red: room.redLimitHours })"
        class="room-limits"
      >
        <span class="room-limit yellow" />{{ room.yellowLimitHours }} h <span class="room-limit red" />{{
          room.redLimitHours
        }}
        h
        <span class="visually-hidden">{{
          t('room.limits', { yellow: room.yellowLimitHours, red: room.redLimitHours })
        }}</span>
      </span>
    </div>
    <Message v-if="isAdmin && room.unknownSlotNames.length > 0" severity="warn">
      {{ t('room.unknownSlotNames', { names: room.unknownSlotNames.join(', ') }) }}
    </Message>
    <Message
      v-if="isAdmin && slotsWithoutDiscord.length > 0"
      severity="info"
      closable
      data-testid="slots-without-discord"
    >
      {{
        t('room.slotsWithoutDiscord', {
          count: slotsWithoutDiscord.length,
          names: slotsWithoutDiscord.map((slot) => `#${slot.position} ${slot.name}`).join(', '),
        })
      }}
    </Message>
    <nav class="app-tabs room-tabs">
      <template v-for="tab in tabs" :key="tab.name">
        <RouterLink
          v-if="tab.visible"
          :to="{ name: tab.name, params: { slug: room.slug } }"
          class="app-tab"
          :class="{ active: activeSection === tab.section }"
          :data-testid="`room-tab-${tab.name}`"
        >
          {{ tab.label }}
        </RouterLink>
      </template>
    </nav>
  </header>
</template>

<style scoped>
.room-header {
  display: flex;
  flex-direction: column;
  gap: 0.625rem;
}

.room-title-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.75rem;
}

.room-live {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  padding: 0.125rem 0.5rem;
  border-radius: 999px;
  border: 1px solid var(--app-border);
  color: var(--p-text-muted-color);
  font-size: 0.75rem;
  font-weight: 500;
}

.room-live::before {
  content: '';
  width: 0.4375rem;
  height: 0.4375rem;
  border-radius: 50%;
  background: var(--p-surface-400);
}

.room-live.connected {
  color: var(--p-text-color);
}

.room-live.connected::before {
  background: var(--p-emerald-500);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--p-emerald-500), transparent 75%);
}

.room-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.25rem 1.25rem;
  font-size: 0.875rem;
  color: var(--p-text-muted-color);
}

.room-meta a {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  color: inherit;
  text-decoration: none;
}

.room-meta a:hover {
  color: var(--p-primary-color);
}

.room-meta .pi {
  font-size: 0.6875rem;
}

.room-limits {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
}

.room-limit {
  width: 0.5rem;
  height: 0.5rem;
  margin-left: 0.25rem;
  border-radius: 2px;
}

.room-limit.yellow {
  background: var(--p-yellow-500);
}

.room-limit.red {
  background: var(--p-red-500);
}

.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}

.room-tabs {
  margin-top: 0.5rem;
}
</style>
