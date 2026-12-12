import { formatDistanceToNow } from 'date-fns'
import { Image } from 'expo-image'
import { type AndroidSymbol, type SFSymbol, SymbolView } from 'expo-symbols'
import { Children, type ReactNode } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native'

import { radius, space, useTheme } from '@/theme'

/** An icon: SF Symbol on iOS, Material Symbol on Android. */
export type IconName = { ios: SFSymbol; md: AndroidSymbol }
export function Icon({ name, color, size = 20 }: { name: IconName; color: string; size?: number }) {
  return <SymbolView name={{ ios: name.ios, android: name.md }} tintColor={color} size={size} />
}

/** An icon on a soft round tile, for list rows. */
export function IconTile({ name, bg, fg, size = 40 }: { name: IconName; bg: string; fg: string; size?: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={name} color={fg} size={size / 2} />
    </View>
  )
}

/** A titled group of rows on one card, separated by inset hairlines (settings-style list). */
export function ListGroup({ title, children }: { title?: string; children: ReactNode }) {
  const t = useTheme()
  const rows = Children.toArray(children).filter(Boolean)
  return (
    <View style={{ gap: space.sm }}>
      {title ? <Text style={[styles.label, { color: t.text3 }]}>{title}</Text> : null}
      <View style={[styles.group, { backgroundColor: t.card, boxShadow: t.shadow }]}>
        {rows.map((row, i) => (
          <View key={i}>
            {i > 0 ? <View style={[styles.separator, { backgroundColor: t.line }]} /> : null}
            {row}
          </View>
        ))}
      </View>
    </View>
  )
}

/** One row in a ListGroup: icon tile, label, optional detail, and a chevron or a control on the right. */
export function ListRow({ icon, label, detail, onPress, right, danger }: {
  icon: IconName; label: string; detail?: string; onPress?: () => void; right?: ReactNode; danger?: boolean
}) {
  const t = useTheme()
  const fg = danger ? t.error : t.brand
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      style={({ pressed }) => [styles.listRow, { backgroundColor: pressed ? t.surface : 'transparent' }]}>
      <IconTile name={icon} bg={danger ? t.leaveBg : t.brandSoft} fg={fg} size={36} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[styles.body, { color: danger ? t.error : t.ink }]}>{label}</Text>
        {detail ? <Text style={[styles.meta, { color: t.text3 }]}>{detail}</Text> : null}
      </View>
      {right ?? (onPress && !danger ? <Icon name={{ ios: 'chevron.right', md: 'chevron_right' }} color={t.text3} size={18} /> : null)}
    </Pressable>
  )
}

export function Logo({ size = 96 }: { size?: number }) {
  return <Image source={require('../../assets/splash-icon.png')} style={{ width: size, height: size }} contentFit="contain" />
}

export function Card({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  const t = useTheme()
  return (
    <View style={[styles.card, { backgroundColor: t.card, boxShadow: t.shadow }, style]}>{children}</View>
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
  card: { borderRadius: radius.card, padding: space.lg, gap: space.sm },
  group: { borderRadius: radius.card },
  listRow: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.md, paddingVertical: space.sm },
  separator: { height: StyleSheet.hairlineWidth, marginLeft: space.md + 36 + space.md },
  label: { fontSize: 13, fontWeight: '600', marginLeft: space.xs },
  button: { minHeight: 50, borderRadius: radius.pill, borderWidth: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.lg },
  buttonText: { fontSize: 16, fontWeight: '600' },
  empty: { alignItems: 'center', gap: space.sm, padding: space.xl },
  h1: { fontSize: 28, fontWeight: '600' },
  h2: { fontSize: 20, fontWeight: '600' },
  body: { fontSize: 16, fontWeight: '400' },
  meta: { fontSize: 13, fontWeight: '400', fontVariant: ['tabular-nums'] },
})
