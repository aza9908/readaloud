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
  library is the gold primary; then «или»; Sign in with Apple (black on day, white on night, logo + «Войти через Apple»,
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

### Shelf head (coordinator review after PR 1) — PR 2
- Four rows of chips (talk, Занятия/Награды, languages, categories) before any book on a phone. → Bookser's 68 px slot
  (the existing component) beside the title with his line as a one-line caption and a round talk button; one row
  with a compact three-part language control (Рус · Қаз · Eng, full names as labels) and one «Занятия» pill whose
  sheet now also holds «Награды»; then the one scrolling category row. The first cover starts at 42 % of a 390×844
  screen (was 50 %+); the guard checks ≤ 45 %.
- The «fits your age» tag was classic teal on the night look. → Campfire green.
- Grid rows: «Читать / Продолжить» at the card's foot when a title wraps (cards and covers themselves unchanged).

### Heroes, progress — PR 1 (shared bar) / PR 2
- Bottom tab bar and classic header. → Campfire bar (PR 1).
- «Редкий» in violet `#6D4AFF` (inline colour). → Campfire rarity colours (PR 1).
- Classic mascot + bubble header → a title row with its lead line (PR 2).
- Filter chips wrapping to two rows («Для мальчиков» alone), brown active chip. → One scrolling row of pills, gold active (PR 2).

### Entry «Кто сейчас входит?»
- «Кто сейчас входит?» 8 px from the first card, 48 px from the title. Kept: it is the owner's prototype (12-entry.png) as drawn.

### Profiles — PR 2
- The mascot disc overlapped the sticky bar at 1440 and 820. → 16 px more room under the bar.
- Orange flame arrow on the reader card next to the gold system. → Campfire gold.
- Open: «Выйти» in the bar is a 36 px link beside 48 px round buttons.

### Home (fire) — PR 2
- Tablet held sideways (1180×820) and the day look's framed scene: Bookser sat half off the left edge (the clip was
  cut equally on both sides). → The clip anchors further left (`--vpx`), the tap target follows;
  `shyrakLayout.browser.mjs` now runs 1180×820 and fails when the mascot leaves the scene.
- «ЦЕЛЬ ДНЯ» / «0 / 10 МИН» broke over two lines on a tablet. → No wrap, smaller value text there.
- Open: in portrait «Задание» and the mic hint sit on different baselines.

### Reader — PR 2 (layout only; the reading engine is not touched)
- Portrait 390: the green guide pill floated over the third line of the text (translucent pill, dock gradient
  transparent at the top). → Opaque pill, the dock is solid 16 px below its top edge.
- 360×740: the next-page arrow lay under the HUD's round buttons (`layoutChecks covered`, also on the base build).
  → Both page arrows at the picture's bottom centre in portrait.
- 667×375: the first text line ran into the «Ещё»/mic row (also on the base build). → Lower dock, less top padding.
- Open: «Ещё», the mic and «Задание» stand on three slightly different bottom lines; the «Ещё» menu mixes tile styles.

### Listen / read alone — PR 2
- Text card has a flat dark rectangle with no padding against the scene; «Назад / 1 из 6 / Дальше» buttons have
  different styles than the Market.

### Parent code, parent area — PR 1 (tokens) / PR 2
- Night purple everywhere (sheet, keypad, lock icon, dashboard cards, segmented tabs). PR 1 moved the tokens to the
  campfire; PR 2 recolours the parent code's violet lock. Open: Tailwind `brand-*` violet still appears in parts of
  the parent dashboard (report hero gradient, some icons).

### Book covers (owner, 2026-12-17) — #128
- PR 1 had made the shelf a compact grid with cropped 4:3 covers and refitted the Market's tale covers. The owner wants
  the old covers: shelf cards, covers, carousel/grid and the Market's tale cards are back exactly as before.

### Not reproduced in the local fixtures
- Paywall/subscription (iOS only), offline, 404 (the router redirects every unknown path to /profiles), camera capture.

## Automated guard

`node test/designQa.browser.mjs` (after the local-data build) runs `test/designChecks.mjs` on the sign-in step, the
shelf, home and the three Market tabs at 320×568, 390×844, 844×390, 820×1180 and 1440×900, RU/KK/EN × night/day.
It fails on buttons in one row with different tops or heights (±1 px), stacked full-width buttons with different left
edges or widths, the primary action off the first screen, purple/teal on a campfire child screen, sideways scroll or
cut labels. While this pass was built it caught the Market × offset on every size and the shelf buttons of unequal width.

## HUD precision (owner, 2026-12-18: «всё съехало», «не видно монет сколько», «знаки закрывают текст сказки»)

