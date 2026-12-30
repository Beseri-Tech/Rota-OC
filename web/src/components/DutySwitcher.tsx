import { Select } from '@mantine/core'
import { IconLayersLinked } from '@tabler/icons-react'
import type { Duty } from '../api'
import { useDuty } from '../auth'
import { DUTY_LABEL } from '../lib'

/** Shown only to admins who run more than one rota. */
export function DutySwitcher({ w = 170 }: { w?: number | string }) {
  const { duty, duties, setDuty } = useDuty()
  if (duties.length < 2) return null
  return (
    <Select size="xs" w={w} aria-label="Rota" allowDeselect={false} leftSection={<IconLayersLinked size={14} />}
      data={duties.map(d => ({ value: d, label: DUTY_LABEL[d] }))} value={duty} onChange={v => v && setDuty(v as Duty)} />
  )
}
