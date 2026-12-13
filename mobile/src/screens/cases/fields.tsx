import { DateTimePicker } from '@expo/ui/community/datetime-picker'
import { format, parseISO } from 'date-fns'
import { useState } from 'react'
import { DatePickerDialog, Host, TimePickerDialog } from '@expo/ui/jetpack-compose'
import { Platform, Pressable, StyleSheet, Text, TextInput, useColorScheme, View } from 'react-native'

import { Icon, type IconName, styles as ui } from '@/components/ui'
import { radius, space, type Theme, useTheme } from '@/theme'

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

/** A row showing the date or time; tapping opens the picker. Android: the Material dialog, coloured from the app's theme
 * instead of the phone's wallpaper colours. iOS: the native inline calendar or wheel. */
export function PickerField({ mode, value, onPick, label }: { mode: 'date' | 'time'; value: string; onPick: (v: string) => void; label: string }) {
  const t = useTheme()
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light'
  const [open, setOpen] = useState(false)
  const ios = Platform.OS === 'ios'
  const date = value ? (mode === 'date' ? parseISO(value) : new Date(2000, 0, 1, Number(value.slice(0, 2)), Number(value.slice(3, 5)))) : new Date()
  const shown = value ? (mode === 'date' ? format(parseISO(value), 'EEE d MMM yyyy') : value) : mode === 'date' ? 'Choose a date' : 'Choose a time'
  const dialog = {
    color: t.brand,
    elementColors: pickerColors(t),
    onDismissRequest: () => setOpen(false),
  }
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
      {open && !ios ? (
        <Host colorScheme={scheme}>
          {mode === 'time' ? (
            <TimePickerDialog {...dialog} is24Hour initialDate={date.toISOString()}
              onDateSelected={d => { setOpen(false); onPick(format(d, 'HH:mm')) }} />
          ) : (
            // Material date pickers work in UTC days: send the local day as a UTC day and read it back the same way.
            <DatePickerDialog {...dialog} initialDate={`${format(date, 'yyyy-MM-dd')}T00:00:00.000Z`}
              onDateSelected={d => { setOpen(false); onPick(d.toISOString().slice(0, 10)) }} />
          )}
        </Host>
      ) : null}
      {open && ios ? (
        <DateTimePicker
          value={date}
          mode={mode}
          display={mode === 'date' ? 'inline' : 'spinner'}
          accentColor={t.brand}
          style={{ height: mode === 'date' ? 340 : 180 }}
          onValueChange={(_, d) => onPick(mode === 'date' ? format(d, 'yyyy-MM-dd') : format(d, 'HH:mm'))}
        />
      ) : null}
    </View>
  )
}

/** Every Material picker colour from the app's palette, so no part falls back to the wallpaper colours. */
const pickerColors = (t: Theme) => ({
  containerColor: t.card, titleContentColor: t.text2, headlineContentColor: t.ink, weekdayContentColor: t.text2,
  subheadContentColor: t.text2, navigationContentColor: t.text2, dividerColor: t.line,
  yearContentColor: t.ink, currentYearContentColor: t.brand, selectedYearContentColor: t.onBrand, selectedYearContainerColor: t.brand,
  dayContentColor: t.ink, selectedDayContentColor: t.onBrand, selectedDayContainerColor: t.brand,
  todayContentColor: t.brand, todayDateBorderColor: t.brand,
  clockDialColor: t.surface, clockDialContentColor: t.ink, clockDialSelectedContentColor: t.onBrand, selectorColor: t.brand,
  timeSelectorContainerColor: t.surface, timeSelectorContentColor: t.ink,
  timeSelectorSelectedContainerColor: t.brandSoft, timeSelectorSelectedContentColor: t.brandDark,
  periodSelectorBorderColor: t.line, periodSelectorContainerColor: t.surface, periodSelectorContentColor: t.ink,
  periodSelectorSelectedContainerColor: t.brandSoft, periodSelectorSelectedContentColor: t.brandDark,
})

const styles = StyleSheet.create({
  group: { padding: space.md, gap: space.md },
  groupHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm + 4 },
  tile: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  groupTitle: { flex: 1, fontSize: 16, fontWeight: '600' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  chip: { minHeight: 40, borderRadius: radius.pill, borderWidth: 1, paddingHorizontal: space.md, justifyContent: 'center' },
  input: { minHeight: 48, borderRadius: radius.control, borderWidth: 1, paddingHorizontal: space.md, paddingVertical: space.sm, fontSize: 16 },
  field: { flexDirection: 'row', alignItems: 'center', gap: space.sm + 4, minHeight: 48, borderRadius: radius.control, borderWidth: 1, paddingHorizontal: space.md },
})
