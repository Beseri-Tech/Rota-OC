import Constants from 'expo-constants'

// Agency details for More › About. The values live in /agency.json at the repo root, shared with the website, and reach
// the app through app.config.js (extra.agency): edit them there.
export const AGENCY = Constants.expoConfig?.extra?.agency as { name: string; address: string; email: string; phone: string; effectiveDate: string }
