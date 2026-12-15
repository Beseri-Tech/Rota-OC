# Rota OC mobile app plan review

Reviewed 2026-12-12 against the [mobile app plan](mobile-app-plan.md) and the local `origin/staging` snapshot at `d7e61d9`.

Keep v1 focused on officers. Pilot Home, Rota and Inbox on staging so officers can check their next shift, see who is on call and read updates. Add My Leave once saves are safe across the phone and web. Keep supervisor approvals on the web for v1.

## High priority

### 1. Protect leave edits made on another device

Section 4C treats a full-replacement save as safe to retry. If an officer opens January on their phone, adds a date on the web, then saves their phone draft, the period lock allows both saves in sequence. The phone can silently remove the date added on the web.

Return a revision with the officer’s entries and check it inside the save transaction. On a conflict, preserve the phone draft and show which dates changed. Test this with two clients editing the same officer and period, including a retry after a lost response.

### 2. Complete the first-login and token renewal flow

Section 4A needs to cover what happens immediately after an officer changes a temporary password. Staging rotates the security stamp and issues a fresh cookie. The phone would still hold bearer credentials tied to the old stamp. The proposed device record also stores only the current refresh-token hash, so a previously rotated random token alone cannot identify the device that presented it.

Keep temporary-password sessions restricted until the change succeeds. Specify how the phone receives fresh credentials and how the server recognizes a spent refresh token. Retain the existing per-request account check for the pilot. Test the whole journey from invitation to the first authenticated rota request, as well as refresh-token reuse and account disablement.

### 3. Keep leave decisions private on locked phones

Section 4D proposes forwarding the existing notification title and body to Expo. On staging, a rejection body includes the supervisor’s free-text reason. That reason could appear on a locked phone.

Send generic text such as “Your leave request has an update.” Fetch the decision after the app opens and validates the officer’s session. Move the privacy review in section 4I ahead of the pilot. Include the leave-rules endpoint, which accepts a person ID and returns officer-specific grant and leave details. Verify which accounts can retrieve those details.

## Medium priority

### 4. Keep preferred on-call available when leave is full

Section 3 makes a full day unselectable. An officer may still want to work that day, especially when several colleagues are off.

When an officer taps a date, show **Request leave**, **Prefer on-call** and **Clear**. Disable only the action the rules disallow and explain why. Test that an officer can mark a full leave day as preferred on-call, including with a screen reader.

### 5. Track push delivery per device

Section 4D uses one `PushedAt` timestamp for every device on an account. If delivery succeeds for one phone and fails for another, that timestamp cannot tell the worker which phone to retry. Existing notifications would also start with an empty timestamp and could trigger old alerts at rollout.

Set a rollout cutoff and track delivery per notification and device. Process Expo tickets and receipts, retry transient failures and clear invalid push tokens. Settle on one leave-decision event name across the producer and worker. The draft uses both `leave-approved/rejected` and `leave-decided`, while staging emits `confirmed-leave`. [Expo push delivery documentation](https://docs.expo.dev/push-notifications/sending-notifications/)

### 6. Preserve the email switch when separating the worker

Section 4F moves email delivery into a separate process. The mailer caches the enabled setting in memory. An admin could switch email off in the API while the worker continues sending queued mail.

Make the worker observe changes to the shared setting. Test with messages already queued, switch email off through the web, then turn it back on and verify delivery resumes. The read-only mobile pilot can proceed independently.

## Officer pilot on staging

Ask officers to complete these tasks on their own phones:

1. Find their next shift when it falls in the following month.
2. Identify who is on call on a chosen date.
3. Open the rota offline and tell when it was last checked.

When swaps are introduced, put **Ask for a swap** in the shift details so officers can discover it. Keep long-press as an optional shortcut.

*Developed by Beseri-Tech*