- **Level badge.** The star, the rank ribbon and the XP plate were three loose images (the star's cut still held a
  piece of the ribbon, the plate and the rank's flame), so their edges met with a seam and a hard cut. Now one
  ornament in one coordinate system (1 unit = 1 px of the owner's screenshot 06, `--u` in `art.css`):
  `level-emblem` (star + XP hex, the «1» replaced by a surface fitted to the disc; the right spike, hidden in the
  screenshot by the ribbon and the flame, mirrored from the left one), `ribbon-mid/-end` and `plate-start/-mid/-end`
  re-cut by `scripts/shyrak-media/hudbadge.py`. The ribbon and the plate start under the star/hex and stretch for
  long ranks and 4-digit XP; the badge texts have a thin dark ring, the level number too.
- **Coins.** `coincut.py` re-cut the medallion without the printed «0»; the count is live on its own dark plate,
  cream text in both looks, `coinShort` (12,4K / 124K / 1,2M, full value in the label). The HUD's left part takes
  the room left by the coin and «Маркет» and wraps its stats under the badge rather than run under them.
- **Coins for a read page.** The campfire reader had no `[data-coin-target]`, so the existing flight and burst had
  nowhere to fly and were never drawn. The medallion is the target now; in portrait, when the HUD has scrolled away,
  a pinned copy in the corner takes the coins. The count waits for them, counts up with a bounce and «+N»; reduced
  motion: only «+N». View only, the award path is unchanged (`test/coinFlight.browser.mjs`).
- **Reader text.** The landscape column now starts 12 px under the lowest HUD part above it and ends 12 px above the
  dock's real top (measured in `ReaderLayout`), so no line passes under a control even while it scrolls; the
  picture's fade is solid where the column starts (it was 80–100 %: the first letters stood on the picture);
  `revealWord` scrolls the column itself to keep the current word in view. The light current word is darker
  (#a33d07, 5.5:1). Phones on their side drop the caption's title line and the «tap a word» tip.
- **«Читаю сам» / «Слушаю Bookser».** `pages.css`'s `.child-shell` rule outranked `mode.css` and took the padding:
  the text lay across the picture. Now the reader's contract: picture left with the same fade, title, text and page
  controls in the column on the solid colour (portrait: title, picture, text, a solid controls bar), the text
  scrolling inside, «Назад / счётчик / Дальше» on one grid, arrows only on narrow screens.
- **The owner's 1116 px screenshot** (`bug-reader-blurry-picture.png`): the text column starts at 765 px there,
  which is 52vw of a ~1470 px window: a crop of a wider window, not an overflow at 1116 px. At 1116×805 and
  1470×801 every line ends inside the column (`hudPrecision` checks 1116×805).
- **Guard:** `test/hudChecks.mjs` + `test/hudPrecision.browser.mjs` (CI job `hud-precision`): badge pieces at their
  designed offsets (±1 px), HUD texts whole, HUD inside the screen without overlaps, reading text never under a
  control at the top and at the end of its scroll, two lines of it on the first screen, and contrast ≥ 4.5:1 of
  HUD labels and the text against the pixels under them (outlined text against its ring), in RU/KK/EN × night/day
  from 320×568 to 1440×900, plus «Читаю сам» / «Слушаю Bookser». Evidence: `screens/hud-precision/`.

## Overlap sweep (PR 2, 2026-12-18)

- **Read words in the night reader.** A brown box stood behind every read word. It was not the campfire style:
  `scripts/shyrak-warm-remap.mjs` split selectors at every comma, so `:not(.word-current, .word-error, …)` became
  a list of complex selectors and its `.dark` copy of the classic reader's filled marks outranked `theme.css`
  (cream text, no fill). The generator now uses postcss's top-level split, `warm-remap.css` is regenerated, and
  the campfire rules are lifted over the remap. Read words are cream, words ahead grey, the current word orange.
- **Level badge:** the rank text starts 8 units past the star's right spike (the 🔥 touched its tip).
- **Home at 320 px:** the mic's hint wraps under the mic instead of running into «Задание».
- **Guard:** `test/screenSweep.browser.mjs` (CI step in `hud-precision`) walks home, talk, quest, the three Market
  tabs, shelf, heroes, progress, the reader and its «Ещё», «Читаю сам» to Shyraq's questions and the warm-up, in
  RU/KK/EN × night/day at 320×568 … 1440×900. `coveredText` (test/hudChecks.mjs) fails on any text with another
  element drawn over it (sampled with `elementsFromPoint`) or cut by the screen edge; text in a clipping or
  sideways-scrolling box counts only where it is shown, and a bottom bar the page can still scroll out of is
  allowed. Plus `designChecks` rows/columns/cut labels.
