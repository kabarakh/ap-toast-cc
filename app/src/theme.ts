import { definePreset } from '@primeuix/themes';
import Aura from '@primeuix/themes/aura';

export const DARK_MODE_CLASS = 'app-dark';

const scale = (palette: string) =>
  Object.fromEntries(
    [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950].map((step) => [step, `{${palette}.${step}}`]),
  );

export const SlotlockPreset = definePreset(Aura, {
  semantic: {
    primary: scale('amber'),
    focusRing: { width: '2px', style: 'solid', offset: '2px' },
    formField: { borderRadius: '8px' },
    content: { borderRadius: '10px' },
    colorScheme: {
      light: {
        surface: { 0: '#ffffff', ...scale('stone') },
        primary: {
          color: '{primary.700}',
          contrastColor: '#ffffff',
          hoverColor: '{primary.800}',
          activeColor: '{primary.900}',
        },
        highlight: {
          background: '{primary.50}',
          focusBackground: '{primary.100}',
          color: '{primary.900}',
          focusColor: '{primary.950}',
        },
      },
      dark: {
        surface: { 0: '#ffffff', ...scale('stone') },
        primary: {
          color: '{primary.400}',
          contrastColor: '{surface.950}',
          hoverColor: '{primary.300}',
          activeColor: '{primary.200}',
        },
        highlight: {
          background: 'color-mix(in srgb, {primary.400}, transparent 84%)',
          focusBackground: 'color-mix(in srgb, {primary.400}, transparent 76%)',
          color: '{primary.200}',
          focusColor: '{primary.100}',
        },
      },
    },
  },
});

export function applyColorMode(isDark: boolean): void {
  document.documentElement.classList.toggle(DARK_MODE_CLASS, isDark);
}
