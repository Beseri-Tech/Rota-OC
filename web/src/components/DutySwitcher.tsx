import { Menu, UnstyledButton } from '@mantine/core'
import { IconCheck, IconChevronDown } from '@tabler/icons-react'
import { useDuty, useMe } from '../auth'
import { ADMIN_SECTIONS, adminSectionOf } from '../pages/admin/adminSections'
import { DUTY_LABEL } from '../lib'

/** Does this page show the rota picked in the switcher? The others show your own, or every rota. */
export const followsSwitcher = (pathname: string) => pathname === '/rota' || pathname === '/overview' ||
  (pathname.startsWith('/admin') && ADMIN_SECTIONS.find(s => s.value === adminSectionOf(pathname.split('/')[2]))!.perRota)

/** Which rota is being managed, in that rota's colour. Shown only to people who run more than one. */
export function DutySwitcher() {
  const { duty, duties, setDuty } = useDuty()
  const own = useMe().data?.duty
  if (duties.length < 2) return null
  return (
    <Menu position="bottom-end" withinPortal width={230}>
      <Menu.Target>
        <UnstyledButton className={`rota-switch rota-tone ${duty.toLowerCase()}`} aria-label={`Managing ${DUTY_LABEL[duty]}. Change rota`}>
          <span className="rota-switch-label">Managing:</span> <b>{DUTY_LABEL[duty]}</b>
          <IconChevronDown size={14} />
        </UnstyledButton>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Label>Rota to manage</Menu.Label>
        {duties.map(d => (
          <Menu.Item key={d} onClick={() => setDuty(d)} aria-current={d === duty || undefined} fw={d === duty ? 600 : undefined}
            leftSection={<span className={`rota-dot ${d.toLowerCase()}`} />} rightSection={d === duty ? <IconCheck size={16} /> : null}>
            {DUTY_LABEL[d]}{d === own && <span className="rota-own"> Your rota</span>}
          </Menu.Item>
        ))}
      </Menu.Dropdown>
    </Menu>
  )
}

/** Names the rota a page is about; stays in view while scrolling. On phones it also carries the switcher. */
export function RotaStrip() {
  const { duty, duties } = useDuty()
  const own = useMe().data?.duty
  return (
    <div className={`rota-strip rota-tone ${duty.toLowerCase()}`}>
      <span><b>{DUTY_LABEL[duty]} rota</b>{own && own !== duty && <span className="rota-strip-note">Not your own rota</span>}</span>
      {duties.length > 1 && <span className="rota-strip-switch"><DutySwitcher /></span>}
    </div>
  )
}
