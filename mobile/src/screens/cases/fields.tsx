import { DateTimePicker } from '@expo/ui/community/datetime-picker'
import { format, parseISO } from 'date-fns'
import { useState } from 'react'
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'

import { Icon, styles as ui } from '@/components/ui'
import { radius, space, useTheme } from '@/theme'

export function Group({ title, children }: { title: string; children: React.ReactNode }) {
  const t = useTheme()
  return (
    <View style={{ gap: space.md }}>
      <Text style={[ui.label, { color: t.text2 }]}>{title}</Text>
      <View style={[ui.group, styles.group, { backgroundColor: t.card, borderColor: t.line }]}>{children}</View>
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
export function Chips({ options, value, onChange, labels, required }: {
  options: string[]; value: string | null; onChange: (v: string | null) => void; labels?: Record<string, string>; required?: boolean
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
            style={[styles.chip, { backgroundColor: on ? t.brandSoft : t.surface, borderColor: on ? t.brand : t.line }]}>
            <Text style={[ui.meta, { color: on ? t.brandDark : t.ink, fontWeight: on ? '600' : '400' }]}>{labels?.[o] ?? o}</Text>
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

/** A row showing the date or time; tapping opens the native picker (dialog on Android, inline on iOS). */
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

const styles = StyleSheet.create({
  group: { padding: space.md, gap: space.md },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  chip: { minHeight: 40, borderRadius: radius.pill, borderWidth: 1, paddingHorizontal: space.md, justifyContent: 'center' },
  input: { minHeight: 48, borderRadius: radius.control, borderWidth: 1, paddingHorizontal: space.md, paddingVertical: space.sm, fontSize: 16 },
  field: { flexDirection: 'row', alignItems: 'center', gap: space.sm + 4, minHeight: 48, borderRadius: radius.control, borderWidth: 1, paddingHorizontal: space.md },
})
