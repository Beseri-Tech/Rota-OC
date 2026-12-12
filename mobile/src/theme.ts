import { useColorScheme } from 'react-native'

// Tokens from web/src/styles.css. Dark values are the phone's own set (the web has no dark mode).
const light = {
  ink: '#0f2a33', text2: '#3a4f57', text3: '#5b7680', line: '#d5e0e4',
  surface: '#eef3f5', appBg: '#f3f8fa', card: '#ffffff',
  brand: '#0e7490', brandDark: '#164e63', brandSoft: '#ecfeff', onBrand: '#ffffff',
  shiftBg: '#cffafe', shiftBorder: '#06b6d4', shiftText: '#155e75',
  leaveBg: '#ffe4e6', leaveBorder: '#fb7185', leaveText: '#9f1239',
  prefBg: '#e0e7ff', prefBorder: '#818cf8', prefText: '#3730a3',
  confirmedBg: '#f3e8ff', confirmedBorder: '#a855f7', confirmedText: '#6b21a8',
  holidayText: '#047857', warnBg: '#fef3c7', error: '#b91c1c',
}
export type Theme = typeof light

const dark: Theme = {
  ink: '#e6f1f4', text2: '#b6c8ce', text3: '#8aa3ac', line: '#27424b',
  surface: '#17313a', appBg: '#0b1a20', card: '#12272f',
  brand: '#22d3ee', brandDark: '#67e8f9', brandSoft: '#0f2a33', onBrand: '#0b1a20',
  shiftBg: '#164e63', shiftBorder: '#06b6d4', shiftText: '#cffafe',
  leaveBg: '#4c0519', leaveBorder: '#fb7185', leaveText: '#ffe4e6',
  prefBg: '#312e81', prefBorder: '#818cf8', prefText: '#e0e7ff',
  confirmedBg: '#3b0764', confirmedBorder: '#a855f7', confirmedText: '#f3e8ff',
  holidayText: '#34d399', warnBg: '#451a03', error: '#f87171',
}

export const useTheme = (): Theme => (useColorScheme() === 'dark' ? dark : light)

/** 8-pt grid, card radius 16 (plan, "Visual system"). */
export const space = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 }
export const radius = { card: 16, control: 10 }
