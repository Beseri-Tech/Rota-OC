# Rota-OC mobile app: plan

Status: draft, revised 2026-12-12 after the [review](mobile-app-plan-review.md). Nothing built yet.

One app for Android and iOS, built with **React Native + Expo**, talking to the **existing API** (`api/Rota.Api`). The web app stays as it is. Base the work on `staging` (it already has the "Stay signed in" cookie, item 2).

---

## 1. Scope

**v1 is for officers.** Admin work (generating the rota, people, periods, reports, approvals) stays on the web: it needs big tables and a keyboard.

| In v1 | Later (v1.1+) | Web only |
|---|---|---|
| Sign in, change password, forgot password | Case log (quick entry while on call) | Admin pages |
| Home: next on-call, swaps, open period | ETAP claim | Reports, imports, audit |
| Rota (published month) | Supervisor approvals | Excel/PDF exports |
| My Leave (pick dates, live caps, save) | Hospital switcher for masters | |
| Leave requests (view, cancel) | | |
| Swaps (request, accept, decline, cancel) | | |
| Notifications + push | | |
| Help/Rules, changelog, sign out | | |

Case log and ETAP hold patient data; they wait until the cache encryption (item 12) has been in use for a while.

---

## 2. App stack (Expo)

Keep it to what Expo ships, plus React Query. Checked against the Expo agent skills (`expo-overview`, `expo-router`, `expo-ui`, `expo-data-fetching`, `expo-native-ui`, `expo-project-structure`, `eas-app-stores`, `eas-update`, `expo-dev-client`).

| Need | Choice | Why |
|---|---|---|
| Framework | Latest Expo SDK (56 or later, for the universal `@expo/ui`), TypeScript, Expo Router | File-based routes, one codebase, EAS builds for both stores |
| Tabs and screens | `NativeTabs` (real iOS/Android tab bar) with a `Stack` inside each tab; day detail and swap confirm as `formSheet` routes | Native look and gestures for free; no custom modal code |
| Controls | `@expo/ui`: `BottomSheet`, `Menu` (period picker), `Switch`, `List`/`FieldGroup` for the More screen | Real SwiftUI / Jetpack Compose controls; no `@gorhom/bottom-sheet`, no RN `Picker` |
| Long lists | `FlatList` (Inbox, leave requests) | `@expo/ui` `List` is for short fixed groups, not feeds |
| Requests | `expo/fetch`, no axios | Expo's own fetch |
| Server state | `@tanstack/react-query`; cached data stays on screen when a refresh fails, `isLoading` vs `isFetching`, `RefreshControl` for pull-to-refresh | Caching, retries, refetch on focus; ETag/304 aware fetcher |
| Network state | `@react-native-community/netinfo` wired to React Query's `onlineManager` | Pauses queries offline; Save shows "needs a connection" |
| Tokens | `expo-secure-store` (never AsyncStorage) | Keychain (iOS) / Keystore (Android) |
| Encrypted cache | `expo-sqlite` built with SQLCipher (`useSQLCipher` config plugin), key kept in SecureStore; React Query persister writes to it | Encrypted at rest with an Expo package, no MMKV; delete the database and key on sign-out |
| Settings | `expo-sqlite/localStorage` | Small non-secret prefs (last period viewed) |
| Push | `expo-notifications` | Device push token on both platforms |
| Icons | `expo-symbols` (SF Symbols) on iOS, Material icons on Android (`md` on tab triggers) | Native icon sets; no SF-only icons |
| Haptics | `expo-haptics` on save and swap accept (iOS) | The "peak" moments |
| App lock | `expo-local-authentication` | Unlock with the phone's own lock: Face ID, Touch ID, fingerprint, face unlock, or the phone's PIN, pattern or passcode (section 3) |
| Dates | `date-fns` (same rules as `web/src/dates.ts`) | |
| App version header | `expo-application` (`nativeApplicationVersion`) | Sent as `X-App-Version` for item G |
| Dev and test | Development build (`expo-dev-client`), not Expo Go | Push notifications and SQLCipher need a custom build |
| Builds and store upload | EAS Build + EAS Submit, `appVersionSource: "remote"` with `autoIncrement` | Build numbers managed by EAS |
| JS-only fixes | EAS Update, channels `preview` (staging API) and `production`, `fingerprint` runtime version set by `eas update:configure` | A fix reaches phones without a store review; native changes still need a build |

