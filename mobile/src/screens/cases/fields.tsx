import { DateTimePicker } from '@expo/ui/community/datetime-picker'
import { format, parseISO } from 'date-fns'
import { useState } from 'react'
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'

import { Icon, type IconName, styles as ui } from '@/components/ui'
import { radius, space, useTheme } from '@/theme'

export type Tint = { bg: string; fg: string }

/** A section card: tinted icon tile, title, and on the right a tick when its required fields are done (or how many are left). */
export function Group({ title, icon, tint, left, children }: {
  title: string; icon: IconName; tint: Tint; left?: number; children: React.ReactNode
}) {
  const t = useTheme()
  return (
    <View style={[ui.group, styles.group, { backgroundColor: t.card, borderColor: t.line }]}>
      <View style={styles.groupHead}>
        <View style={[styles.tile, { backgroundColor: tint.bg }]}><Icon name={icon} color={tint.fg} size={18} /></View>
        <Text style={[styles.groupTitle, { color: t.ink }]} accessibilityRole="header">{title}</Text>
        {left === undefined ? <Text style={[ui.meta, { color: t.text3 }]}>Optional</Text>
          : left === 0 ? <Icon name={{ ios: 'checkmark.circle.fill', md: 'check_circle' }} color={t.okText} size={20} />
          : <Text style={[ui.meta, { color: t.text2 }]}>{left} left</Text>}
      </View>
      {children}
    </View>
  )
}

export function Labelled({ label, required, children }: { label: string; required?: boolean; children: React.ReactNode }) {
  const t = useTheme()
  return (
    <View style={{ gap: space.xs }}>
      <Text style={[ui.meta, { color: t.text2 }]}>{label}{required ? ' *' : ''}</Text>
      {children}
    </View>
  )
}

/** One choice from a short list; tapping the chosen one again clears it unless `required`. */
export function Chips({ options, value, onChange, labels, required, tones }: {
  options: string[]; value: string | null; onChange: (v: string | null) => void; labels?: Record<string, string>; required?: boolean
  /** Colours for a chosen option (ED zones, case type); others use the brand tint. */
  tones?: Record<string, Tint>
}) {
  const t = useTheme()
  return (
    <View style={styles.chips} accessibilityRole="radiogroup">
      {options.map(o => {
        const on = o === value
        return (
          <Pressable
            key={o}
            onPress={() => onChange(on && !required ? null : o)}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            style={[styles.chip, on
              ? { backgroundColor: tones?.[o]?.bg ?? t.brandSoft, borderColor: tones?.[o]?.fg ?? t.brand }
              : { backgroundColor: t.surface, borderColor: t.surface }]}>
            <Text style={[ui.meta, { color: on ? tones?.[o]?.fg ?? t.brandDark : t.ink, fontWeight: on ? '600' : '400' }]}>{labels?.[o] ?? o}</Text>
          </Pressable>
        )
      })}
    </View>
  )
}

export function Input({ value, onChangeText, placeholder, maxLength, multiline, lines = 3, upper = true, keyboardType }: {
  value: string; onChangeText: (v: string) => void; placeholder?: string; maxLength?: number; multiline?: boolean; lines?: number
  upper?: boolean; keyboardType?: 'default' | 'numeric'
}) {
  const t = useTheme()
  return (
    <TextInput
      value={value}
      onChangeText={x => onChangeText(upper ? x.toUpperCase() : x)}
      placeholder={placeholder}
      placeholderTextColor={t.text3}
      maxLength={maxLength}
      multiline={multiline}
      autoCapitalize={upper ? 'characters' : 'none'}
      keyboardType={keyboardType}
      style={[styles.input, { color: t.ink, backgroundColor: t.appBg, borderColor: t.line }, multiline && { minHeight: 24 * lines + 24, textAlignVertical: 'top' }]}
    />
  )
}

