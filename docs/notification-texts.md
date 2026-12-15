# Notification texts

Every text the system sends: Inbox notices, phone pushes and emails. The code is the source of truth; keep this file in step when a text changes.

## Channel rules

- **Inbox and push:** both show the server's **Title** and **Body** as they are. All kinds are pushed except **feedback**. At most 5 pushes per person per batch; the rest stay in the Inbox only. Android lists them under the notification category **"Rota-OC"**. The app's Inbox groups leave-opening notices for the same period under the newest.
- **Read by acting:** a notice that asks for something is marked read when it's done, wherever it's done (Home card, website or Inbox). A **swap request** is marked read when it is accepted, declined, withdrawn or closed; it links to `/my-oncall?swap={id}` so it can be found. A period's **leave-open** notices are marked read when the officer saves their leave for that period.
- **Email:** only when **Email: yes**. Subject and heading are the **Title**; the paragraphs are the **Email body** (or the **Body** when there is none), one per line; the button **"Open On-Call Rota"** opens **Link**.

**Placeholders**

| Placeholder | Example |
| --- | --- |
| `{period}` | `January 2027` |
| `{day}`, `{from}`, `{to}` | `Thu 21 Jan` |
| `{range}` (leave) | `21/1/2027 – 23/1/2027`, or `21/1/2027` for one day |
| `{time}` | `20 Dec 2026, 08:00` (Malaysia time) |
| `{deadline}` | ` Enter dates by Mon 15 Dec.`, or empty when there is no deadline |
| `{pct}` | the configured confirmed-leave share, `33` by default |
| `{name}`, `{officer}` | the person's name |

---

## Leave entry

### Period created, opens later
- **To:** on-call officers (minus excluded) · **Email:** yes · **Link:** My Leave
- **Title:** `{period} leave scheduled`
- **Body:** `Opens {time} for {from} – {to}.{deadline}`
- **Email body:** `Leave entry for the {period} rota ({from} – {to}) opens on {time}. You'll be told when it opens.{deadline}`

### Leave open now (created open, scheduled period opens, or opened early)
- **To:** on-call officers · **Email:** yes · **Link:** My Leave
- **Title:** `Apply leave: {period}`
- **Body:** `Open now for {from} – {to}.{deadline}`
- **Email body:** `Leave entry for the {period} rota ({from} – {to}) is now open.{deadline}`

### Opening time changed
- **To:** on-call officers · **Email:** yes · **Link:** My Leave
- **Title:** `{period} leave rescheduled`
- **Body:** `Now opens {time} ({from} – {to}).`

### Reminder, 24 hours before opening
- **To:** on-call officers · **Email:** yes · **Link:** My Leave
- **Title:** `{period} leave opens tomorrow`
- **Body:** `Opens {time} for {from} – {to}.`

### Reminder, 1 hour before opening
- **To:** on-call officers · **Email:** no · **Link:** My Leave
- **Title:** `{period} leave opens in 1 hour`
- **Body:** `Opens {time} ({from} – {to}).`

### Leave entry closed (period locked)
- **To:** on-call officers · **Email:** no · **Link:** My Leave
- **Title:** `{period} leave closed`
- **Body:** `Entries are locked. The rota is being prepared.`

### Extra leave points given
- **To:** the officer · **Email:** no · **Link:** My Leave
- **Title:** `+{points} leave point(s) credited`
- **Body:** `{reason}`, or `Credited by the admin for this period.`

---

## Rota

### Draft rota ready for review
- **To:** on-call officers · **Email:** yes · **Link:** My on-call
- **Title:** `{period} draft rota ready`
- **Body:** `Check your dates. Swaps close {day}.` or `Check your dates. Swaps are open until it's published.`

### Draft rota withdrawn
- **To:** on-call officers · **Email:** no · **Link:** My on-call
- **Title:** `{period} draft rota withdrawn`
- **Body:** `The admin is revising it. You'll be told when it's ready.`

### Rota published
- **To:** on-call officers · **Email:** yes · **Link:** My on-call
- **Title:** `{period} rota published`
- **Body:** `The final rota is out. Check your on-call dates.`

### Admin changed a day in the draft rota
- **To:** the officer taken off, and the officer put on · **Email:** no · **Link:** My on-call
- **Title (taken off):** `Removed from duty: {day}`
- **Title (put on):** `Assigned on-call: {day}`
- **Body (both):** `Changed in the {period} draft rota.`

### Admin swapped two officers in the published rota
- **To:** both officers · **Email:** yes · **Link:** My on-call
- **Title:** `On-call date changed ({period})`
- **Body:** `New on-call date: {new day} (was {old day}).`
- **Email body:** `The admin changed the published {period} rota. You're now on call on {new day} instead of {old day}.`

### Admin replaced an officer in the published rota
- **To:** the officer replaced, and the replacement · **Email:** yes · **Link:** My on-call
- **Title (replaced):** `Removed from duty: {day}`
- **Body (replaced):** `{replacement} now covers {day} ({period} rota).`
- **Title (replacement):** `Assigned on-call: {day}`
- **Body (replacement):** `You cover {day} in place of {officer} ({period} rota).`

---

## Swaps

The officer who asks gives `{from}` and takes `{to}`.

