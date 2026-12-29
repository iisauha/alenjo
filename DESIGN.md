# Alenjo design system

How Alenjo looks, moves and talks, and why. Every value here is read from `style.css`,
`index.html` and `app.js` as they are today, so this file describes the app, not a wish list.
If the code and this file disagree, fix one of them in the same change.

Contents: [Philosophy](#design-philosophy) · [Color](#color) · [Type](#type) ·
[Spacing, radius and size](#spacing-radius-and-size) · [Layout](#layout) · [Motion](#motion) ·
[Icons](#icons) · [Components](#components) · [Accessibility](#accessibility) ·
[Writing](#writing-for-money-screens) · [Cleanup notes](#cleanup-notes)

## Design philosophy

Alenjo is a phone app you open for a few seconds to see where your money stands. Everything
below follows from that.

1. **The numbers are the content.** Balances and amounts get the biggest type on the screen, in
   a serif (Newsreader) so they read like a printed statement. Everything around them is quiet
   Inter. Figures are always tabular so columns of amounts line up.
2. **Paper, not glass.** Warm cream backgrounds, flat surfaces, no lines between rows. No gradients,
   glows or heavy shadows. The one real shadow is under a bottom sheet, because a sheet sits on
   top of the page.
3. **Color means something.** Green is the accent (things you can tap) and means money in.
   Red is for real problems only, so money going out stays in plain text; the minus sign already
   says it. Pending is orange, not red. Category colors live only in the
   chart and its legend.
4. **Group, don't box.** Related settings and details sit together in one rounded group on a
   lighter fill, held apart by space, not lines. Small grey headings above
   a group say what it is. Nothing hides behind a collapsed header without a reason.
5. **Say it plainly.** Labels are short, everyday words ("Counts from", "Payments due"), not
   jargon or marketing. A hint under a row explains what a switch does before you flip it.
6. **Feels like iOS.** 44px minimum tap targets, safe areas respected, inputs at 16px or larger
   so the phone doesn't zoom, switches that look like the system ones, sheets that slide up.
7. **You're in control.** Edits to a transaction apply to that one transaction. Nothing is
   silently hidden. No badges, banners, promotions or upsells.

What Alenjo is not: an ad-filled budget site, a generic bank app, or a playful app with mascots
and confetti.

### Signature at a glance

- **Colors:** forest green `#2E6B4D` on warm paper `#E6E2D8`, ink text `#33312C`. At night: mint
  `#86C6A2` on espresso `#1C1B17`, cream text `#DCD6CA`.
- **Fonts:** Newsreader 500 for titles and big numbers, Inter for everything else.
- **Shape:** rounded groups (radius 16 to 20), round pills and switches, 52px rows, no card shadows.
- **No divider lines.** Rows are held together by a soft card and by space, never by a thin line
  between them.

## Color

Always use the CSS variables, never a hex value. There are three theme choices in Settings →
Appearance: **Light**, **Dark** and **Adaptive** (follows the phone, the default). A small inline
script in `index.html` sets `data-theme="light"` or `"dark"` on `<html>` before the page draws,
so there is no flash. Dark values live under `:root[data-theme="dark"]`.

### Surfaces

| Variable | Light | Dark | Used for |
|---|---|---|---|
| `--bg` | `#E6E2D8` | `#1C1B17` | Page background, header, tab bar |
| `--bg-card` | `#EEEAE1` | `#24221D` | Sign-in card, outlined pills and tiles |
| `--bg-input` | `#EEEAE1` | `#24221D` | Plain input fill outside sheets |
| `--bg-elevated` | `#DCD7CB` | `#2E2B25` | Toasts, plain tags, raised chips, active sidebar item, missing-logo circle |
| `--sheet-bg` | `#E9E5DC` | `#201E1A` | Bottom sheets and popups |
| `--group-bg` | `#F6F3EC` | `#2B2924` | Grouped lists in Settings and sheets, secondary buttons, inputs in sheets |
| `--scrim` | `rgba(28,27,25,.35)` | `rgba(0,0,0,.55)` | Behind a sheet or popup |

In both themes a group is lighter than the page, so it reads as raised without a shadow.

### Text and lines

| Variable | Light | Dark | Used for |
|---|---|---|---|
| `--text` | `#33312C` | `#DCD6CA` | Main text, amounts going out, the Home totals |
| `--text-muted` | `#67625A` | `#A0998C` | Labels, hints, dates, values on the right of a row, inactive tabs |
| `--text-dim` | `#6F6A61` | `#958E81` | Older screens; treat as muted |
| `--border` | `#D2CCBF` | `#34312A` | Outlines on small controls, the edge of the tab bar and sidebar. Never between rows |
| `--hairline` | `--text` at 10% | same | The faint edge of a card picture. Never between rows |
| `--track` | `#D6D0C4` | `#34312A` | Progress tracks, accounts with no color |
| `--switch-off` | `#8F897D` | `#7D766A` | Switch when off |

### Accent and status

| Variable | Light | Dark | Used for |
|---|---|---|---|
| `--accent` | `#2E6B4D` | `#86C6A2` | Primary buttons, links, switches on, active tab, focused input border, Reconnect |
| `--accent-hover` | `#26593F` | `#9AD2B3` | Primary button hover (laptop) |
| `--accent-subtle` | `#D5DFD2` | `#213028` | Selected pill, icon tiles, Face ID button, Edited tag |
| `--on-accent` | `#F1EEE6` | `#1C1B17` | Text on a green button |
| `--success` | `#2A6E4D` | `#86C6A2` | Money in, trend up |
| `--danger` | `#A23A26` | `#E8917E` | Errors, over budget, a bank that needs reconnecting, delete |
| `--warning` | `#7E560D` | `#E0B45E` | Heads-up states |
| `--pending` | `#BD3C00` | `#EE9A45` | Pending amounts, bank alerts that are a warning rather than an error |
| `--pending-fill` / `--on-pending` | `#D98A2B` / `#1C1B17` | same | The Pending tag: solid orange, dark text |

Tinted backgrounds are made with `color-mix()`, not new colors. A bank alert is `--danger` at 10%
over `--bg-card` with a 30% border (`--pending` for a warning); a colored tag is its color at 16%,
except Pending, which is solid.

### Chart colors (`app.js`)

- **The original palette** (`CATEGORY_COLORS`): `#4F6BD8` `#D98A2B` `#8A5CC2` `#C2524A` `#3E8CC7` `#B0679A`
  `#B8913A` `#6D6AC9` `#D46A5A` `#5E7FA3` `#7D4E8F` `#C04F86`. Bright and pastel versions were both tried
  and rejected. No browns, and no greens: green means income.
- **Each category keeps one color** in every month (`CATEGORY_COLOR`, through `categoryColor()`): Food &
  drink `#D98A2B`, Shopping `#C2524A`, Personal care `#B0679A`, Home `#B8913A`, Gifts `#4F6BD8`, and so on.
  A renamed built-in category keeps its color. One you made gets a color picked by its name, so it can
  match another category's.
- **Income sources** (`INCOME_COLORS`, also fixed by name): `var(--success)` and greens and teals.
- Chart colors are the same in light and dark mode.

### Color do and don't

- Do use `--success` only for money coming in. Don't use it for a badge or decoration.
  Category colors in the spending chart are never green.
- Do keep money going out in `--text` with a minus sign. Don't make spending red.
- Do use `--danger` for something that needs fixing. Don't use it for emphasis.
- Do add a new color as a variable in both theme blocks at the top of `style.css`. Don't write a
  hex value in a component.

## Type

Two families from Google Fonts: **Newsreader** (weights 400 and 500, optical sizes 6 to 72) for
titles, names and big amounts, and **Inter** (400 to 700) for everything else. Fallbacks:
`Georgia, serif` and `-apple-system, BlinkMacSystemFont, sans-serif`. `body` sets
`font-variant-numeric: tabular-nums`, so every figure in the app lines up.

| Role | Font | Size | Line / tracking | Where |
|---|---|---|---|---|
| Hero amount | Newsreader 500 | 41.6px (54.4px on laptop) | 1.05 / -2% | Home totals (`.hero-stat-value`) |
| Page title | Newsreader 500 | 32px | normal | `.page-title` |
| Sheet amount | Newsreader 500 | 44px | 1.1 | Top of a transaction (`.txs-amt`) |
| Sign-in title | Newsreader 500 | 30.4px | -1% | `.login-title` |
| Update title | Newsreader 500 | 28px | 1.2 | `.update-card h2` |
| Sheet title | Newsreader 500 | 26px | -1% | Popup titles |
| Name | Newsreader 500 | 20px | normal | Greeting in the header |
| Button | Inter 600 | 17px | normal | `.btn-primary` |
| Secondary button | Inter 600 | 16px | normal | `.btn-secondary-sm`, sheet Cancel |
| Input | Inter 400 | 16px minimum | normal | Anything you type in |
| Body | Inter 400 | 15px | normal | Settings and sheet rows |
| Row name | Inter 500 | 15px | normal | Transaction names |
| Amount in a list | Inter 600 | 15px | tabular | `.act-row-amt` |
| Pill | Inter 500 (600 selected) | 14px | normal | Category pills |
| Group heading | Inter 600, muted | 13px | normal | `.set-heading` above a group |
| Hint | Inter 400, muted | 13px | 1.45 | `.set-hint`, `.set-footnote` |
| Section caps | Inter 600, muted, uppercase | 12px | +5% | `.sheet-sec` inside sheets |
| Day header | Inter 600, muted | 12px | normal | `.act-day-head` |
| Meta | Inter 400, muted | 12px | normal | Dates, account names, tab labels |
| Small | Inter 400, muted | 11px | normal | Under an amount |
| Tag | Inter 600 | 11px | normal | Pending, Split, Adjusted, Edited, Moved |

### Type do and don't

- Do use Newsreader for one thing per screen: the title or the big number. Don't set body text,
  buttons or labels in it.
- Do keep amounts tabular. Don't turn tabular figures off for a "nicer" look.
- Don't go below 16px in an input (iOS zooms the page) or below 11px anywhere.
- Don't use uppercase except the small section caps in sheets.

## Spacing, radius and size

- **Spacing scale:** 4 (`--space-xxs`), 8 (`--space-xs`), 12 (`--space-sm`), 16 (`--space-md`,
  `--pad`), 24 (`--space-lg`), 32 (`--space-xl`). Page sides and row padding are 16. Gaps inside
  a row are 12; between pills 8; a group heading sits 24 above its group and 8 above the rows.
- **Radius:** 4 to 6 (tags), 8 (icon tiles), 10 (`--radius-sm`: small controls, sidebar items),
  12 (inputs, logo tiles), 14 (`--radius`: buttons, bank alerts), 16 (grouped
  lists, popups), 18 (sign-in card), 24 (top corners of a bottom sheet), fully round (pills,
  switches, avatars, logos, the Reconnect button).
- **Heights:** tap targets 44 minimum; settings rows 52; rows with an icon 54; sheet rows 48 to
  52; transaction rows 60; primary button 52; secondary button and inputs 48; category pills 38;
  Reconnect button 36.
- **Shadows:** bottom sheets `0 -8px 40px rgba(0,0,0,0.12)`; switch knob
  `0 1px 2px rgba(0,0,0,0.2)`. Nothing else casts a shadow. Selected tiles use an inset 1px
  accent ring instead.

## Layout

- **Phone first.** One column, 16px sides, content scrolls under a plain header (logo and
  greeting) and above a three-tab bar (Home, Activity, Settings). Safe areas are respected with
  `env(safe-area-inset-*)` on the header, tab bar, sheets and full-screen pages.
- **Laptop, 900px and wider:** the tab bar becomes a 220px sidebar on the left with the Alenjo
  name on top, and content is centered at up to 1080px wide with 40px sides. The hero number grows
  to 54.4px. Home puts Coming up in a second column beside the totals and accounts when a payment is due soon, Activity keeps
  its summary beside the list, and Settings stops at 720px wide. This is the only breakpoint (`max-width: 899px` is its phone side).
- **Sheets** slide up from the bottom, full width on a phone (up to 500px on wider screens),
  never taller than the screen minus the status bar, with a sticky Cancel above the home
  indicator. Popups are centered cards up to 320px; on phones some (like editing an account)
  open as a bottom sheet instead.
- **Full-screen pages** (privacy, security, update required) cover everything and slide in from
  the right or fade in.
- Hover styles are wrapped in `@media (hover: hover)` so they don't stick after a tap.
- Pressing a row inside a card dims its text and picture to 55%. It never draws a second background
  inside the card or shrinks. Settings rows reach the card's edges, so they fill evenly instead.

## Motion

Motion is short and quiet. It shows where something came from; it never decorates.

| What | Duration and curve |
|---|---|
| Color, border, background changes | 0.15 to 0.2s, ease |
| Switch knob | 0.2s |
| Tab change, screen change | 0.18s fade (`tabFadeIn`, `screenIn`) |
| New transaction rows | 0.2s fade (`txFadeIn`) |
| Scrim fade | 0.3s, `cubic-bezier(0.22, 1, 0.36, 1)` |
| Bottom sheet up | 0.5s, `cubic-bezier(0.34, 1.56, 0.64, 1)` (a small overshoot) |
| Popup in | 0.45s with the same spring, from 92% scale |
| Popup as a phone sheet, side pages | 0.28 to 0.35s, `cubic-bezier(0.22, 1, 0.36, 1)` (no overshoot) |
| Card flip | 0.17s out, 0.24s in |
| Toast | 0.15s fade, 0.4s spring up |
| Pull to refresh | Home slides back in 0.32s as soon as you let go; logo pulses, 1.1s loop, until the sync ends |
| Spinner | 0.7s linear loop |

`prefers-reduced-motion: reduce` cuts every animation and transition to almost nothing, and the
pull-to-refresh pulse becomes a gentle fade. Keep it that way: any new animation must also stop
under that setting.

## Icons

- Line icons drawn inline as SVG on a 24 by 24 grid, `fill="none"`, `stroke="currentColor"`,
  round caps and joins, so they take the color of the text around them.
- Sizes: 22 in the tab bar, 18 in rows and buttons (the most common), 16 and 14 for small
  inline marks.
- Stroke: 1.8 in the tab bar, 1.9 to 2.2 in rows. Heavier strokes (2.5) are only for tiny check marks.
- Settings links put the icon in a 30px tile, radius 8, `--accent-subtle` fill, green icon.
- No icon fonts, no emoji in the interface, no filled or two-color icon sets.
- Store and bank logos are real logos in circles (32px in lists, 44px in a transaction), on white
  so transparent logos look right. A missing logo shows the first letter on `--bg-elevated`.

## Components

Each component lists its look, its states, and the rules that keep it consistent.

### Primary button (`.btn-primary`)
- Full width, `--accent` fill, `--on-accent` text, Inter 600 17px, radius 14, 52 tall, no shadow.
- Hover: `--accent-hover`. Disabled: 30% opacity. Busy: the label says what is happening.
- Do: one per screen, for the main action. Don't: put two green buttons side by side.

### Secondary button (`.btn-secondary-sm`, `.btn-secondary-full`, sheet Cancel)
- `--group-bg` fill, `--text`, Inter 600 16px, radius 14, 48 tall, no border.
- Do: use it for Cancel and lesser actions. Don't: outline it; the old outlined look is retired.

### Text link (`.signin-link`, `.set-row-action`)
- `--accent`, Inter 500 or 600, padded to at least 40 tall to keep the tap target.
- Destructive links (Delete account) use `--danger` and stay small and centered under the content.

### Grouped list (`.set-group`, `.txs-group`, `.manage-group`)
- `--group-bg`, radius 16, no border, no shadow, `overflow: hidden`.
- No lines between rows: the row height and padding do the separating.
- A 13px muted heading (`.set-heading`) names the group; an optional 13px footnote under it explains it.
- Do: keep related settings in one group. Don't: nest a group in a group, or hide a group behind
  a collapsing header.

### Settings row (`.set-row`)
- 52 tall, 16 padding, label in Inter 15 on the left.
- Right side, one of: a switch; a muted value with a chevron (opens a picker or sheet); nothing
  (the whole row is a button).
- Action row: the label itself in `--accent` 600 ("Connect a bank").
- Pressed: background `--text` at 5%.
- A two-line row puts a 13px muted hint under the label.
- On the pages inside Settings a row starts with the 30px icon tile (`.set-nav-icon`), one plain line
  icon that says what the row is. Profile has none; accounts show their
  card art, or the bank's logo when there is none (`accountBadge`).
- A text button in a row (`.set-act`: "Turn off", "Upload") is `--accent` 600, flush right, no box.
  A small choice (`.set-pick`) is the muted value with a chevron.
- Related rows share a group, groups sit 12px apart. Longer help goes under the rows in a "Good to
  know" card (`.fee-tips`), never above them.
- Beside a bank, Manage is plain `--accent` text. Disconnect is a pill with a `--danger` border, text
  and light fill, since it's rarely what you want.
- The name on Profile saves when you leave the field. There is no Save button.

### Info pages (FAQs, Privacy, Security)
- Each opens on its own from Settings, with no switcher between them. The app restyles the stored
  page (`INFO_LOOK` in `app.js`) into the same borderless `--group-bg` cards.
- These pages can't run scripts. The app does the FAQ search itself (`watchSearch`): matches open, the rest hide.

### Settings link with icon (`.set-nav`)
- 54 tall, 30px icon tile, label, an optional muted value (`.set-nav-end`: "$2.58/mo", "Light"),
  chevron on the right. Opens a page of its own.
- Light, Dark and Adaptive sit right under the profile card, not on a page of their own. Below them
  are three groups: Money, App and About.

### Switch (`.set-switch`)
- 46 by 28, fully round. Off: `--switch-off`. On: `--accent`. White 24px knob with a small shadow,
  sliding 18px in 0.2s.
- Focus: 2px accent outline, 2px offset.
- Do: a switch takes effect at once. Don't: put a switch in a form that needs Save.

### Input (`.app-input`)
- In sheets and groups: filled, radius 12, 48 tall, no outline. Focused: 1.5px `--accent` border.
- On the sign-in card: a filled `--group-bg` box, 60 tall, with the same accent ring on focus.
- Text is 16px or more. Placeholders are muted and say what goes there ("Name"), not an example.

### Transaction row (`.act-row`)
- 60 tall. Each day's rows sit in one soft card (`.act-day-rows`: `--bg-card`, radius 20), no lines.
- Left: 38px round logo. Middle: name (15/500) over meta (12, muted:
  account, category). Right: amount (15/600, tabular) over a small line or tags.
- Amount color: out `--text` with "−", in `--success` with "+", pending `--pending`.
- Day headers (`.act-day-head`): 13px 600 muted, the day left and its total right.
- Rows can be swiped (left Ignore, right Reimbursed), and the toast that follows has Undo. A tap
  opens the transaction sheet.

### Activity summary (`.act-summary`)
- The month's total, one sentence against what came in, then one chart: spending by day, each bar
  stacked by category, with 1W, 2W and 1M under it. A tap on a bar shows that day.
- Everything is in direct proportion to dollars: twice the money is twice as tall, for each day and for
  each color in it, so the category you spent most on shows the most color. A day's biggest category is
  at the bottom. One very big day does shrink the rest; a tiny day still gets a 2px sliver, and the
  whole column is the tap target.
- The category names (`.act-leg`) are the legend and the filter: never more than two rows to a page, swipe or use the
  dots for more. No tabs and no other views.
- Search looks through every month at once, grouped by month with totals. The month, chart and
  names step aside while you search.
- Under Spent, one tappable line opens your income: "$532.83 over your income so far" and a right
  arrow. Under is `--success`, over is `--danger`; "so far" only in the current month. The right end
  of that line is one outlined pill (`.act-pill`, the same as All accounts and Add): Budgets, or the
  way back from what you opened ("All of December" with a day picked, "‹ Spending" in the income
  view). Under 390 wide "so far" is dropped so it stays on one line. The row is 36 tall in every view,
  clear of "Updated today" above.

### Account filter (All accounts)
- The rows and boxes of "How it adds up", to tap: card design or bank logo, name, bank and last digits.
  All accounts on top, then Checking, Savings, Credit cards and Other accounts (only the ones you have),
  three at a time with "1–3 of 5" by the heading. The picked one has a green name and a check. Other
  pickers stay a plain list.

### Add a transaction (`#add-tx-sheet`)
- The transaction sheet's look on one screen, because everything is filled in at once: the amount on
  top (Newsreader 500, 44px, typed in place; "−$" for money out, green "+$" for money in), Money out /
  Money in, then one group of lines: Name (typed on the line), Category, Date and Account, each opening
  its picker. Add transaction, then Cancel.
- Categories go by your own names, the ones you pick most first. It doesn't open the keyboard by itself on a phone.

### Transaction sheet (`.txs-*`)
- Three groups of lines, so everything about money sits together: **what it is** (Name and logo,
  Date, Category, Note), **the money** (Amount, Split, Breakdown), **whether it counts** (Ignore,
  Reimbursed). Money lines and switches carry a small explanation (12px). It fits one iPhone screen.
- On top, centered: the logo, the name, the amount (Newsreader 500, 44px) and one quiet line
  (Pending, "Not counted", "Your part of $60.00" or "Your bank sent $64.20", In store or Online, the
  account). "Undo all" is in the corner once something changed; Delete transaction shows under the
  groups only for ones added by hand. Close sticks to the bottom.
- Changed right on the sheet, no page: Date (the phone's own calendar; clearing it goes back to the
  day you paid), Note (typed on the line), Amount, Ignore and Reimbursed (switches, one at a time).
- Amount: tap the big number or the Amount line and type the right one, up or down. The bank's stays
  visible with "Put back". Splits, money given back and breakdowns work from the corrected amount;
  what someone gave back stays the same when it changes.
- Four pages (`#txs-page`: back arrow, title, Done), at least as tall as the list so the sheet
  doesn't jump: Name and logo, Category, Split, Breakdown.
- What you tap saves at once, and Undo shows up next to Done, so no message covers the sheet (if the
  sheet closes, it's at the top of the screen). Undo puts back only what that change touched. What you type saves when you're done with it.
- Each line changes only its own thing: changing the category of an ignored transaction leaves it
  ignored.
- Category: seven suggestions, the ones you pick yourself most first (a changed category, a breakdown
  line or a transaction you added; then your bank's most common ones to fill the list), then All categories, a box for a new one, "Break it down", and
  Edit (rename or delete a category everywhere). After a change, "What your bank sent" marks the
  original.
- Split is only your share of the whole purchase: "Your part" / "Given back to
  you", then the amount (typed in place) with a line under it ("of $60.00 · you're owed $30.00"),
  then All, Half, Third, Quarter and More (5 and up) in one row, each with its dollars. The row sets
  the number above it, whichever the switch says. "Your part" saves a split; "Given
  back to you" saves an adjusted amount. Both show Request on Venmo for the other people's money,
  with a Requested switch under it in the same card. Opening Venmo turns it on (Alenjo can't see
  whether you hit send, so you can turn it off); it shows the amount and day you asked. On a phone the
  link goes straight to the Venmo app (`venmo://`); if that doesn't open, a link to the website appears. No reminders. Money in has no
  switch. The keyboard opens only when you tap an amount, and the sheet stays where it is.
- Breakdown is only the lines: one purchase across categories ($60 at Target: $20 Home, the rest
  Food & drink). One quiet sentence on top says how the split applies. With one category, the ones you
  pick most are buttons to add; after that, "Add a category". The first line holds the rest, so it
  always adds up; the others have a category, an amount and ×. A long list scrolls in its own box.
- The two never disagree, because the split lives in one place. An even split from Split covers every
  line until you change one there. Once a line has its own ("Split 2 ways", "You count $10.00"), Split
  shows the total that's yours and "Set in Breakdown" instead of its controls. A custom split or a
  given-back amount shrinks every line by the same share, so lines have no split of their own.
- Each part counts toward its own category in the chart, budgets, the category filter and the export.
- Reimbursed is "Someone paid you back for all of it", or on money in, "This is someone paying you
  back". Transfers say they're already out of every total; purchases from before you added the account
  say why they don't count instead of showing the switches. No merchant website or map (Plaid's
  location is too often wrong).

### Tag (`.act-tag`, `.act-tag-*`)
- 11px Inter 600, about 2 by 6 padding, small radius.
- Plain tags (Moved): `--bg-elevated` with muted text. Colored tags: their color at 16% behind
  text in that color. Pending: solid `--pending-fill`. Edited: `--accent` on `--accent-subtle`. Split: blue.
  Adjusted: purple (purple because green is only for money in), only for an amount corrected by hand.
  Anything set on the Split page, including "Given back to you", says Split.

### Bank alert (`.bank-alert`)
- A row on Home when a bank needs attention: 8px dot, one sentence, and a small fully round green
  Reconnect button (36 tall). Radius 14. Error uses the `--danger` tint, warning the `--pending` tint.
- One card that stopped updating uses the warning look with a Fix button, which opens a sheet with two choices
  (`.disc-option`) and Not now. On its own card, "Synced Dec 19" turns `--pending`.

### Budgets, divvied up (`#budget-page`, `.bp-*`)
- Every budget has a muted line under its name: "Divvy it up", or the names of what's in it. It opens a page in
  the transaction sheet's look: the amount in the big serif, what's in it, "Everything else", and "+ Add another".
  Dividing is always optional.
- An item is a name, an amount, how often (Monthly, Weekly, Biweekly, X days) and a first day tapped on a
  calendar, where every repeat is tinted (`--accent` at 22%). A second tap clears the day. No day means once a
  month and not in Coming up. "Show in Coming up" is on by default.
- The item page has Cancel (saves nothing) instead of a back arrow, and under its title what's left of the budget,
  updated as you type ("$215 left of $500", or "$15 over your $500" in `--danger`): there the keyboard can't cover it.
- A month counts the real number of times ("3 × $60"). Over the budget, it says by how much and offers "Make it $225".
- "Use December's" copies the items with the amounts. Clearing a budget or removing an item offers Undo.

### Bottom sheet (`.action-sheet`)
- `--sheet-bg`, radius 24 on top, 40 by 5 grab handle, 16px sides, the sheet shadow.
- Cancel sticks to the bottom, above the home indicator. Long sheets scroll inside.
- Content inside uses grouped lists and 12px uppercase section labels.

### Popup (`.modal-card`)
- Centered, up to 320px, radius 16, springs in from 92%. On phones some popups open as a bottom
  sheet instead.

### Toast (`.toast`)
- Small pill above the tab bar on `--bg-elevated`, one short sentence, disappears on its own.
- Do: confirm a result ("Show-off mode is on") or say what failed and what to do. Don't: use a
  toast for anything the person must act on.
- With a button (`has-action`): a full-width dark bar, one sentence and Undo, up for 6 seconds. Only
  for taking back what just happened.
- As a note (`is-note`, `showNote()`): a soft card with a serif title and a few short sentences, up
  long enough to read (6 seconds or more) or until tapped. Used after pull to refresh. Friendly, and it explains what pulling does
  without telling people not to. Keep it true: Alenjo checked, never that the banks sent something new, and it
  says so when the refresh failed.

### Confirm sheet (`#confirm-sheet`, `confirmSheet()`)
- The one way to ask "are you sure?": a bottom sheet over every other popup with a serif
  question, one sentence on what happens, the action spelled out on a red button ("Remove my
  edits", "Delete category"; green for a safe one like Save), an optional second choice as red
  text ("Don't save"), and Cancel. No "tap again" buttons, centered alerts or the browser's
  `confirm()`.

### Tab bar (`.bottom-nav`)
- Three tabs: Home, Activity, Settings. 22px line icons, 12px labels, `--text-muted`, active tab
  `--accent`. `--bg` with a `--border` line on top.
- Laptop: a sidebar; the active item gets a `--bg-elevated` fill instead of the green.

### Home totals (`.hero-stats`)
- Labels in muted text over Newsreader 41.6px numbers, left aligned, no card behind them.
  The "Available" label is `--accent` green. Totals stay `--text` whether positive or
  negative; the sign carries the meaning.
- A tap on Available opens "How it adds up" (`#adds-sheet`): bank accounts, minus each card, amounts
  in serif lined up on the right, then the total in `--success`, or `--danger` below zero. The total
  has no box behind it. Each list is its own box, biggest balance first, three accounts at a time: more
  scroll inside it, stopping on whole rows, with "1–3 of 11" by the heading. The pending switch is there and in Settings. Press and hold hides amounts.

### Account card (`.acct-card`)
- Each group is a swipe row (`.card-row`) of full-width cards, one at a time, with dots under it. The
  row is as tall as the card in view, so Home stays short. No outlines, no lines. On a laptop the
  cards sit side by side in a grid.
- Top: the card design, bank card or logo on the left, name (15/500) over bank and last digits
  (13, muted), the balance (20/600) on the right over when it last synced
  ("Synced 3h ago", 12, muted; only the day once it's older than 24 hours). Cards add a 6px bar with "7% used".
  A running sign-up bonus shares that bar: the balance on top, spending toward the bonus behind it in
  a lighter green, and a tick at the target. Its text is the caption's second line, right
  under "$0.00 of $11,000": "Bonus $0 of $4,000" in green and "by Mar 17" on the right. It doesn't
  open. If the target is above the limit, it keeps its own bar.
- Then one line with a chevron that opens on the card itself (`.card-more`): the due date
  (statement, minimum, APR, last payment, or the loan's details). Investments open to their holdings.
  What you leave open stays open.
- These details are never in the account sheet. A tap anywhere else on the card opens that sheet.
- The card in the account sheet flips to its back (`.manage-cardback`): the same color, or a blur of
  your card art, with a stripe. Under it: sign-up bonus, Show on Home, Count in Available, card design.
  Switches say what's on, never what's off.
- The sign-up bonus is set on the back of the card and has its own page: what's left in the big serif,
  progress, days left, what that is a day, then the fields, saved with Done.
  Progress is purchases minus refunds and dispute credits; card payments, cash back, perks, fees and
  interest don't count (`countsTowardBonus` goes by category and the bank's wording).
- Without a card (savings, loans, investments) the sheet is just the settings. No balances here:
  they're on Home.

### Coming up (`#section-upcoming`)
- A reminder, not a list to browse: it's only on Home when a card or loan payment is due within 5 days or overdue
  (`UPCOMING_DAYS`), a bill planned in Budgets is due within 7 (`PLANNED_DAYS`), or a card's sign-up bonus ends within 14 days and isn't reached (`BONUS_DAYS`). Otherwise the whole section is gone, with no empty message.
- Card and loan payments still to pay, soonest first: the due date as a small calendar page
  (`calendarIcon`, 44px SVG: thin outline, month on an `--accent-subtle` band, day in serif), name, how
  soon and the minimum, amount right. How soon is in `--warning`,
  `--danger` within 3 days or overdue.
- A bonus sits in the same list by its end date, with what's left to spend on the right. It goes once
  the bonus is reached or the date passes.
- A payment that covers it takes it off the list; a partial one shows what's left. The rules match
  the payment reminders in `_shared/bills.js`: change both together.
- Bills planned in Budgets sit in the same list, marked "planned", with "Mark paid" under the amount (Undo in the
  toast). Tapping the name opens the item in Budgets. They're never matched to transactions, so they never say
  overdue: "Due yesterday", then gone 3 days after the date (`PLANNED_KEEP`). They keep showing in a new month
  before its budget is set up.
- The heading's right side counts the payments and adds them up: "3 payments · $1,163.34", including any behind
  "Show 2 more". Card bonuses aren't in the total ("· 1 bonus" follows it). If a lender sends no amount it says
  "at least $1,163.34".
- Three at most, then "Show 2 more".
- A tap on a card or loan glides the page to that card and swipes its row to it (`goToCard`), about a second, then a
  green outline fades. It never opens the account sheet. Reduced motion jumps instead.
- Only what the bank sends or you planned yourself. A loan with no due date isn't listed, and nothing is guessed.

### Plaid fees (`.fee-*`)
- The monthly total big and centered, then one row per bank with its logo, what it pays for and its
  cost. Under it, three tiles for how a fee adds up.

### First run (`#connect-cta`)
- A serif title, one sentence, three plain facts with icon tiles, one green button, and "Look around
  with made-up numbers", which turns on Show-off mode.

### Home chart (`.home-chart`)
- Sits right under the totals, which stay where they are. A small muted change line first
  ("▼ $126.89 past week"): dollars only, never a percent, because a percent of a balance
  below zero reads backwards.
- A stepped line of Available, one step per day. Its stroke fades from `--accent` at 30% on
  the left to `--text` at today, where a small `--text` dot sits in a soft `--accent` glow
  that breathes slowly (it holds still with reduced motion). No gridlines, no fill, no axis. The line
  stays green whether the balance went up or down: red is only for real problems.
- Drag across it and the three totals above show that day, the change line shows the date,
  and the dot follows; letting go goes back to today. Pinch to step through ranges.
- Range pills under it, spread across the width: 1W 1M 3M YTD 1Y ALL, the chosen one on
  `--bg-elevated` in `--accent`. A range longer than the transaction history draws what
  there is and says "since" the first day.
- With "after pending" on, pending transactions count, so a card payment that is still
  pending never looks like money that disappeared.

## Accessibility

Contrast ratios (WCAG) for the main pairs, worked out from the values above:

| Pair | Light | Dark |
|---|---|---|
| `--text` on `--bg` | 10.0 | 11.9 |
| `--text-muted` on `--bg` | 4.7 | 6.1 |
| `--text-muted` on `--group-bg` | 5.5 | 5.1 |
| `--text-dim` on `--bg` | 4.2 (below 4.5) | 5.3 |
| `--accent` on `--bg` | 4.9 | 8.7 |
| `--on-accent` on `--accent` (button) | 5.4 | 8.7 |
| `--success` on `--bg` | 4.7 | 8.7 |
| `--danger` on `--bg` | 5.1 | 7.2 |
| `--pending` on `--bg` | 4.3 (4.6 on cards, where it's used) | 7.7 |
| `--warning` on `--bg` | 5.0 | 8.9 |
| `--switch-off` on `--group-bg` | 3.1 | 3.2 |

Rules the app follows, and should keep following:

- Touch targets are at least 44 by 44 (rows 48 to 60, buttons 48 to 52, links padded to 40 to 44).
- Inputs are 16px or larger so iOS doesn't zoom, and fields you type in stay selectable even
  though the rest of the interface isn't.
- Focus rings use `:focus-visible` with a 2px `--accent` outline and a 2px offset.
- Reduced motion is respected everywhere (see Motion).
- Decorative SVGs carry `aria-hidden="true"`; icon-only buttons need an `aria-label`.
- Never rely on color alone: amounts carry a "+" or "−", pending rows carry a Pending tag,
  alerts carry words.

## Writing for money screens

- **Amounts:** US dollars with cents, always (`$1,234.56`), from `Intl.NumberFormat`. Signs are
  added separately: "+" for money in, a true minus "−" (not a hyphen) for money out. With Hide
  amounts on, every amount shows `****`.
- **Show what the bank sends.** Balances appear exactly as Plaid reports them; the app doesn't
  round or adjust them.
- **Short labels in sentence case:** "Payments due", "Counts from", "Show-off mode". No Title
  Case, no exclamation marks, no emoji.
- **Say what happens, then the choice.** Hints explain the effect in one plain sentence before the
  person decides. A choice that isn't recommended says why ("Not recommended: this changes months
  you've already budgeted.").
- **Errors say what failed and what to do:** "Couldn't save that. Try again." Not an error code,
  and not just "Delete failed".
- **Empty states say what's missing and how to fix it,** with the button to fix it right there.
- **Talk to one person** ("your accounts"), in the present tense. No "Oops", no "Awesome", no
  selling, no upgrade prompts.

## Cleanup notes

Found while writing this and still open. (Already fixed: `--pending` declared twice, the unused
`ACCOUNT_COLORS`, the `#ef4444` fallback, and early rules that a later rule fully overrode.)

- `--bg-input` is identical to `--bg-card`.
- `--text-dim` and `--text-muted` are almost the same grey, and `--text-dim` fails contrast on
  `--bg` in light mode (4.2). Replacing it with `--text-muted` would fix both.
- `--sheet-bg`, `--group-bg`, `--hairline` and `--pending` are declared halfway down the file
  instead of with the other theme variables at the top.
- About 180 font sizes are written as literal rem values; the `--text-*` sizes are used about
  55 times. `--text-hero` (36px) is not the hero size actually used (41.6px).
- Radii 4, 6, 8, 9, 12, 16, 18, 19, 20, 22 and 24 are written out by hand; only 10 and 14 have
  variables. The `--space-*` variables are defined but not used anywhere.
- Hard-coded colors: Split tag blue (`#5B7FD6` / `#8EA8EA`), Adjusted tag purple (`#A07FE0`, no
  dark version), white text on delete buttons and the switch knob.
- In dark mode `--accent` and `--success` are the same color, so "tap this" and "money in" look
  identical. In light mode they differ by a hair.
- Icon stroke widths drift (1.8, 1.9, 2, 2.2, 2.5) for icons of the same size.
- Error toasts are worded several ways ("Delete failed", "Could not save order", "Couldn't save
  that. Try again.").
