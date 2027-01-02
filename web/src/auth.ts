import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import { useLocalStorage } from '@mantine/hooks'
import { ApiError, api, DUTIES, type Duty, type Me } from './api'
import { notifyError } from './lib'

/** The signed-in account, or null when signed out. Any 401 elsewhere resets it (see main.tsx). */
export function useMe() {
  return useQuery({
    queryKey: ['me'],
    queryFn: async (): Promise<Me | null> => {
      try {
        return await api.auth.me()
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null
        throw e
      }
    },
    staleTime: Infinity,
  })
}

export const isMaster = (me: Me | null | undefined) => me?.role === 'Master'
export const isAdmin = (me: Me | null | undefined) => me?.role === 'Admin' || me?.role === 'Supervisor' || isMaster(me)

/** Is this rota assigned by hand (no leave entry, no generator)? Specialists always are. */
export const isManualRota = (me: Me | null | undefined, duty: Duty | null | undefined) =>
  duty === 'Specialist' || (!!duty && !!me?.manualDuties?.includes(duty))

export { safeNext } from './safeNext'

export const MIN_PASSWORD = 10

/** Master only: work in another hospital (or none). Everything cached belonged to the old one, so the cache is dropped. */
export function useSwitchFacility() {
  const qc = useQueryClient()
  const navigate = useNavigate()
  return useMutation({
    mutationFn: api.auth.setFacility,
    onSuccess: me => { qc.clear(); qc.setQueryData(['me'], me); navigate('/home') },
    onError: e => notifyError(e, 'Could not switch hospital'),
  })
}

/**
 * The rota being managed: the one picked in the switcher (kept on this device), among those the signed-in person runs. Staff
 * only have their own. Pages about yourself (My leave, My on-call, ETAP) use me.duty instead, whatever is picked here.
 */
export function useDuty(): { duty: Duty; duties: Duty[]; setDuty: (d: Duty) => void } {
  const me = useMe().data
  const duties = isAdmin(me) ? me?.duties ?? DUTIES : me?.duty ? [me.duty] : ['Primary' as Duty]
  const [stored, setDuty] = useLocalStorage<Duty | null>({ key: 'rota-duty', defaultValue: null, getInitialValueInEffect: false })
  const duty = stored && duties.includes(stored) ? stored : me?.duty && duties.includes(me.duty) ? me.duty : duties[0]
  return { duty, duties, setDuty }
}
