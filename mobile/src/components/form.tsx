import { type ReactNode, useState } from 'react'
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, TextInput, type TextInputProps, View } from 'react-native'

import { space, radius, useTheme } from '@/theme'

import { Logo, styles as ui } from './ui'

export function FormPage({ title, children }: { title: string; children: ReactNode }) {
  const t = useTheme()
  return (
    // Edge-to-edge Android no longer resizes the window for the keyboard, so pad on both platforms.
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: t.appBg }} behavior="padding">
      <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled" contentInsetAdjustmentBehavior="automatic">
        <Logo size={88} />
        <Text style={[ui.h1, { color: t.ink }]}>{title}</Text>
        <View style={styles.fields}>{children}</View>
      </ScrollView>
    </KeyboardAvoidingView>
  )
}

/** A password field (secureTextEntry) gets a Show/Hide button. */
export function Field({ label, secureTextEntry, ...props }: { label: string } & TextInputProps) {
  const t = useTheme()
  const [shown, setShown] = useState(false)
  return (
    <View style={{ gap: space.xs }}>
      <Text style={[ui.meta, { color: t.text2 }]}>{label}</Text>
      <View style={[styles.box, { backgroundColor: t.card, borderColor: t.line }]}>
        <TextInput
          {...props}
          secureTextEntry={secureTextEntry && !shown}
          placeholderTextColor={t.text3}
          style={[styles.input, { color: t.ink }]}
        />
        {secureTextEntry ? (
          <Pressable
            onPress={() => setShown(s => !s)}
            hitSlop={8}
            style={styles.toggle}
            accessibilityRole="button"
            accessibilityLabel={shown ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}>
            <Text style={[ui.meta, { color: t.brand }]}>{shown ? 'Hide' : 'Show'}</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  )
}

export function FormError({ message }: { message: string | null }) {
  const t = useTheme()
  return message ? <Text accessibilityRole="alert" style={[ui.body, { color: t.error }]}>{message}</Text> : null
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', padding: space.lg, gap: space.md },
  fields: { alignSelf: 'stretch', gap: space.md },
  box: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: radius.control },
  input: { flex: 1, minHeight: 48, paddingHorizontal: space.md, fontSize: 16 },
  toggle: { minHeight: 48, minWidth: 48, justifyContent: 'center', alignItems: 'center', paddingHorizontal: space.md },
})
