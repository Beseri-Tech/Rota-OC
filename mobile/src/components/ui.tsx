import { formatDistanceToNow } from 'date-fns'
import { Image } from 'expo-image'
import { type AndroidSymbol, type SFSymbol, SymbolView } from 'expo-symbols'
import { Children, type ReactNode } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native'

import { radius, space, useTheme } from '@/theme'
import { initials } from '@/utils/names'

/** An icon: SF Symbol on iOS, Material Symbol on Android. */
export type IconName = { ios: SFSymbol; md: AndroidSymbol }
export function Icon({ name, color, size = 20 }: { name: IconName; color: string; size?: number }) {
  return <SymbolView name={{ ios: name.ios, android: name.md }} tintColor={color} size={size} />
}

/** A titled group of rows on one card, separated by inset hairlines (settings-style list). */
export function ListGroup({ title, children }: { title?: string; children: ReactNode }) {
  const t = useTheme()
  const rows = Children.toArray(children).filter(Boolean)
  return (
    <View style={{ gap: space.sm }}>
      {title ? <Text style={[styles.label, { color: t.text3 }]}>{title}</Text> : null}
      <View style={[styles.group, { backgroundColor: t.card, borderColor: t.line }]}>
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

/** One row in a ListGroup: plain outline icon, label, optional detail, and a chevron or a control on the right. */
export function ListRow({ icon, label, detail, onPress, right, danger, center }: {
  icon?: IconName; label: string; detail?: string; onPress?: () => void; right?: ReactNode; danger?: boolean; center?: boolean
}) {
  const t = useTheme()
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      style={({ pressed }) => [styles.listRow, { backgroundColor: pressed ? t.surface : 'transparent' }]}>
      {/* Rounded-square tile, like the Inbox category icons. */}
      {icon ? (
        <View style={[styles.rowIcon, { backgroundColor: t.brandSoft }]}>
          <Icon name={icon} color={t.brand} size={18} />
        </View>
      ) : null}
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[styles.body, { color: danger ? t.error : t.ink, fontWeight: danger ? '600' : '400', textAlign: center ? 'center' : 'auto' }]}>{label}</Text>
        {detail ? <Text style={[styles.meta, { color: t.text2 }]}>{detail}</Text> : null}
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

/** A card that waits for the user's reply (a swap request, leave entry, a permission): an amber edge and a labelled band, so it
 *  stands apart from the plain information cards. */
/** One colour per kind of action, in the header band and a hairline border only: swaps amber, settings indigo. */
export type ActionTone = 'swap' | 'setting'

export function ActionCard({ label, icon, tone = 'swap', children }: { label: string; icon: IconName; tone?: ActionTone; children: ReactNode }) {
  const t = useTheme()
  const c = { swap: { band: t.swapBand, line: t.swapLine, fg: t.warnText }, setting: { band: t.settingBand, line: t.settingLine, fg: t.prefText } }[tone]
  return (
    <View style={[styles.action, { backgroundColor: t.card, borderColor: c.line, boxShadow: t.shadow }]}>
      <View style={[styles.actionBand, { backgroundColor: c.band, borderBottomColor: c.line }]}>
        <Icon name={icon} color={c.fg} size={14} />
        <Text style={[styles.meta, { color: c.fg, fontWeight: '700' }]}>{label}</Text>
      </View>
      <View style={styles.actionBody}>{children}</View>
    </View>
  )
}

export function Button({ title, onPress, kind = 'primary', busy, disabled, tone }: {
  title: string; onPress: () => void; kind?: 'primary' | 'quiet'; busy?: boolean; disabled?: boolean
  /** Own colours instead of the kind's, e.g. to match a legend. */
  tone?: { bg: string; border: string; text: string }
}) {
  const t = useTheme()
  const primary = kind === 'primary'
  const c = tone ?? (primary ? { bg: t.brand, border: t.brand, text: t.onBrand } : { bg: 'transparent', border: t.line, text: t.brand })
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={busy || disabled}
      style={[
        styles.button,
        { backgroundColor: c.bg, borderColor: c.border, opacity: disabled ? 0.5 : 1 },
      ]}>
      {busy ? <ActivityIndicator color={c.text} /> : (
        <Text style={[styles.buttonText, { color: c.text }]}>{title}</Text>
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
/**
 * Only speaks up when it matters: a small badge when a refresh failed and the screen shows saved data.
 * The routine "Updated ..." line is gone (leave entry, later, can show its own saved state).
 */
export function Freshness({ updatedAt, error, onRetry }: { updatedAt: number; error?: Error | null; onRetry?: () => void }) {
  const t = useTheme()
  if (!updatedAt || !error) return null
  return (
    <Pressable onPress={onRetry} accessibilityRole="button" accessibilityHint="Tries to refresh"
      style={{ alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: space.xs, borderRadius: radius.pill, paddingHorizontal: space.sm + 4, paddingVertical: space.xs + 2, backgroundColor: t.warnBg }}>
      <Text style={[styles.meta, { color: t.warnText, fontWeight: '600' }]}>
        Offline · saved {formatDistanceToNow(updatedAt, { addSuffix: true })} · Retry
      </Text>
    </Pressable>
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
  action: { borderRadius: radius.card + 4, borderWidth: 1, overflow: 'hidden' },
  actionBand: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: space.sm, borderBottomWidth: 1 },
  actionBody: { padding: 14, gap: 12 },
  card: { borderRadius: radius.card, padding: space.md, gap: space.sm },
  group: { borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  rowIcon: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  listRow: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.md, paddingVertical: space.sm },
  separator: { height: StyleSheet.hairlineWidth, marginLeft: space.md + 34 + space.md },
  label: { fontSize: 13, fontWeight: '600', marginLeft: space.xs },
  button: { minHeight: 50, borderRadius: radius.pill, borderWidth: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.lg },
  buttonText: { fontSize: 16, fontWeight: '600' },
  empty: { alignItems: 'center', gap: space.sm, padding: space.xl },
  h1: { fontSize: 26, fontWeight: '600' },
  h2: { fontSize: 20, fontWeight: '600' },
  body: { fontSize: 16, fontWeight: '400' },
  meta: { fontSize: 13, fontWeight: '400', fontVariant: ['tabular-nums'] },
})

/** Initials avatar: deep teal on mint, or white on teal for you. Shared by Home's "On call today" and the day sheet. */
/** `tone` recolours someone else's avatar (a tinted rota card: a light disc in the rota's colour). */
export function Avatar({ name, mine = false, size = 44, tone }: { name: string; mine?: boolean; size?: number; tone?: { bg: string; fg: string } }) {
  const t = useTheme()
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: mine ? t.brand : tone?.bg ?? t.brandSoft }}>
      <Text style={{ fontSize: Math.round(size * 0.36), fontWeight: '600', color: mine ? t.onBrand : tone?.fg ?? t.brand }}>{initials(name)}</Text>
    </View>
  )
}