Folder: `mobile/` at the repo root, next to `web/` and `api/`, scaffolded with `npx --yes @expo/agent-cli@latest new mobile`, laid out as the Expo default:

```
mobile/
  src/
    app/                 routes only (kebab-case files)
      _layout.tsx        auth gate (waits for SecureStore before routing) + NativeTabs
      sign-in.tsx
      (home)/  (rota)/  (leave)/  (inbox)/  (more)/   one Stack per tab
    screens/             screen bodies the routes render (home/, rota/, my-leave/ ...)
    components/          shared UI: day-cell, shift-card, empty-state
    api/                 client.ts (fetch + refresh + ETag), types.ts, queries.ts
    hooks/  utils/  theme.ts
  app.json  eas.json  package.json
```

Shared types: copy `web/src/api.ts` DTO types into `mobile/src/api/types.ts` for v1; extract a shared package only if they drift.

The app must wait until SecureStore has been read before choosing Sign in or Home, or a signed-in officer sees Sign in for a moment on every launch.

Project rules for agents: run `npx --yes @expo/agent-cli@latest agents:setup` once, which adds an Expo block to `AGENTS.md` (needs the owner's OK: it also writes to the home folder).

---

## 3. Screens and UX

### Navigation

Bottom tab bar, 5 tabs, all in the thumb zone:

**Home · Rota · My Leave · Inbox · More**

- Inbox shows the unread count badge (same number as the web bell).
- More: Leave requests, Swaps, Help/Rules, Changelog, Change password, Sign out, app version ("Developed by Beseri-Tech").

### Name and logo

- App name: **Rota-OC** (home screen label, store listing, Face ID prompt), the same name as the web app.
- Logo: the current Rota-OC logo, `web/public/favicon.svg` (teal calendar with a white cross), the one in the web header. No new logo.
- From that SVG, export once and commit to `mobile/assets/`:
  - `icon.png` 1024×1024, the logo centred on a solid `#ecfeff` background (iOS icons can't be transparent).
  - Android adaptive icon: `adaptive-icon.png` foreground (logo inside the middle 66% safe zone, transparent) + `backgroundColor: "#ecfeff"`.
  - `splash-icon.png` for `expo-splash-screen`, logo on `#f3f8fa` (the app background), dark variant on `#0f2a33`.
- `app.json`: `name: "Rota-OC"`, `slug: "rota-oc"`, bundle id / package `uk.zogami.rotaoc` (or Beseri-Tech's own domain, to confirm before the first store build: it can't change later).

### Visual system (reuse the web tokens)

- Colours from `web/src/styles.css`: base `--app-bg #f3f8fa` / white cards (60%), `--ink #0f2a33` text (30%), teal `--brand #0e7490` for CTAs and the active tab only (10%).
- Day types keep the web's signature colours so officers recognise them: on call `--shift-*` (cyan), leave `--leave-*` (rose), preferred `--pref-*` (indigo), confirmed leave `--confirmed-*` (purple), holiday `--holiday-text` (green), peak `--peak-text` (amber). Red is only for "Full" and errors.
- Type: system font (SF Pro / Roboto), 4 sizes (28 / 20 / 16 / 13), 2 weights (400, 600). Tabular numbers for points, counts, dates.
- 8-pt grid: 16 screen padding, 24 card padding, 8/16 inside groups, 32 between groups. Cards `radius 16`, soft teal-tinted shadow.
- Tap targets ≥ 44 pt; day cells in the calendar 44×44 minimum. Supports Dynamic Type / font scale and dark mode (tokens get a dark set).

### App lock (unlock with the phone's own lock screen)

The app stays signed in for weeks (refresh token), so anyone holding an unlocked phone could open it. The lock reuses **whatever the officer already uses to unlock their phone**; Rota-OC has no PIN of its own to forget.

- **How**: `expo-local-authentication` `authenticateAsync` with `disableDeviceFallback: false`. The phone shows its own prompt: Face ID / Touch ID on iPhone, fingerprint or face unlock on Android, and falls back to the phone's PIN, pattern or passcode if biometrics fail or aren't set up.
- **When**: on every cold start while signed in, and on returning to the app after **5 minutes** in the background. Not between tabs, not after a short switch to WhatsApp.
- **On by default**, after the first sign-in: a one-time card "Rota-OC will ask for Face ID (or your phone's lock) when you open it". More › Security has a switch to turn it off in v1; it becomes required when Case log arrives in v1.1 (patient data).
- **No lock screen on the phone** (`getEnrolledLevelAsync()` returns none): the lock can't work; show a one-time notice "Set a screen lock on your phone to protect Rota-OC" and carry on. Case log (v1.1) will refuse to open in that case.
- **Lock screen**: the Rota-OC logo, "Rota-OC is locked", an **Unlock** button (opens the prompt again) and **Sign out**. Cancelling the prompt leaves the officer here; the phone itself handles lockout after too many tries.
- **App switcher**: when the app goes to the background, cover the screen with the logo so the snapshot in the switcher doesn't show the rota or leave.
- **Tokens**: stored in SecureStore with `keychainAccessible: WHEN_UNLOCKED_THIS_DEVICE_ONLY` (not in backups, not moved to a new phone). The lock is a gate in the app, not tied to the tokens: adding a new fingerprint doesn't sign the officer out.
- **Not a server control**: the server doesn't know about the lock. Taking access away is still the security stamp and token revocation (4A).
- **Config**: the `expo-local-authentication` config plugin sets the iOS Face ID text, "Rota-OC uses Face ID to unlock the app". Face ID needs the development build, not Expo Go.
- **Tests** on real phones: Face ID, fingerprint, PIN only, no screen lock at all, cancel then Unlock, background 4 minutes (no prompt) vs 6 minutes (prompt), the switcher snapshot, the switch off in More.

### Screens

**Sign in** – email, password, "Stay signed in" is implied (the app always keeps a refresh token). Forgot password opens the same email flow as the web. Temporary password → straight to Change password (the API already flags `must_change`).

**Home** (the screen opened most)
1. Big card: *"Next on call: Sat 19 Dec, 2 days away"* with clinic/location. Empty state: *"No on-call in the published rota yet."*
2. Action strip if something needs the officer: swap request waiting (Accept / Decline inline), period open for leave with deadline countdown, leave request decided.
3. "This month" mini list of my shifts.
Pull to refresh.

**Rota** – month view of the published rota; my days highlighted with the shift colour, tap a day for who's on call (only what the web rota already shows). Period picker at the top. On my own days the day details hold an **Ask for a swap** button; long-press is only a shortcut.

**My Leave** (the peak moment)
- Header: points left, weekdays left (big numbers, labels small) – from `leave-rules`.
- Month calendar: tapping a day opens three actions, **Request leave**, **Prefer on-call** and **Clear**. Only the action the rules forbid is turned off, with the reason under it. Blocked weekdays and clinic event days are greyed and not tappable; confirmed leave is purple and locked.
- Each day shows "x left" from the live cap check. A full day shows **Full**: leave is off there, but **Prefer on-call is still allowed** (the server only caps leave). Screen readers hear "full for leave, preferred on-call allowed".
- Sticky bottom bar: "3 changes · Save". Save is online only; offline the bar says "You're offline, saving needs a connection".
- Success: bar turns into a green check + "Leave saved for Jan–Feb", light haptic. Refusal: the API's message shown on the day(s) it names; the calendar refreshes caps.
- Changed elsewhere (409, see 4C): the draft is kept, the dates that changed on the web are marked, and the officer picks "Use mine" or "Use the saved one".
- Deadline passed / locked / not included: read-only banner with the API's message.

**Leave requests** – list with status chips (pending / approved / rejected), cancel a pending range. New request with document upload (camera or file) – v1.1 if upload needs more work.

**Swaps** – incoming and outgoing, Accept / Decline / Cancel, each confirmed in an `@expo/ui` `BottomSheet`.

**Inbox** – notifications list, unread bold, tap = mark read + open the linked screen (`Link` like `/my-oncall` maps to an app route). "Mark all read".

**States everywhere**: skeleton on first load, cached data shown with "Updated 5 min ago" when offline, friendly empty states with one action, error with Retry. "Please update" full-screen block with a store button (item 10).

---

## 4. API changes

Ordered so each one ships on its own (web first, then the app can rely on it). Each lands in `staging` without a version bump; everything is released later as one new version when the owner decides.

### A. Token sign-in for the app (item 1) and instant revocation (item 3)

Today: cookie only; `Session.ValidateAsync` checks the account on **every** request against the database.

- New table **`Devices`** (one row per signed-in phone; used for both refresh tokens and push):
  `Id, AccountId, Platform (ios/android), AppVersion, PushToken?, RefreshTokenHash, RefreshExpiresAt, CreatedAt, LastSeenAt`.
- `POST /api/auth/token` – email + password (same rate limit and `Passwords.Verify` as `/login`) → `{ accessToken (15 min), refreshToken (60 days), expiresIn, deviceId, mustChangePassword }`.
- Refresh token format **`<deviceId>.<32 random bytes>`**; only the secret's SHA-256 is stored. The id finds the device even for a spent token, so reuse can be detected.
- `POST /api/auth/token/refresh` – looks up the device by id, compares the hash, and rotates (old token dies). Hash mismatch = a spent token was replayed: **revoke that device** and return 401. Also checks the security stamp, enabled and not Left.
- **Temporary password**: the access token carries `must_change`, so the existing fallback policy already limits it to `/me`, change-password and sign-out. `POST /api/auth/change-password` called with a bearer token returns **fresh tokens** for the same device (the stamp changed, so the old ones die); with a cookie it behaves as today.
- `POST /api/auth/token/revoke` – sign-out: deletes the device row (also removes its push token).
- Access token: ASP.NET's built-in **bearer token** scheme (`AddBearerToken`), protected with the Data Protection keys already stored in the database, same claims as the cookie (`aid`, `pid`, `stamp`, `fid`, role). No JWT library needed.
- A policy scheme picks **Bearer** when an `Authorization` header is present, else the cookie; all existing endpoints and policies work unchanged.
- Bearer requests are not subject to CSRF the way cookies are, and the cookie stays `SameSite=Strict` for the web.
- **Stamp check cache**: `ValidateAsync` and the bearer `OnMessageReceived/OnTokenValidated` share one `IMemoryCache` lookup keyed by account id, 30 s. Password change, role change, disable and "Left" on this container evict the entry at once; other containers see it within 30 s. Comment it with `ponytail:` (per-container cache; move to Redis or a pub/sub evict if containers grow).
- Tests in `AuthTests.cs`: the whole journey invitation → temporary password → token sign-in → change password → new tokens → first rota request; refresh rotation; replay of a spent token revokes the device; disabled account → 401 on next request; Left officer → refresh refused.

### B. Sync: small refreshes (item 4)

Rather than "changed since" columns on every table, use **ETags** on the read endpoints the app polls: `/api/periods`, `/api/holidays`, `/api/periods/{id}/rota`, `/api/people/{id}/entries`, `/api/periods/{id}/leave-rules`, `/api/notifications`, `/api/swaps`, `/api/leave-requests/mine`.

- One endpoint filter: hash the JSON response → `ETag`; `If-None-Match` match → `304` with no body.
- Every response gets `X-Server-Time` (UTC); the ETag is the data version.
- Saves the network bytes (most refreshes become ~200-byte 304s); the database still runs the query. If DB load becomes the problem, add `UpdatedAt` columns and true "changed since" for the rota only.
- `Cache-Control: private, no-cache` so Cloudflare never caches personal data.

### C. Live day caps and safe saves (items 5, 6)

Already mostly there:
- `GET /api/periods/{id}/leave-rules?personId=` returns `DayCaps()` and the others-off counts; the app calls it when My Leave opens, on focus and after every save. Add a light `GET /api/periods/{id}/day-status?from=&to=` (cap, taken, full per day) only if the full rules call proves too heavy.
- `PUT /api/people/{id}/entries` replaces the officer's whole set for the period. Keep `pg_advisory_xact_lock` per period. Replacing alone is **not** safe across devices: an old phone draft would wipe a date added on the web since. So:
  - `GET .../entries` returns a `revision` (hash of the officer's leave and preferred dates for the period); the save sends it back (`If-Match` or a body field). The web sends it too.
  - Inside the lock: revision matches → save. Doesn't match but the stored dates already **equal the body** → 200 (a retry after a lost response). Otherwise → **409** with the current entries and revision; nothing is changed.
  - Tests: two clients editing the same officer and period; a retry of a save whose response was lost.
- Make the refusal machine-readable: limit errors already return 400 ValidationProblem; add a `code: "day-full"` and the full `dates` to the problem so the app can mark the days red. Add a test that a day filled by someone else between open and save returns 400, never 500.
- Optional `Idempotency-Key` header: skip; revision + "already equal" covers retries.

### D. Push notifications, one notification for web and phone (item 7)

The `Notifications` table is already per account with one `Id` and one `ReadAt`, so **read on the web = read on the phone** for free. Push just announces the same row.

- Add `PushedAt` to `Notifications` (null = not pushed yet). The migration sets it to now on **every existing row**, so the first run doesn't push old alerts. `Notifier` keeps writing rows inside the same transaction as the change, as today (an outbox, like the email one).
- Worker job (item 9), woken by PostgreSQL NOTIFY (a trigger on insert; a 30 s timer is the safety net): notifications with `PushedAt == null` and kind in the **existing** names `swap-request, swap-accepted, published, shift-changed, period-open, confirmed-leave` → devices and unread counts for the whole batch in one query each → one message per device, many in parallel → set `PushedAt`.
- Sending: **direct to FCM (Android, HTTP v1 with a service account) and APNs (iPhone, token auth with a `.p8` key)**, no Expo relay and no extra packages. The worker needs outbound HTTPS to `oauth2.googleapis.com`, `fcm.googleapis.com` and `api.push.apple.com`. A notice whose every send failed for a temporary reason (network, 429, 5xx) stays unpushed and is retried; a dead token (`UNREGISTERED`, APNs 410) is cleared; others are logged. A platform without credentials is skipped with one warning. Per-device delivery tracking: skipped, add it only if real gaps show. Huawei phones have no Google services, so they need Huawei Push Kit later (open item, see [gamma-publishing.md](gamma-publishing.md)).
- **Push text is generic, never the notification body**: "Your leave request has an update", "New swap request", "The December rota is out". Rejection reasons and other free text appear only after the app opens and the session is checked.
- Payload: `{ title, body (generic), data: { notificationId, link } }`. Tapping opens the link and calls the existing `POST /api/notifications/{id}/read`. Badge count = unread from the API.
- Register the push token with `PUT /api/devices/me/push-token` after sign-in (the phone's own FCM or APNs token, checked against its platform) and whenever the system rotates it.
- Leave decisions keep the existing kind `confirmed-leave` (staging uses it for both approve and reject); no new kind.

### E. Real client IP behind Cloudflare (item 8)

Today `ForwardedHeaders` clears `KnownProxies/KnownIPNetworks`, which trusts `X-Forwarded-For` **from anyone**: a client can fake its IP and dodge the 5-per-minute sign-in limit.
- Read `CF-Connecting-IP` instead (`ForwardedHeadersOptions.ForwardedForHeaderName = "CF-Connecting-IP"`), and only trust it from Cloudflare's published IP ranges (config list) or from the tunnel/proxy container.
- Several API containers: move the sign-in limit to a **Cloudflare rate-limiting rule** on `/api/auth/login` and `/api/auth/token` (5/min/IP), keep the in-app limiter as a per-container backstop. No Redis needed.

### F. A separate background worker (item 9)

Today every API container also runs the background jobs: Mailer, PeriodOpener, DocumentCleanup, DatabaseBackup and (by compose) migrations. With several API containers, each would send the same mail, open the same periods and take its own backup.

The worker becomes its own service: **its own container, with no public endpoints**, only `/api/health` for compose and monitoring. The API containers keep the endpoints and run no jobs, so they can be added or removed freely. Both use the same image and database; `Role` (`api` by default, or `worker`) picks what starts.

**Step 1, before any job moves: the mail worker re-reads the email switch.**
- Today `Mailer` caches the shared "email enabled" setting (`email.enabled`) in memory for the life of the process. That is safe only while one process does both: the admin's switch on the web updates the cache of the same process.
- Once the worker is separate, an admin switching email off through the API would update only the API's cache, and the worker would keep sending.
- Change: the mail loop reads `email.enabled` from the database **at the start of every batch**, before taking any queued mail (one small query per batch). `CanSend` when queuing reads it the same way. Remove the cached field.
- Switching email back on no longer wakes a worker in another process; queued mail goes on the worker's next poll (state the poll interval in the admin text).
- Test, still in one process: mail queued, switch off through the web, nothing is sent; switch on, the queued mail goes. Ship this on its own, then move the jobs.

**Step 2: move the jobs.**
- `Role=worker`: register the hosted services (Mailer loop, PeriodOpener, DocumentCleanup, DatabaseBackup, later the push sender from D). `Role=api`: register none of them; `Mailer` stays registered as a plain service everywhere so the API can still `Enqueue` mail inside its transactions.
- Migrations: `Database__MigrateOnStartup=true` only on the worker; API containers wait for the worker's `/api/health` in compose.
- Exactly one worker runs at a time (compose `replicas: 1`). Two workers would double-send; if that ever needs to change, the jobs need a database lock first.
- Test: with `Role=api`, no hosted service starts; with `Role=worker`, they all do. Then repeat step 1's test across two processes (API switches email off, worker sends nothing).

### G. API versioning and "please update" (item 10)

- The app sends `X-App-Version: 1.2.0` and `X-App-Platform: ios|android`.
- Middleware: if below `App:MinMobileVersion` → `426 Upgrade Required` problem with `code: "update-required"` and store links. No header = web = never blocked.
- Rule for the team: endpoints only ever **add** fields; renames/removals go behind a new path (`/api/v2/...`) and the old one stays until `MinMobileVersion` passes it. Add this rule to `AGENTS.md`.

### H. Database settings (item 11)

Config only: keep `Maximum Pool Size` and `Timeout=60` in the connection string and `max_connections` as in the load test; with several API containers, pool size × containers must stay under `max_connections` minus headroom for the worker and backups. Database stays on the same host/network as the API. Document the numbers in `.env.example`.

### I. Privacy (item 12)

- Server: the app uses the same endpoints and the same `CanAccess` checks as the web. **Done before the pilot**, not after:
  - `GET /api/periods/{id}/leave-rules?personId=` had no access check, so any signed-in user could read another officer's grant reason, rewards and deductions. Fixed separately on `staging` (officer: own id only; admins: anyone).
  - Review `/api/people/{id}` and `/api/periods/{id}/rota` payloads for fields the rota screen doesn't display (phone, IC, email) and drop them for non-admins.
  - Push text is generic (4D).
- App: tokens in SecureStore; React Query cache persisted to an SQLCipher-encrypted `expo-sqlite` database whose random key lives in SecureStore. Sign-out (or a 401 on refresh) → revoke call, delete the database and the key, unregister push. Case log/ETAP responses are never persisted (already `no-store`). Screenshots of patient screens blocked later (`expo-screen-capture`) when Case log comes in.

---

## 5. Order of work

0. **Privacy fixes** (4I): the `leave-rules` access check (separate PR) and the payload review.
1. **API A + G** (tokens, change-password renewal, refresh replay detection, stamp cache, min version) – unblocks the app.
2. **API E + F**: real client IP; then the mail worker re-reads the email switch before each batch (its own PR); only then the separate worker service. All safe on the web today.
3. **App shell and read-only pilot**: Expo project in `mobile/`, Rota-OC name, icon and splash from the current logo, sign in, app lock, tabs, Home, Rota, Inbox. Internal builds via EAS to a few officers on staging. Pilot tasks on their own phones: find the next shift when it falls next month; say who is on call on a chosen date; open the rota offline and tell when it was last checked.
4. **API B + C** (ETags, entries `revision` and 409, `day-full` code) → **My Leave** in the app, only once two-device saves are safe.
5. **API D** (devices push token, worker push sender) → push in the app.
6. Swaps, leave requests, polish, store listings (screenshots, privacy labels), release. The app is to be published through **GAMMA** under the Government of Malaysia account: requirements and gaps in [gamma-publishing.md](gamma-publishing.md). Before that, the web and API move to government hosting (MyGovCloud@PDSA): [mygovcloud-pdsa.md](mygovcloud-pdsa.md).
7. v1.1: Case log, ETAP.

## 6. Open questions

- Store accounts: not needed for release; GAMMA publishes under JDN's Government of Malaysia accounts, iPhones through JDN's Apple Enterprise account.
- Push: decided for the pilot, direct FCM/APNs from the worker (no third party in the path). Huawei Push Kit is a possible later addition.
- Should admins/supervisors get approvals in the app in v1, or web only?
- Bundle id / Android package: GAMMA requires `my.gov.onegovappstore.<name>` (see [gamma-publishing.md](gamma-publishing.md)). Change it once, before the first GAMMA build; the pilot keeps `uk.zogami.rotaoc`.
