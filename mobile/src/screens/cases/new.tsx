import { CaseForm } from './form'
import { PatientGate } from './gate'

export function NewCase() {
  return <PatientGate><CaseForm /></PatientGate>
}
