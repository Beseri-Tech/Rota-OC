import { Anchor, Container, List, Stack, Text, Title } from '@mantine/core'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { AGENCY } from '../agency'

// Public (no sign-in). Written from what the app does: keep in step with the account, ETAP profile, case log, push and
// session code when those change. Agency facts come from ../agency.ts.

const Section = ({ n, title, children }: { n: number; title: string; children: ReactNode }) => (
  <Stack gap="xs" component="section">
    <Title order={2} size="h3">{n}. {title}</Title>
    {children}
  </Stack>
)
const P = ({ children }: { children: ReactNode }) => <Text>{children}</Text>
const Items = ({ children }: { children: ReactNode }) => <List spacing={4}>{children}</List>

export function PrivacyPage() {
  return (
    <Container size="sm" py="xl">
      <Stack gap="lg">
        <div>
          <Anchor component={Link} to="/" size="sm">Rota-OC</Anchor>
          <Title order={1} mt={4}>Privacy policy</Title>
          <Text c="dimmed" size="sm">Rota-OC, the on-call rota for dental officers. Owned by {AGENCY.name}. Last updated: {AGENCY.effectiveDate}.</Text>
        </div>

        <Section n={1} title="Privacy">
          <P>{AGENCY.name} ("the agency") owns and runs Rota-OC, on the website and in the phone app. We collect only what the rota, leave, swaps, the ETAP claim and the case log need. We do not sell your data, show advertisements or use tracking or analytics tools.</P>
        </Section>

        <Section n={2} title="Personal information (disclaimer)">
          <P>Rota-OC is for the agency's own officers and administrators. Your account is created by an administrator, and what you enter is your own responsibility: please give correct information and do not put another person's details, or anything unrelated to your work, in free-text fields. Links to other websites (for example a shared document) follow their own policies, which this policy does not cover.</P>
        </Section>

        <Section n={3} title="Data collected and shown">
          <P>What we hold:</P>
          <Items>
            <List.Item><b>Account:</b> your name, staff code, email address, role, hospital, and a password (stored only as a one-way hash, never in plain text). We also keep when you last signed in.</List.Item>
            <List.Item><b>Rota and leave:</b> your on-call duties, leave and preferred days, leave requests with their reasons and any supporting document you attach, and swap requests.</List.Item>
            <List.Item><b>Phone number:</b> if you provide one, so colleagues can reach the officer on call.</List.Item>
            <List.Item><b>ETAP profile (optional, only if you claim):</b> your identity card number and bank account details, used to prepare your claim.</List.Item>
            <List.Item><b>Case log (optional):</b> cases you record while on call, which can include patient details. Record only what you need for your claim and handover.</List.Item>
            <List.Item><b>Phone app:</b> a device token so we can send notifications, and the app version.</List.Item>
            <List.Item><b>Email:</b> a record of the emails we send you (invitations, password resets, notices).</List.Item>
          </Items>
          <P>Who can see it:</P>
          <Items>
            <List.Item><b>Officers</b> see the published rota, which shows colleagues' names and who is on call, together with the on-call phone numbers.</List.Item>
            <List.Item><b>Administrators</b> of your hospital see rota, leave, requests and accounts for that hospital, and approve or reject leave requests.</List.Item>
            <List.Item><b>Your ETAP profile and case log</b> are not part of the rota that colleagues browse. They are visible to you, to administrators, and, for a case, to the officers involved in it or that you share it with.</List.Item>
          </Items>
          <P>Where it is kept: on the agency's servers and database, with uploaded documents in private storage. Backups are kept for recovery. Push notifications go through the Expo and Google or Apple notification services, which receive the notification text and your device token.</P>
          <P>How long: we keep your records while you are an officer, so the rota and leave history stay correct. When an officer leaves, an administrator marks the account as left and it can no longer sign in; history may be kept for the rota's records. Documents that are no longer attached to anything are removed automatically. Ask the contact below if you want your data corrected or removed.</P>
          <P>Cookies: the website sets one session cookie ("rota_session") so you stay signed in. It is needed for sign-in, is not used for tracking, and ends when you sign out or the session expires (12 hours, or up to 30 days for officers who tick "Stay signed in"). There are no advertising or analytics cookies.</P>
          <P>Notifications: the phone app asks permission before sending notifications. You can refuse, or turn them off in the phone's settings; Rota-OC still works.</P>
        </Section>

        <Section n={4} title="Effect of refusing to give data">
          <P>Your name, email and hospital are needed to have an account, so without them you cannot use Rota-OC. The phone number, ETAP profile and case log are optional: if you do not give them, the rota and leave still work, but you cannot prepare an ETAP claim, and colleagues cannot call you through the app. Refusing notifications means you will not be alerted on your phone; you can still see everything in the app and website.</P>
        </Section>

        <Section n={5} title="Confidentiality">
          <P>We treat your data as confidential and use it only to run the rota, leave, swaps, ETAP claims and the case log. We do not share it with anyone outside the agency and its service providers, unless the law requires it. We handle personal data in line with the Personal Data Protection Act 2010 (Act 709). You may ask to see the data we hold about you and to have it corrected, using the contact below.</P>
        </Section>

        <Section n={6} title="Data security">
          <Items>
            <List.Item>Traffic between your device and our servers is encrypted (HTTPS).</List.Item>
            <List.Item>Passwords are stored as one-way hashes, and the sign-in session cookie cannot be read by page scripts.</List.Item>
            <List.Item>The phone app can lock with your phone's Face ID, fingerprint or screen lock, and keeps its saved copy of the rota in an encrypted store on the phone. Signing out removes it.</List.Item>
            <List.Item>Patient details in the case log and your ETAP bank and identity details are never stored on the phone; they are only fetched from the server when shown.</List.Item>
            <List.Item>Uploaded documents are kept in private storage and opened only through the app after you sign in.</List.Item>
            <List.Item>Access is limited by role: officers, administrators and supervisors see only what their role needs.</List.Item>
          </Items>
          <P>Please keep your password private, do not tick "Stay signed in" on a shared computer, and use the app lock.</P>
        </Section>

        <Section n={7} title="Changes to this policy, and contact">
          <P>We may update this policy. The date above shows when it last changed, and the latest version is always on this page.</P>
          <P>Questions, or a request to see or correct your data:</P>
          <Items>
            <List.Item>{AGENCY.name}</List.Item>
            {AGENCY.address ? <List.Item>{AGENCY.address}</List.Item> : null}
            <List.Item>Email: {AGENCY.email}</List.Item>
            <List.Item>Phone: {AGENCY.phone}</List.Item>
          </Items>
        </Section>

        <Text size="xs" c="dimmed" ta="center">Developed by Beseri-Tech</Text>
      </Stack>
    </Container>
  )
}
