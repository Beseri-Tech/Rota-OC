import { Linking, Share } from 'react-native'

import { fetchPassover } from '@/api/cases'

/** The WhatsApp passover: opens WhatsApp with the text, or the share sheet when WhatsApp isn't there. Throws if the text can't be fetched. */
export async function sharePassover(id: string) {
  const text = await fetchPassover(id)
  try {
    await Linking.openURL(`whatsapp://send?text=${encodeURIComponent(text)}`)
  } catch {
    await Share.share({ message: text })
  }
}
