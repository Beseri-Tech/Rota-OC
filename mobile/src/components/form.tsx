import type { ReactNode } from 'react'
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, type TextInputProps, View } from 'react-native'

import { space, radius, useTheme } from '@/theme'

import { Logo, styles as ui } from './ui'

export function FormPage({ title, children }: { title: string; children: ReactNode }) {
  const t = useTheme()
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: t.appBg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled" contentInsetAdjustmentBehavior="automatic">
        <Logo size={88} />
        <Text style={[ui.h1, { color: t.ink }]}>{title}</Text>
        <View style={styles.fields}>{children}</View>
      </ScrollView>
    </KeyboardAvoidingView>
  )
}

export function Field({ label, ...props }: { label: string } & TextInputProps) {
  const t = useTheme()
  return (
    <View style={{ gap: space.xs }}>
      <Text style={[ui.meta, { color: t.text2 }]}>{label}</Text>
      <TextInput
        {...props}
        placeholderTextColor={t.text3}
        style={[styles.input, { color: t.ink, backgroundColor: t.card, borderColor: t.line }]}
      />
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
  input: { minHeight: 48, borderWidth: 1, borderRadius: radius.control, paddingHorizontal: space.md, fontSize: 16 },
})
