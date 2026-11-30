<script setup lang="ts">
import { storeToRefs } from 'pinia';
import { computed, onMounted, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink } from 'vue-router';

import Checkbox from 'primevue/checkbox';
import Column from 'primevue/column';
import DataTable from 'primevue/datatable';
import InputText from 'primevue/inputtext';
import ProgressBar from 'primevue/progressbar';
import Tag from 'primevue/tag';

import DateTimeText from '@/components/ui/DateTimeText.vue';
import SyncStatusText from '@/components/ui/SyncStatusText.vue';

import type { RoomListEntry } from '@/api/types';
import { checksPercentage } from '@/domain/summary';
import { useAuthStore } from '@/stores/auth';
import { useRoomsStore } from '@/stores/rooms';
import { useTableFiltersStore } from '@/stores/table-filters';

type RoomRoleKey = 'owner' | 'admin' | 'helper' | 'player';

const roomsStore = useRoomsStore();
const { sortedRooms, loading } = storeToRefs(roomsStore);
const { roomText, showArchivedRooms } = storeToRefs(useTableFiltersStore());
const { isLoggedIn } = storeToRefs(useAuthStore());
const { t } = useI18n();

const visibleRooms = computed(() => {
  const needle = roomText.value.trim().toLocaleLowerCase();
  return sortedRooms.value.filter(
    (room) => (showArchivedRooms.value || room.archivedAt === null) && room.title.toLocaleLowerCase().includes(needle),
  );
});

const roleKey = (room: RoomListEntry): RoomRoleKey =>
  room.membership.isOwner ? 'owner' : room.membership.role === 'visitor' ? 'player' : room.membership.role;

const roleSeverity: Record<RoomRoleKey, 'success' | 'info' | 'warn' | 'secondary'> = {
  owner: 'success',
  admin: 'info',
  helper: 'warn',
  player: 'secondary',
};

onMounted(() => roomsStore.fetchRooms());
watch(isLoggedIn, () => roomsStore.fetchRooms());
</script>

<template>
  <section class="room-list">
    <div class="app-toolbar">
      <h1>{{ t('rooms.title') }}</h1>
      <span class="app-spacer" />
      <label class="app-toolbar">
        <Checkbox v-model="showArchivedRooms" binary data-testid="show-archived-rooms" />
        {{ t('rooms.showArchived') }}
      </label>
      <InputText v-model="roomText" :placeholder="t('filters.search')" size="small" />
    </div>
    <DataTable :value="visibleRooms" :loading="loading" data-key="id">
      <template #empty>
        <span data-testid="rooms-empty">{{ isLoggedIn ? t('rooms.empty') : t('rooms.emptyVisitor') }}</span>
      </template>
      <Column field="title" :header="t('rooms.columns.title')" sortable>
        <template #body="{ data }">
          <RouterLink :to="{ name: 'roster', params: { slug: (data as RoomListEntry).slug } }">
            {{ (data as RoomListEntry).title }}
          </RouterLink>
          <Tag
            v-if="(data as RoomListEntry).archivedAt"
            :value="t('rooms.archived')"
            severity="secondary"
            class="archived-tag"
            data-testid="room-archived"
          />
        </template>
      </Column>
      <Column field="membership.role" :header="t('rooms.columns.role')" sortable>
        <template #body="{ data }">
          <Tag
            :value="t(`rooms.roles.${roleKey(data as RoomListEntry)}`)"
            :severity="roleSeverity[roleKey(data as RoomListEntry)]"
            data-testid="room-role"
          />
        </template>
      </Column>
      <Column field="slotCount" :header="t('rooms.columns.slots')" sortable />
      <Column field="unlockedPercentage" :header="t('rooms.columns.progress')" sortable>
        <template #body="{ data }">
          <div class="progress-lines">
            <template v-if="(data as RoomListEntry).hasSlotLock">
              <span>{{ t('rooms.unlocks') }}</span>
              <div class="progress-bar" data-testid="room-unlocks">
                <ProgressBar
                  :value="(data as RoomListEntry).unlockedPercentage"
                  :show-value="false"
                  class="room-list-bar"
                />
                <span class="room-list-bar-text">
                  {{
                    t('rooms.progressValue', {
                      done: (data as RoomListEntry).unlockedSlotCount,
                      total: (data as RoomListEntry).lockedSlotCount,
                      percentage: (data as RoomListEntry).unlockedPercentage,
                    })
                  }}
                </span>
              </div>
            </template>
            <span>{{ t('rooms.checks') }}</span>
            <div class="progress-bar" data-testid="room-checks">
              <ProgressBar
                :value="checksPercentage((data as RoomListEntry).checksDone, (data as RoomListEntry).checksTotal)"
                :show-value="false"
                class="room-list-bar room-list-bar-checks"
              />
              <span class="room-list-bar-text">
                {{
                  t('rooms.progressValue', {
                    done: (data as RoomListEntry).checksDone,
                    total: (data as RoomListEntry).checksTotal,
                    percentage: checksPercentage(
                      (data as RoomListEntry).checksDone,
                      (data as RoomListEntry).checksTotal,
                    ),
                  })
                }}
              </span>
            </div>
          </div>
        </template>
      </Column>
      <Column :header="t('rooms.columns.status')">
        <template #body="{ data }">
          <span v-if="(data as RoomListEntry).archivedAt">
            {{ t('rooms.archivedAt') }} <DateTimeText :value="(data as RoomListEntry).archivedAt" />
          </span>
          <SyncStatusText v-else :status="(data as RoomListEntry).syncStatus" />
        </template>
      </Column>
    </DataTable>
  </section>
</template>

<style scoped>
.room-list {
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
}

.archived-tag {
  margin-left: 0.5rem;
}

.progress-lines {
  display: grid;
  grid-template-columns: max-content minmax(14rem, 1fr);
  gap: 0.375rem 0.75rem;
  align-items: center;
  font-size: 0.8125rem;
}

.progress-lines > span {
  color: var(--p-text-muted-color);
}

.progress-bar {
  display: flex;
  align-items: center;
  gap: 0.75rem;
}

.room-list-bar {
  flex: 1;
  min-width: 6rem;
  height: 0.375rem;
  border-radius: 999px;
  background: var(--app-surface-sunken);
}

.room-list-bar :deep(.p-progressbar-value) {
  border-radius: 999px;
  background: var(--app-chart-unlocks);
}

.room-list-bar-checks :deep(.p-progressbar-value) {
  background: var(--app-chart-checks);
}

.room-list-bar-text {
  min-width: 9rem;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
</style>