/** Choose from the list, or tap "Other" and type (the web's pick-or-type fields). */
export function PickOrType({ options, value, onChange, placeholder }: {
  options: string[]; value: string | null; onChange: (v: string | null) => void; placeholder?: string
}) {
  const [other, setOther] = useState(false)
  const typed = other || (!!value && !options.includes(value))
  return (
    <View style={{ gap: space.sm }}>
      <Chips options={[...options, 'OTHER']} value={typed ? 'OTHER' : value}
        onChange={v => { if (v === 'OTHER') { setOther(true); onChange(null) } else { setOther(false); onChange(v) } }} />
      {typed ? <Input value={value ?? ''} onChangeText={v => onChange(v || null)} placeholder={placeholder} maxLength={100} /> : null}
    </View>
  )
}

/** A row showing the date; tapping opens the native picker (dialog on Android, inline on iOS). Times use TimeField. */
export function PickerField({ mode, value, onPick, label }: { mode: 'date' | 'time'; value: string; onPick: (v: string) => void; label: string }) {
  const t = useTheme()
  const [open, setOpen] = useState(false)
  const ios = Platform.OS === 'ios'
  const date = value ? (mode === 'date' ? parseISO(value) : new Date(2000, 0, 1, Number(value.slice(0, 2)), Number(value.slice(3, 5)))) : new Date()
  const shown = value ? (mode === 'date' ? format(parseISO(value), 'EEE d MMM yyyy') : value) : mode === 'date' ? 'Choose a date' : 'Choose a time'
  return (
    <View style={{ gap: space.xs }}>
      <Pressable
        onPress={() => setOpen(o => !o)}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${value ? shown : 'not chosen'}`}
        style={[styles.field, { backgroundColor: t.appBg, borderColor: open ? t.brand : t.line }]}>
        <Icon name={mode === 'date' ? { ios: 'calendar', md: 'calendar_month' } : { ios: 'clock', md: 'schedule' }} color={t.brand} size={20} />
        <Text style={[ui.body, { color: value ? t.ink : t.text3, flex: 1 }]}>{shown}</Text>
      </Pressable>
      {open ? (
        <DateTimePicker
          value={date}
          mode={mode}
          is24Hour
          display={ios ? (mode === 'date' ? 'inline' : 'spinner') : 'default'}
          accentColor={t.brand}
          style={ios ? { height: mode === 'date' ? 340 : 180 } : undefined}
          onChange={(e, d) => {
            if (!ios) setOpen(false)
            if (e.type === 'set' && d) onPick(mode === 'date' ? format(d, 'yyyy-MM-dd') : format(d, 'HH:mm'))
          }}
        />
      ) : null}
    </View>
  )
}

const HOURS = Array.from({ length: 24 }, (_, i) => i)
const MINUTES = Array.from({ length: 12 }, (_, i) => i * 5)
const pad = (n: number) => String(n).padStart(2, '0')

/** Time without the system clock dialog: tap the hour, then the minute, from two small grids; ±1 for exact minutes. */
export function TimeField({ value, onPick, label }: { value: string; onPick: (v: string) => void; label: string }) {
  const t = useTheme()
  const [open, setOpen] = useState(false)
  const [part, setPart] = useState<'h' | 'm'>('h')
  const h = value ? Number(value.slice(0, 2)) : null
  const m = value ? Number(value.slice(3, 5)) : null
  const pick = (hh: number, mm: number) => onPick(`${pad(hh)}:${pad(((mm % 60) + 60) % 60)}`)
  const now = () => { const d = new Date(); pick(d.getHours(), d.getMinutes()); setOpen(false) }
  const cell = (on: boolean) => [styles.cell, { backgroundColor: on ? t.brand : t.surface }]
  const cellText = (on: boolean) => [styles.cellText, { color: on ? t.onBrand : t.ink }]
  return (
    <View style={{ gap: space.sm, flex: 1 }}>
      <Pressable
        onPress={() => { setPart('h'); setOpen(o => !o) }}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${value || 'not chosen'}`}
        style={[styles.field, { backgroundColor: t.appBg, borderColor: open ? t.brand : t.line }]}>
        <Icon name={{ ios: 'clock', md: 'schedule' }} color={t.brand} size={20} />
        <Text style={[styles.time, { color: value ? t.ink : t.text3 }]}>{value || '--:--'}</Text>
      </Pressable>
      {open ? (
        <View style={[styles.panel, { backgroundColor: t.card, borderColor: t.line }]}>
          <View style={styles.panelHead}>
            {(['h', 'm'] as const).map(p => (
              <Pressable key={p} onPress={() => setPart(p)} accessibilityRole="tab" accessibilityState={{ selected: part === p }}
                style={[styles.seg, { backgroundColor: part === p ? t.brandSoft : 'transparent' }]}>
                <Text style={[styles.segText, { color: part === p ? t.brandDark : t.text2 }]}>
                  {p === 'h' ? (h === null ? '--' : pad(h)) : (m === null ? '--' : pad(m))}
                </Text>
              </Pressable>
            ))}
            <View style={{ flex: 1 }} />
            <Pressable onPress={now} accessibilityRole="button" hitSlop={8} style={[styles.now, { borderColor: t.line }]}>
              <Text style={[ui.meta, { color: t.brand, fontWeight: '600' }]}>Now</Text>
            </Pressable>
          </View>
          <Text style={[ui.meta, { color: t.text2 }]}>{part === 'h' ? 'Hour' : 'Minute'}</Text>
          <View style={styles.grid}>
            {(part === 'h' ? HOURS : MINUTES).map(n => {
              const on = part === 'h' ? n === h : n === m
              return (
                <View key={n} style={styles.cellWrap}>
                  <Pressable
                    onPress={() => (part === 'h' ? (pick(n, m ?? 0), setPart('m')) : (pick(h ?? 0, n), setOpen(false)))}
                    accessibilityRole="button" accessibilityLabel={part === 'h' ? `${n} hours` : `${n} minutes`}
                    style={cell(on)}>
                    <Text style={cellText(on)}>{pad(n)}</Text>
                  </Pressable>
                </View>
              )
            })}
          </View>
          {part === 'm' ? (
            <View style={styles.fine}>
              {[-1, 1].map(d => (
                <Pressable key={d} onPress={() => pick(h ?? 0, (m ?? 0) + d)} accessibilityRole="button"
                  accessibilityLabel={d < 0 ? 'One minute earlier' : 'One minute later'} style={[styles.fineBtn, { backgroundColor: t.surface }]}>
                  <Text style={[styles.cellText, { color: t.ink }]}>{d < 0 ? '− 1 min' : '+ 1 min'}</Text>
                </Pressable>
              ))}
              <Pressable onPress={() => setOpen(false)} accessibilityRole="button" style={[styles.fineBtn, { backgroundColor: t.brand }]}>
                <Text style={[styles.cellText, { color: t.onBrand }]}>Done</Text>
              </Pressable>
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  group: { padding: space.md, gap: space.md },
  groupHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm + 4 },
  tile: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  groupTitle: { flex: 1, fontSize: 16, fontWeight: '600' },
  time: { flex: 1, fontSize: 18, fontWeight: '600', fontVariant: ['tabular-nums'] },
  panel: { borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, padding: space.md, gap: space.sm },
  panelHead: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  seg: { borderRadius: radius.control, paddingHorizontal: space.md, paddingVertical: space.xs },
  segText: { fontSize: 28, fontWeight: '700', fontVariant: ['tabular-nums'] },
  now: { borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: space.md, minHeight: 40, justifyContent: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -3 },
  cellWrap: { width: `${100 / 6}%`, padding: 3 },
  cell: { minHeight: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  cellText: { fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'] },
  fine: { flexDirection: 'row', gap: space.sm, marginTop: space.xs },
  fineBtn: { flex: 1, minHeight: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  chip: { minHeight: 40, borderRadius: radius.pill, borderWidth: 1, paddingHorizontal: space.md, justifyContent: 'center' },
  input: { minHeight: 48, borderRadius: radius.control, borderWidth: 1, paddingHorizontal: space.md, paddingVertical: space.sm, fontSize: 16 },
  field: { flexDirection: 'row', alignItems: 'center', gap: space.sm + 4, minHeight: 48, borderRadius: radius.control, borderWidth: 1, paddingHorizontal: space.md },
})
