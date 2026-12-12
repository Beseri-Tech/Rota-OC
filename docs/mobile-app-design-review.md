# Rota OC mobile design review

Keep the teal identity and the four labeled tabs: Home, Rota, Inbox and More. Give each screen one clear priority. An upcoming shift or an action with a deadline deserves more prominence than an empty list or a settings row.

The floating gray gear in the screenshots is the development overlay. Hide it when capturing release screenshots.

## Home

Keep the date above the greeting and place the existing Rota OC logo or app icon at the upper right. Give Home one distinctive illustration: a small calendar page with a highlighted date and a crescent moon. Place it at the right edge of the main card, where it can shrink to make room for long names and larger text.

When the officer has no upcoming shifts, the published rota can still answer “Who’s covering today?” Use this order:

1. **On call today.** Use a deep teal card with a light mint label, the covering officer’s full name in white, and **View today’s rota →**. Allow names to wrap. Show all assigned officers when there are several. If today’s rota is unpublished, say so explicitly.
2. **Leave is open for Feb–Apr 2027.** Keep a white card with “Closes Friday, 1 January · 20 days left.” A compact **Enter leave ↗** button leaves space around the deadline. Give the external link an accessible label such as “Enter leave on the website.”
3. **Your schedule.** A single line, “No upcoming shifts for you,” is enough here.

When the officer has an upcoming shift, promote **Next on call** to the main card with the date, such as **Sat, 19 Dec**, in large type. Move today’s covering officer into a compact row below. If the signed-in officer is covering today, show **You’re on call today** once.

Remove the duplicate header bell and show the unread badge on the Inbox tab. Use a neutral surface for a deadline that is still 20 days away. Reserve amber for deadlines that need attention soon.

## Rota

Keep the scrollable months and the date-and-initials grid. Make the personal assignment the strongest visual cue in the calendar.

- Give weekend columns a subtle background tint. Use a teal outline for today and a solid teal fill with a visible **You** label for the officer’s shifts. Check a date that is both today and an assigned shift so both cues stay legible.
- Open a compact detail sheet with the full officer name when someone taps a date. Initials keep the grid readable at a glance, and the sheet resolves names without guesswork.
- Place “No on-call days for you this period” directly beneath the period dates as secondary text to bring the first month higher on the screen.

### Officer detail sheet

Size the bottom sheet to its content. The current single-officer view leaves a large empty area beneath a card that itself contains just one name.

- Place a drag handle above a header showing **Saturday, 12 December** on the left and the **Weekend** chip on the right. Keep a close action accessible to assistive technology.
- Place the officer row directly on the sheet. Use a teal-tinted initials avatar, a small **On-call officer** label and the full name. Add the clinic only when it is already available in the rota and helps identify coverage.
- Let the sheet end shortly after the final officer. Allow it to grow for multiple officers, long names or larger text. Cover the bottom navigation while the modal is open and return focus to the selected date on dismissal.

## Inbox

The redesign makes both shift dates visible. The remaining issue is the rhythm of the list. “This week” sits almost against the screen edge, the shift change reads like a two-column form, and three older leave notices repeat the same period in long titles. An officer has to interpret the layout anew for each message.

**Use one row layout.** Align the Inbox title, section headings and leading icons to the same 20-unit outer margin. Give every row a consistent icon column, a plain-language title, a short detail beneath it and a quiet received date at the upper right. Align dividers with the text column. Let long titles wrap and move the timestamp below at large text sizes. Retain the full-row tap target.

**Write for the event.** Put the useful change or action first. Keep the received date visually separate from the shift date or leave deadline. Example rows from the screenshots:

| Title | Detail | Received |
| --- | --- | --- |
| Your on-call date changed | Now **Sat 6 Feb** · Previously Thu 4 Feb | Mon |
| Feb–Apr rota published | View your assigned dates. | Mon |
| Leave entry is open | Feb–Apr 2027 · Enter dates by Fri 1 Jan. | 4 Dec |

Keep the explicit “Now” and “Previously” labels when dates stack on a narrow screen. The old date stays legible without a heavy strikethrough.

**Group reminders for the same leave period.** Show the newest notice first and offer **2 earlier reminders** when there are two older notices. Expanding the group reveals the originals and their timestamps. Keep unrelated events in chronological order within **This week** and **Earlier**. Use an absolute opening date in historical previews so a week-old “opens tomorrow” still makes sense.

**Give colour a consistent meaning.** Use a single size and outline weight for the icons. A pale teal icon can identify rota updates; reserve amber for a deadline that genuinely needs attention. Show unread items with a small teal dot and a semibold title, with an accessible unread label. A routine reminder can be unread without being urgent. Match the active Inbox tab indicator to the same pale teal used on Home and More.

**Keep the feed relevant to the recipient.** For a supervisor who receives feedback, label it **Bug report received** and open the report on tap. Show this category only to roles that handle it. When there is no useful preview, omit the body line.

## More

Keep the existing settings groups. Use the same teal for the enabled **App lock** switch and the selected appearance option. Give **Help** and **Change password** plain rows with consistent outline icons. Use a quiet red-text row for **Sign out** and keep the app version and “Developed by Beseri-Tech” together in the footer.

## Shared visual choices

| Element | Recommendation |
| --- | --- |
| Background and surfaces | Use near-white `#F7F9FA`, white surfaces and fine `#DCE4E7` dividers. Use spacing and dividers for routine sections and remove most shadows. |
| Colour | Use deep ink `#142D34` for primary text, slate `#52666D` for supporting text and teal `#0E7490` for actions and selection. |
| Typography | Keep the system font and support device text scaling. Start with 26 for screen titles, 20 for key dates, 16 for body text and 13–14 for metadata. |
| Spacing and shape | Start with 20 units of horizontal screen padding, 16 inside cards and 12–16 for corner radii. |
| Bottom navigation | Keep all four labels visible. Use consistent icon weight, slate for inactive tabs and teal for the selected tab. |

Start with two Home layouts: an officer with an upcoming shift, and an officer with no upcoming shift who can enter leave. Use those screens to settle the typography, spacing and action styling before carrying them across the app.

Developed by Beseri-Tech
