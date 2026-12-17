# Design QA — campfire shell (2026-12-17)

Owner review before the App Store release: «кнопки криво стоят», «ту кнопку сложно найти», «по дизайну не готово».
Every child and parent screen was captured at 390×844, 844×390, 820×1180 and 1440×900, night and day, RU (KK and EN on
screens with long labels): `scripts/design-qa-screens.mjs before|after screens/design-qa`. Each capture is also measured
by `test/designChecks.mjs` (report.json beside the screenshots). Boards: `screens/design-qa/boards/`.

## System decisions

- **Spacing: a 4-px base, 8-pt rhythm.** Allowed steps 4 · 8 · 12 · 16 · 24 · 32 (2 px only for hairlines). The 12 px
  of `src/rhythm.css` is a step of this scale, so it stays; new campfire rules (`src/shyrak/pages.css`, the sign-in
  stack in `reading-guide.css`) use only these values. `designChecks.spacing` lists values off the scale for review.
- **Controls:** 48 px pills (`.sh-pill` family) for choices and filters, 44–48 px round buttons in bars, 56 px for the
  buttons of a sign-in stack. One radius per family: pills 999 px, stack buttons 16 px, cards 20 px, covers 14 px.
- **Hierarchy:** one gold primary per screen (`data-primary` marks it for the checks), equal-width secondary buttons,
  tertiary actions as quiet links in one centred row.
- **Active state:** gold gradient (`--sh-gold-1 → --sh-gold-2`) with gold-ink text, as the Market's tabs. No teal, no
  purple, no colour per topic.
- **One navigation model.** Home (the fire with its HUD) is the hub of a child's session. Every other child page
  (shelf, heroes, progress) has the same campfire bar: wooden back button to the fire, the reader, coins, settings.
  The bottom tab bar (Дом / Книги / Герои / Успехи) and the shelf's «К полке» tab are gone in the campfire shell
  (`ChildTabBar` renders nothing, `ChildBar` renders `CampfireBar`); the classic shell (`VITE_SHELL=classic`) keeps them.
  «Занятия» and «Награды» stay on the shelf as pills (they open the existing sheets).
- **Outside the child screens** (welcome, parent code, parent area) the campfire tokens now apply too
  (`src/shyrak/theme.css`): the night purple and the purple ink are gone there as well.

## Findings (before) → status

### Welcome / sign-in (owner's screenshot 1) — fixed in PR 1
- No clear first action: Google gold, Telegram and «Попробовать без входа» identical outlined boxes, then two loose
  links; the guest path for a child looked like one more sign-in option. → Three tiers: gold primary, «или» divider,
  equal 56 px provider/guest buttons, links in one row.
- «Познакомьтесь с Bookser» floated ~150 px under the mascot (an unplaced grid item in the wide layout). → A
  `figcaption` hanging on the lower edge of the mascot's disc.
- Arrow icon in a circle inside the Google button pushed the label off centre. → Label centred, no icon.
- Night look still classic purple (bar buttons, bubble, disc). → Campfire tokens for all non-child pages.
- Sticky bar covered the top of the section after «Попробовать бесплатно» (no scroll margin). → `#start` scroll margin.
- Phone on its side (844×390): the primary button was below the fold. → Two-column layout from 40 rem landscape, compact
  bubble under 30 rem height.
- iOS build: Apple first and «primary», Google secondary, the library (the real main path in the app) last. → The
  library is the gold primary; then «или»; Sign in with Apple (black on day, white on night, logo + «Вход с Apple»,
  Apple HIG) and Google with its G mark, both the same 56 px size (App Store 4.8).
- The mascot slot keeps `--shyraq` sizing; the component itself is untouched (owned by the mascot work).

### Child shelf «Что будем читать?» (owner's screenshot 2) — fixed in PR 1
- Classic layout inside the campfire shell: tab bar «К полке / Занятия / Награды», segmented language control, teal
  «Наука» and purple-tinted topic chips (day look), green age tags, orange flame «Читать», a bottom tab bar.
  → Market system: campfire bar, one title with the talk pill, pills with gold active state. The book cards and their
  covers stay exactly as they were (owner, 2026-12-17: «обложки книг старые оставь»).
