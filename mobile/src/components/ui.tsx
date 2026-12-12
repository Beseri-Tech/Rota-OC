import { formatDistanceToNow } from 'date-fns'
import { Image } from 'expo-image'
import type { ReactNode } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native'

import { radius, space, useTheme } from '@/theme'

export function Logo({ size = 96 }: { size?: number }) {
  return <Image source={require('../../assets/splash-icon.png')} style={{ width: size, height: size }} contentFit="contain" />
}

export function Card({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  const t = useTheme()
  return (
    <View style={[styles.card, { backgroundColor: t.card, borderColor: t.line }, style]}>{children}</View>
  )
}

export function Button({ title, onPress, kind = 'primary', busy, disabled }: {
  title: string; onPress: () => void; kind?: 'primary' | 'quiet'; busy?: boolean; disabled?: boolean
}) {
  const t = useTheme()
  const primary = kind === 'primary'
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={busy || disabled}
      style={[
        styles.button,
        { backgroundColor: primary ? t.brand : 'transparent', borderColor: primary ? t.brand : t.line, opacity: disabled ? 0.5 : 1 },
      ]}>
      {busy ? <ActivityIndicator color={primary ? t.onBrand : t.brand} /> : (
        <Text style={[styles.buttonText, { color: primary ? t.onBrand : t.brand }]}>{title}</Text>
      )}
    </Pressable>
  )
}

export function Empty({ title, hint }: { title: string; hint?: string }) {
  const t = useTheme()
  return (
    <View style={styles.empty}>
      <Text style={[styles.h2, { color: t.ink }]}>{title}</Text>
      {hint ? <Text style={[styles.meta, { color: t.text3, textAlign: 'center' }]}>{hint}</Text> : null}
    </View>
  )
}

/** "Updated 5 minutes ago", plus a non-blocking error when the last refresh failed but cached data is on screen. */
export function Freshness({ updatedAt, error, onRetry }: { updatedAt: number; error?: Error | null; onRetry?: () => void }) {
  const t = useTheme()
  if (!updatedAt) return null
  return (
    <View style={{ gap: 2 }}>
      <Text style={[styles.meta, { color: t.text3 }]}>
        Updated {formatDistanceToNow(updatedAt, { addSuffix: true })}
      </Text>
      {error ? (
        <Pressable onPress={onRetry}>
          <Text style={[styles.meta, { color: t.error }]}>Could not refresh. Showing saved data. Tap to retry.</Text>
        </Pressable>
      ) : null}
    </View>
  )
}

export function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  const t = useTheme()
  return (
    <View style={styles.empty}>
      <Text style={[styles.h2, { color: t.ink }]}>Something went wrong</Text>
      <Text style={[styles.meta, { color: t.text3, textAlign: 'center' }]}>{message}</Text>
      <Button title="Retry" onPress={onRetry} kind="quiet" />
    </View>
  )
}

export const styles = StyleSheet.create({
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.card, padding: space.lg, gap: space.sm },
  button: { minHeight: 48, borderRadius: radius.control, borderWidth: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.lg },
  buttonText: { fontSize: 16, fontWeight: '600' },
  empty: { alignItems: 'center', gap: space.sm, padding: space.xl },
  h1: { fontSize: 28, fontWeight: '600' },
  h2: { fontSize: 20, fontWeight: '600' },
  body: { fontSize: 16, fontWeight: '400' },
  meta: { fontSize: 13, fontWeight: '400', fontVariant: ['tabular-nums'] },
})
