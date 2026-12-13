import { Empty } from '@/components/ui'

import { useCaseById } from './detail'
import { CaseForm } from './form'
import { PatientGate } from './gate'

export function EditCase({ id, month }: { id: string; month: string }) {
  return <PatientGate><Edit id={id} month={month} /></PatientGate>
}

function Edit({ id, month }: { id: string; month: string }) {
  const { list, c } = useCaseById(id, month)
  if (!c) return <Empty title={list.isLoading ? 'Loading...' : 'Case not found'} />
  return <CaseForm editing={c} />
}