- The old drawn mascot + speech bubble block pushed the shelf down. → Removed in the campfire shell (Bookser lives on
  the fire screen; the talk pill opens the same chat).
- Tablet (820): a one-card carousel 1000 px tall with a peek of the next card. → Kept (owner keeps the old cards).
- «Приключени-я» broke inside the chip at 820. → Chips never wrap; the row scrolls on phones, wraps on desktop.
- The shelf column was 425 px wide on a 390 px phone (a long title set the grid's min-content). → `minmax(0, 1fr)`.
- The header's mascot circle overlapped the sticky bar at 820/1440. → No mascot block in the campfire shelf.
- «Мои книги» empty row (text + add panel) stood above all books. → Without own books it moves under the library.
- «Подобрать книгу» / «Свои книги» stacked with different widths. → Equal-width pills.

### Market — fixed in PR 1 (the guard found it)
- × sat 4–6 px above «Родителям» on every size (absolutely positioned with its own top). → In the head's row.
- «Читать» buttons at different heights in one row (one- vs two-line titles). → Button at the card's foot.
- Tale covers are narrow (jacket keeps its 5:6 box inside a 3:4 frame). → Kept as they are (owner: old covers stay).
- Theme switch in the head was a grey classic circle. → Campfire round control.

### Heroes, progress — PR 1 (shared bar) / PR 2
- Bottom tab bar and classic header. → Campfire bar (PR 1).
- «Редкий» in violet `#6D4AFF` (inline colour). → Campfire rarity colours (PR 1).
- Classic mascot + bubble header, flame-orange buttons, filter chips wrapping to two rows («Для мальчиков» alone). → PR 2.

### Entry «Кто сейчас входит?» — PR 2
- «Кто сейчас входит?» 8 px from the first card, 48 px from the title: unbalanced rhythm.

### Profiles — PR 2
- The mascot disc overlapped the sticky bar at 1440 and 820. Orange flame arrow on the reader card next to the gold
  system. «Выйти» link sits in the bar between logo and round buttons with a different height (36 vs 48).

### Home (fire) — PR 2
- Portrait: the green «Продолжим…» pill overlaps the bottom of the scene; «Задание» and the mic hint sit on different
  baselines.

### Reader — PR 2 (layout only; the reading engine is not touched)
- Portrait 390: the green guide pill floats over the third line of the text (the dock's gradient starts transparent).
- «Ещё», the mic and «Задание» stand on three different bottom lines.
- «Ещё» menu: a lone «Ещё» tile and a lone theme circle; page arrows and the type size in two different styles.
- 360×740: the next-page edge button lies under the page picture (`layoutChecks covered`).

### Listen / read alone — PR 2
- Text card has a flat dark rectangle with no padding against the scene; «Назад / 1 из 6 / Дальше» buttons have
  different styles than the Market.

### Parent code, parent area — partly PR 1 (tokens)
- Night purple everywhere (sheet, keypad, lock icon, dashboard cards, segmented tabs). PR 1 moves the tokens to the
  campfire; hard-coded purple (lock icon tint, report hero gradient) remains → PR 2.

### Not reproduced in the local fixtures
- Paywall/subscription (iOS only), offline, 404 (the router redirects every unknown path to /profiles), camera capture.

## Automated guard

`node test/designQa.browser.mjs` (after the local-data build) runs `test/designChecks.mjs` on the sign-in step, the
shelf, home and the three Market tabs at 320×568, 390×844, 844×390, 820×1180 and 1440×900, RU/KK/EN × night/day.
It fails on buttons in one row with different tops or heights (±1 px), stacked full-width buttons with different left
edges or widths, the primary action off the first screen, purple/teal on a campfire child screen, sideways scroll or
cut labels. While this pass was built it caught the Market × offset on every size and the shelf buttons of unequal width.
