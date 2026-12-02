# UI notes: Middle-earth Explorer

Pass of 21 November 2026. It applies the High and Medium items of the UI audit (commit b99a538) and connects the app to the shared library (`/shared-ui/`).
Edit `source/template.html` (CSS and markup), `source/app.js`, and `source/chat.js`, then rebuild `index.html` with `source/build.py`. Never edit `index.html` by hand.

## Accepted exception: text colors stay below 4.5:1

By the owner's decision, no text color and no text opacity changed in this pass. The parchment look stays. These pairs stay below the 4.5:1 rule on purpose.
Ratios are from the audit, measured on flat paper `#e6dabb` (the real panels carry a noise texture, so values are approximate).

| Text | Color | Ratio | Where |
|---|---|---|---|
| Muted brown | `#7a6a50` | 3.77 | `.groups summary em`, `.links .onsheet` |
| Lighter brown | `#8a7a5e` | 3.01 | `.msg .meta`, compass needle |
| Paper on gold | `#e6dabb` on `#a07c34` | 2.78 | `.series .tag`, `.part.beyond>.tag`, Series tag in the menu and About |
| Gold on results fill | `#a07c34` on `#fbf3d8` | 3.48 | `#results .ty-lore` |
| Realm region labels | `#6a5740` at opacity .7 | about 2.83 | `.lbl.realm.region` |
| Realm labels | `#55412a` at opacity .7 | about 3.49 | `.lbl.realm` (passes 3:1 only for the 20 px size) |

Text sizes did change (see below). Control edges and the focus ring are not text and do meet 3:1.

## What this pass changed

- Fix 1, journey bar: the bar no longer sits at a fixed center with a 420 px minimum. From 1180 px up it fills the free map area between the panel and the card (max 620 px). Between 901 and 1179 px (desktop, iPad landscape) it docks in the card column under the card, and the card gets shorter while a journey runs (`--jbh` from a ResizeObserver). On a landscape phone the round buttons move to the right side while a journey runs.
- Fix 2, sizes: every text size below 12 px is now 12 px. Control borders (`.chip`, `#lands button`, `#journeys button`, sheet handle) use `--edge` (4.23:1).
- Fix 3, focus: one two-tone ring (cream inside, red outside) on every `:focus-visible`. The canvas is no tab stop (it has `role="img"` and a label). Closed drawer, card, journey bar, and chat use `visibility:hidden`, so Tab cannot reach them. Links made from `<a data-go>` without `href` now get `tabindex="0"` and Enter or Space.
- Fix 4, reduced motion: CSS durations are 0 (tokens plus a global override). Camera fly-to and tilt jump, damping is off, and the map offset does not ease. The setting is read again when it changes.
- Fix 5, Escape: closes about, chat, phone menu, journey or card, search results, one per press. Dialogs have `role="dialog"` and a name, focus moves in on open and returns on close. Background controls are `inert` behind a modal layer.
- Fix 6, touch targets: 44 px on the phone layout and on any coarse pointer (`body.coarse`). Stage markers and the sheet handle have a 44 px hit area around a smaller visual.
- Fix 8, first-visit hint: sits beside the round buttons, closes on the first canvas press or after 6 s.
- Fix 9, state: `?land=`, `?card=`, `?layers=` are written with `history.replaceState`. `?q=` and `?phone=` still work. The last camera is saved in `me-explorer.view` and restored with no animation when the address has no card.
- Fix 10, ARIA: `aria-pressed` on sheet and journey buttons, `aria-expanded` on the menu button, a live region for search count and journey stage, a combobox and listbox for search, labels on the search field, chat field, and canvas.
- Fix 11, loader: a `<progress>` bar driven by real boot stages (art decode, image decode, terrain, labels, panel).
- Fix 12, pinch: card, menu scroll area, chat log, and About dialog allow the browser text zoom. The map canvas keeps its own pinch. The Safari gesture block applies only to the canvas.
- Service worker: cache name `lotr-explorer-v2`, old caches deleted on activate, page request revalidates with the server (`cache: no-cache`), shared files cached at run time.
- `dvh`: every `vh` fallback has a `dvh` line after it.
- Shared library: `/shared-ui/tokens.css` and `/shared-ui/shell.js` load before the app. `SharedUI.init`, `resume.set` (land change, card open), and the hub link in the menu. Without the files the app still runs; every token has a literal fallback.

## What remains

