<script setup lang="ts">
import { storeToRefs } from 'pinia';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink, useRoute } from 'vue-router';

import Button from 'primevue/button';
import Select from 'primevue/select';

import { useAuthStore } from '@/stores/auth';
import { useUiStore, type ColorMode, type Locale } from '@/stores/ui';

const auth = useAuthStore();
const ui = useUiStore();
const { user, isLoggedIn } = storeToRefs(auth);
const { locale, colorMode, isDark, fullWidth } = storeToRefs(ui);
const { t } = useI18n();
const route = useRoute();

const locales: { value: Locale; label: string }[] = [
  { value: 'de', label: 'Deutsch' },
  { value: 'en', label: 'English' },
];
const colorModes: ColorMode[] = ['system', 'light', 'dark'];
const colorModeIcons: Record<ColorMode, string> = {
  system: 'pi pi-desktop',
  light: 'pi pi-sun',
  dark: 'pi pi-moon',
};
const longTitle = ['Tracking', 'Opened', 'Archipelago', 'Slotlocks', 'Together'];

const nextColorMode = computed(
  () => colorModes[(colorModes.indexOf(colorMode.value) + 1) % colorModes.length] ?? 'system',
);
const widthLabel = computed(() => (fullWidth.value ? t('app.limitedWidth') : t('app.fullWidth')));
const colorModeLabel = computed(() => `${t('app.colorModeLabel')}: ${t(`app.colorMode.${colorMode.value}`)}`);
</script>

<template>
  <header class="app-header">
    <div class="app-header-inner">
      <RouterLink to="/" class="app-brand">
        <img :src="isDark ? '/logo-dark.svg' : '/logo.svg'" alt="" class="app-logo" width="26" height="26" />
        <span class="app-brand-short">{{ t('app.title') }}</span>
        <span class="app-brand-long" data-testid="brand-long">
          <template v-for="(word, index) in longTitle" :key="word"
            >{{ index > 0 ? ' ' : '' }}<span class="app-brand-initial">{{ word[0] }}</span
            >{{ word.slice(1) }}</template
          >
        </span>
      </RouterLink>
      <nav class="app-nav">
        <RouterLink :to="{ name: 'rooms' }" class="app-nav-link" exact-active-class="active">
          {{ t('app.rooms') }}
        </RouterLink>
        <RouterLink :to="{ name: 'room-create' }" class="app-nav-link" exact-active-class="active">
          <span class="pi pi-plus" aria-hidden="true" />{{ t('app.newRoom') }}
        </RouterLink>
      </nav>
      <span class="app-spacer" />
      <div class="app-header-actions">
        <Select
          v-model="locale"
          :options="locales"
          option-label="label"
          option-value="value"
          size="small"
          class="app-locale"
          :aria-label="t('app.language')"
          data-testid="locale-select"
        >
          <template #value="{ value }">{{ String(value).toUpperCase() }}</template>
        </Select>
        <Button
          v-tooltip.bottom="widthLabel"
          icon="pi pi-arrows-h"
          size="small"
          text
          severity="secondary"
          class="app-width-toggle"
          :class="{ active: fullWidth }"
          :aria-label="widthLabel"
          :aria-pressed="fullWidth"
          data-testid="width-toggle"
          @click="fullWidth = !fullWidth"
        />
        <Button
          :icon="colorModeIcons[colorMode]"
          size="small"
          text
          severity="secondary"
          :aria-label="colorModeLabel"
          v-tooltip.bottom="colorModeLabel"
          @click="colorMode = nextColorMode"
        />
        <template v-if="isLoggedIn">
          <span class="app-user" data-testid="current-user">{{ user?.name }}</span>
          <Button
            icon="pi pi-sign-out"
            size="small"
            text
            severity="secondary"
            :aria-label="t('app.logout')"
            v-tooltip.bottom="t('app.logout')"
            @click="auth.logout()"
          />
        </template>
        <Button
          v-else
          :label="t('app.login')"
          icon="pi pi-discord"
          size="small"
          data-testid="login-button"
          @click="auth.login(route.fullPath)"
        />
      </div>
    </div>
  </header>
</template>

<style scoped>
.app-header {
  container-type: inline-size;
  position: sticky;
  top: 0;
  z-index: 10;
  background: color-mix(in srgb, var(--app-bg), transparent 15%);
  backdrop-filter: blur(12px);
  border-bottom: 1px solid var(--app-border);
}

.app-header-inner {
  box-sizing: border-box;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem 1.5rem;
  max-width: var(--app-page-width);
  margin: 0 auto;
  padding: 0.625rem 1.5rem;
}

.app-logo {
  display: block;
}

.app-brand {
  display: inline-flex;
  align-items: center;
  gap: 0.625rem;
  color: var(--p-text-color);
  font-weight: 700;
  font-size: 1rem;
  letter-spacing: -0.01em;
  text-decoration: none;
}

.app-brand:hover {
  color: var(--p-text-color);
}

.app-brand-long {
  display: none;
  font-weight: 450;
  color: var(--p-text-muted-color);
}

.app-brand-initial {
  font-weight: 700;
  color: var(--p-text-color);
}

.app-nav {
  display: flex;
  gap: 0.25rem;
}

.app-nav-link {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  padding: 0.375rem 0.625rem;
  border-radius: 6px;
  color: var(--p-text-muted-color);
  font-size: 0.875rem;
  font-weight: 500;
  text-decoration: none;
  transition:
    color 0.15s,
    background 0.15s;
}

.app-nav-link .pi {
  font-size: 0.75rem;
}

.app-nav-link:hover,
.app-nav-link.active {
  color: var(--p-text-color);
  background: var(--app-surface-sunken);
}

.app-header-actions {
  display: flex;
  align-items: center;
  gap: 0.25rem;
}

.app-locale {
  border-color: transparent;
  background: transparent;
  box-shadow: none;
}

.app-locale:hover {
  background: var(--app-surface-sunken);
}

.app-width-toggle.active {
  color: var(--p-primary-color);
  background: var(--app-surface-sunken);
}

@media (max-width: 1680px) {
  .app-width-toggle {
    display: none;
  }
}

.app-user {
  margin-left: 0.5rem;
  font-size: 0.875rem;
  font-weight: 500;
}

@media (max-width: 40rem) {
  .app-header-inner {
    padding: 0.5rem 1rem;
  }
}

@container (min-width: 75rem) {
  .app-brand-short {
    display: none;
  }

  .app-brand-long {
    display: inline;
  }
}
</style>
