import * as SecureStore from 'expo-secure-store'
import { Appearance, useColorScheme } from 'react-native'

import { createStore } from '@/utils/store'

// Tokens from web/src/styles.css. Dark values are the phone's own set (the web has no dark mode).
const light = {
  ink: '#142d34', text2: '#52666d', text3: '#647880', line: '#dce4e7',
  surface: '#eef3f5', appBg: '#f7f9fa', card: '#ffffff',
  brand: '#0e7490', brandDark: '#164e63', brandSoft: '#dff6fa', onBrand: '#ffffff',
  shiftBg: '#cffafe', shiftBorder: '#06b6d4', shiftText: '#155e75',
  leaveBg: '#ffe4e6', leaveBorder: '#fb7185', leaveText: '#9f1239',
  prefBg: '#e0e7ff', prefBorder: '#818cf8', prefText: '#3730a3',
  confirmedBg: '#f3e8ff', confirmedBorder: '#a855f7', confirmedText: '#6b21a8',
  okBg: '#d1fae5', okText: '#047857',
  holidayText: '#047857', warnBg: '#fef3c7', warnText: '#92400e', error: '#b91c1c',
  /** Cards and groups waiting for the user's reply (amber: urgent, not an error). */
  urgent: '#d97706',
  /** Action card header bands and their hairline borders: swaps amber, settings indigo. */
  swapBand: '#fffbeb', swapLine: '#fde68a', settingBand: '#eef2ff', settingLine: '#c7d2fe',
  unreadBg: '#f5fdff', heroBg: '#0b5868', heroTo: '#10798a', onHero: '#ffffff',
  /** Design review: spacing and fine dividers instead of shadows. Kept as a token so one card can opt back in. */
  shadow: undefined as string | undefined,
  heroShadow: undefined as string | undefined,
}
export type Theme = typeof light

const dark: Theme = {
  ink: '#e6f1f4', text2: '#b6c8ce', text3: '#8aa3ac', line: '#223a42',
  surface: '#1a323b', appBg: '#0b1a20', card: '#12262d',
  brand: '#22d3ee', brandDark: '#67e8f9', brandSoft: '#123642', onBrand: '#0b1a20',
  shiftBg: '#164e63', shiftBorder: '#06b6d4', shiftText: '#cffafe',
  leaveBg: '#4c0519', leaveBorder: '#fb7185', leaveText: '#ffe4e6',
  prefBg: '#312e81', prefBorder: '#818cf8', prefText: '#e0e7ff',
  confirmedBg: '#3b0764', confirmedBorder: '#a855f7', confirmedText: '#f3e8ff',
  okBg: '#064e3b', okText: '#a7f3d0',
  holidayText: '#34d399', warnBg: '#3a2a10', warnText: '#fcd34d', error: '#f87171',
  urgent: '#f59e0b',
  swapBand: '#2a1f0c', swapLine: '#5c4313', settingBand: '#1e1b4b', settingLine: '#3730a3',
  unreadBg: '#15303a', heroBg: '#0a3f4b', heroTo: '#0f5c6b', onHero: '#ecfeff',
  shadow: undefined,
  heroShadow: undefined,
}

export const useTheme = (): Theme => (useColorScheme() === 'dark' ? dark : light)

/** 8-pt grid; 20 page margins, 16 inside cards (docs/mobile-app-design-review.md). */
export const space = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32, page: 20 }
export const radius = { card: 16, control: 12, pill: 999 }

// Light / dark / follow the phone. Appearance.setColorScheme switches the whole app, native tabs included.
export type AppearanceMode = 'system' | 'light' | 'dark'
const APPEARANCE_KEY = 'rota.appearance'
export const appearance = createStore<AppearanceMode>('system')

function apply(mode: AppearanceMode) {
  appearance.set(mode)
  Appearance.setColorScheme(mode === 'system' ? 'unspecified' : mode)
}

export async function loadAppearance() {
  const stored = await SecureStore.getItemAsync(APPEARANCE_KEY)
  if (stored === 'light' || stored === 'dark') apply(stored)
}

export function setAppearance(mode: AppearanceMode) {
  apply(mode)
  void SecureStore.setItemAsync(APPEARANCE_KEY, mode)
}