- Skipped by decision: zoom and rotate buttons (audit item 7).
- Low items not done: 13 (type scale and `!important`), 15 (placeholder cut at 288 px, empty wood on phone first screen, iPad portrait layout), 17 (a Places list in the menu), and the rest of 16 (stale-while-revalidate for the 24 MB page, service worker on `localhost`, a MediaQueryList `change` listener).
- Inline text links in prose (About, API key note) stay under 44 px high, as the rule allows for inline links.
- Stage markers on a dense journey can sit closer than 44 px, so their hit areas overlap there. The stage list in the card and the previous and next buttons are the alternative.
- Not testable here (from the audit): real iPhone Safari (safe-area insets, Home Screen mode, `gesturestart`, text pinch, keyboard), real network load time of the 24 MB file, VoiceOver and TalkBack, exact contrast of text over the parchment texture and the 3D map, real two-finger gestures, tap targets of every map label, offline use of the installed app.

## Pass of 2 December 2026: new modes and layers

This pass added five modules and closed three Low items of the list above. Each module is its own file and gets one context object (`MOD` in `app.js`). A module never reaches into `app.js`.

- **Hooks.** `hooks = { land, clear, frame, draw, card, escape, key }` in `app.js`. A module adds a function to a list. `land` runs after a sheet change, `clear` before the old sheet goes, `frame` each animation frame (return `true` to ask for a redraw), `draw` after the labels, `card` when a card renders, `escape` and `key` for the keyboard.
- **Bar modes.** The journey bar (`#jbar`) now has one child for each mode, marked `data-m` (`journey`, `tl`, `tour`). `openMode`, `closeMode`, `suspendMode`, and `resumeMode` show one of them at a time. Fix 1 (bar position) and `--jbh` apply to every mode. On an upright phone the bar hides while a card is open and comes back when the card closes.
- **Dialogs.** `MOD.dialog(name, element, focus)` gives a module dialog the same focus, `inert`, and Escape layers as About (fix 5). The family trees use it.
- **Timeline** (`timeline.js`): slider with `aria-valuetext` (the date), live region for the day and its events, keys as in the About text, `?tl=<day>` in the address. With reduced motion the day changes in steps and the camera does not follow.
- **Read-along** (`tour.js`): numbered stop markers reuse the stage marker style and its 44 px hit area. The last stop is saved in `me-explorer.tour`.
- **Family trees** (`trees.js`): drag, wheel, and pinch inside the dialog only; every box with a card is a button with a name; `?tree=<id>` in the address.
- **3D landmarks** (`models.js`) and **atmosphere** (`fx.js`): each has a checkbox in Layers. The choice is saved (`me-explorer.models`, `me-explorer.fx`); `?models=0` and `?fx=0` turn them off for one visit. The models and the effects use unlit materials, as the rest of the map does. With reduced motion the effects are a still picture. A phone gets fewer smoke puffs, no cloud shadows, and at most 15 frames each second for the effects.
- **Low item 13, type scale: done.** Ten size tokens in `:root` (`--fs-xs` 12 px to `--fs-icon` 32 px) replace the 155 literal font sizes. The 12 px floor of fix 2 is now the smallest token.
- **Low item 15: done.** The search field shows the short word "Search" below 380 px. The first view of an upright phone or tablet is closer, so the map fills the screen and the wood shows less. An upright tablet (700 to 899 px wide) gets a card and a mode bar of at most 680 px in the middle of the screen, and a menu 380 px wide, not the full width of the phone layout.
- **Low item 17: done.** The menu has **All places of this sheet**: every place by kind, main places first. The list fills when it opens for the first time on a sheet.
- **Card footer.** A card that passed the fact check of December 2026 shows one line with its reference pages (`.checked`).

### Code review of the new modes (2 December 2026)

A second model reviewed the five modules and confirmed 12 defects by test. All 12 are corrected:

- The read-along cannot leave an open bar when the reader closes it during a sheet change. The timeline does not open on a wrong sheet.
- A card that opens stops a playing timeline on every device, so the map stays at the place of the card. On an upright phone the timeline also stops below the card sheet.
- Space presses the focused control. A modal dialog takes all keys: the journey, the timeline, and the read-along below it get none.
- The layers of the modes (`#stages`, `#tl-layer`, `#tour-layer`) are inert below a modal dialog.
- The address follows the state: `tl=<day>` and `tree=<id>` exist only while the timeline or a tree is open, and `fx=0` and `models=0` leave the address when the reader uses the switch. A start with `?tl=` and `?card=` keeps the card.
- The list of companies below the day slider is built one time (focus stays on the button), and each button sits in a list item, so a screen reader announces a toggle button.
- The atmosphere and the timeline ask for no frames while a modal dialog hides the map.
- The day slider is 44 px high on touch screens. The Speed button announces its value. A film scene with no time of its own also shows its span on the second disc.

For module authors: `MOD.covered` is true while a modal dialog hides the map; `MOD.urlState` takes a function that writes or removes the parameter of a module; `MOD.syncUrl()` rewrites the address; a mode object can have `onCard()`.

Still open after this pass: the `!important` cleanup of item 13 (10 remain), the rest of item 16, and the tests on real devices that the list above names. The new modes were tested in simulated browsers only.