### Swap requested
- **To:** the officer asked · **Email:** yes · **Link:** My on-call
- **Title:** `Swap request from {name}`
- **Body:** `Proposed exchange ({period}). New on-call date: {from} (currently {to}).` plus, if a note was added, a new line `Note from {name}: {note}`

### Swap accepted
- **To:** the officer who asked · **Email:** no · **Link:** My on-call
- **Title:** `Swap accepted by {name}`
- **Body:** `Swap confirmed ({period}). New on-call date: {to} (was {from}).`

### Swap accepted (admin notice)
- **To:** admins · **Email:** no · **Link:** admin rota
- **Title:** `Swap confirmed: {period}`
- **Body:** `{officer A}: {to} (was {from}). {officer B}: {from} (was {to}).`

### Swap declined
- **To:** the officer who asked · **Email:** no · **Link:** My on-call
- **Title:** `Swap declined by {name}`
- **Body:** `On-call date unchanged: {from}.`

### Swap request withdrawn
- **To:** the officer asked · **Email:** no · **Link:** My on-call
- **Title:** `Swap request withdrawn by {name}`
- **Body:** `The proposed exchange of {to} for {from} was withdrawn. On-call date unchanged: {to}.`

### Swap request closed by a rota change
- **To:** both officers · **Email:** no · **Link:** My on-call
- **Title:** `Swap request closed ({from} ↔ {to})`
- **Body:** `Closed because {cause}. On-call dates unchanged.`, where `{cause}` is one of:
  - `the rota has changed`
  - `a new version of the rota is under review`
  - `the rota has been returned to draft`
  - `the rota has been published`

---

## Confirmed leave and leave requests

### Leave request sent (admin notice)
- **To:** admins · **Email:** no · **Link:** admin leave
- **Title:** `Leave request: {officer}`
- **Body:** the ranges and kinds, separated by `; `, e.g. `21/1/2027 – 23/1/2027 (trip); 5/2/2027 (CR)`. Kinds: `trip`, `CR`, `relief duty`, `other`.

### Leave request approved
- **To:** the officer · **Email:** yes · **Link:** Leave requests
- **Title:** `Leave approved: {range}`
- **Body:** `You won't be on call on these days.` plus, if the admin added a note, a new line `Note from the admin: {note}`

### Leave request not approved
- **To:** the officer · **Email:** yes · **Link:** Leave requests
- **Title:** `Leave not approved: {range}`
- **Body:** `Reason: {note}` and a new line `You can mark these days as your own leave, or send a new request.`

### Confirmed leave added by the admin (one range)
- **To:** the officer · **Email:** yes · **Link:** My Leave
- **Title:** `Confirmed leave: {range}`
- **Body:** `You won't be on call on these days.` and a new line `Reason: {reason}`
- **Email body:** `Confirmed leave has been recorded for {range}. Reason: {reason}` and a new line `You won't be put on call on these days. Your leave points and weekday allowance go down by {pct}% of what these days would cost as ordinary leave.`

### Confirmed leave added by the admin (several ranges)
- **To:** the officer · **Email:** yes · **Link:** My Leave
- **Title:** `Confirmed leave added`
- **Body:** `{range}, {range}, …` and a new line `Reason: {reason}`
- **Email body:** as for one range, listing every range

### Confirmed leave changed
- **To:** the officer · **Email:** yes · **Link:** My Leave
- **Title:** `Confirmed leave updated`
- **Body:** `Now {new range} (was {old range}).` and a new line `Reason: {reason}`

### Confirmed leave removed
- **To:** the officer · **Email:** yes · **Link:** My Leave
- **Title:** `Confirmed leave removed: {range}`
- **Body:** `Removed by the admin. You may be put on call on these days.`

---

## Feedback (Inbox only, never pushed)

- **To:** the hospital's admins, or master accounts for app feedback · **Email:** no · **Link:** admin feedback (opens on the website)
- **Title (admins):** `Feedback: {category}`
- **Title (masters):** `App feedback: {category}`
- **Body:** the message, cut at 200 characters with `…`

---

## Emails that aren't notices

### Invitation
- **Subject and heading:** `Welcome to On-Call Rota`
- **Paragraphs:**
  1. `Your On-Call Rota account is ready. It's the on-call rota and leave planner for dental officers at {hospital}.` (ending `officers.` when there is no hospital)
  2. `Sign in with the details below to manage leave, see your on-call dates and arrange swaps:`
- **Details:** `Email: {email}` and `Temporary password: {password}`
- **Button:** `Sign in`
- **Small print:** `You'll choose your own password when you first sign in. The temporary password expires in {n} days.`

### Password reset
- **Subject and heading:** `Reset your On-Call Rota password`
- **Paragraph:** `A password reset was requested for {email}.`
- **Button:** `Set new password`
- **Small print:** `This link works once and expires in {n} minutes. If you didn't ask for this, you can ignore this email; your password won't change.`

### Every email: header and footer
- **Header:** `On-Call Rota`, with `Dental Officers · Perlis` underneath
- **Footer:** `On-Call Rota · Dental Officers, Perlis` and `This is an automated message. Please don't reply; contact your rota administrator if you need help.`
- **Plain-text footer:** `On-Call Rota · Dental Officers, Perlis` and `This is an automated message.`
