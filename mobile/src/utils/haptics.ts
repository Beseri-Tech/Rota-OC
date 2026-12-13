import * as Haptics from 'expo-haptics'

/** Light feedback at success moments. Errors are swallowed: a device without haptics must never break a flow. */
const safe = (fn: () => Promise<void>) => { try { void fn().catch(() => {}) } catch { /* no haptics */ } }

export const hapticSuccess = () => safe(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success))
export const hapticError = () => safe(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error))
export const hapticSelect = () => safe(() => Haptics.selectionAsync())
