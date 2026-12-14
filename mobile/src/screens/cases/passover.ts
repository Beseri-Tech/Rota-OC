import { Linking, Share } from 'react-native'

import { auditPassover } from '@/api/cases'
import { type CaseText, normalizedCaseText, whatsAppText } from '@/utils/case-text'

/** The WhatsApp passover, built here: opens WhatsApp with the text, or the share sheet when WhatsApp isn't there. The audit record follows in the background. */
export async function sharePassover(id: string, c: CaseText) {
  const text = whatsAppText(normalizedCaseText(c))
  auditPassover(id)
  try {
    await Linking.openURL(`whatsapp://send?text=${encodeURIComponent(text)}`)
  } catch {
    await Share.share({ message: text })
  }
}
