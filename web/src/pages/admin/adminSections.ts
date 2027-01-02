import {
  IconCalendarCog, IconCalendarUser, IconFileCertificate, IconFileText, IconMapPin, IconMessage2, IconPlaneDeparture, IconSum, IconUsers, IconWand,
} from '@tabler/icons-react'

/** The Manage sections: the side nav lists them, AdminPage shows the one in the URL (/admin/<value>; /admin = the first).
 *  perRota: shows the rota picked in the switcher; the others list everything you manage. */
export const ADMIN_SECTIONS = [
  { value: 'rota', label: 'Generate rota', icon: IconWand, perRota: true },
  { value: 'periods', label: 'Periods & holidays', icon: IconCalendarCog, perRota: true },
  { value: 'leave-entry', label: 'Enter leave', icon: IconCalendarUser, perRota: true },
  { value: 'leave', label: 'Confirmed leave', icon: IconPlaneDeparture, perRota: true },
  { value: 'tally', label: 'Tally', icon: IconSum, perRota: true },
  { value: 'people', label: 'People', icon: IconUsers, perRota: false },
  { value: 'locations', label: 'Clinics', icon: IconMapPin, perRota: false },
  { value: 'feedback', label: 'Feedback', icon: IconMessage2, perRota: false },
  { value: 'reports', label: 'Reports', icon: IconFileText, perRota: false },
  { value: 'surat-arahan', label: 'Surat arahan', icon: IconFileCertificate, perRota: false },
] as const

export type AdminSection = (typeof ADMIN_SECTIONS)[number]['value']

/** The section a path shows: /admin/people -> 'people'; /admin or an unknown name -> 'rota'. */
export const adminSectionOf = (sub: string | undefined): AdminSection =>
  ADMIN_SECTIONS.find(s => s.value === sub)?.value ?? ADMIN_SECTIONS[0].value
