# Store listing kit: Usage Gauge for Claude

Everything to paste into the Chrome Web Store and Firefox Add-ons (AMO) forms.

## Upload checklist

Everything is ready to upload as is: the packages are built from the current code, and the images have no
transparency (Chrome rejects images with an alpha channel; Firefox accepts either).

**Before either store**
- [ ] Replace `SUPPORT_EMAIL` below with a dedicated support address (not your personal email), or use only the
  GitHub issues link.

**Chrome Web Store** (developer dashboard; one-time US$5 registration)
- [ ] Package: `dist/usage-gauge-chrome.zip`
- [ ] Store icon: `icons/icon128.png`
- [ ] Screenshots, in this order: `store/screenshot-1-gauge.png`, `store/screenshot-2-details.png`,
  `store/screenshot-3-popup-settings.png`, `store/screenshot-4-drag-to-dock.png`,
  `store/screenshot-5-positions-overview.png`
- [ ] Small promo tile: `store/promo-440x280.png`
- [ ] Description, category and the Privacy practices answers: the sections below

**Firefox Add-ons** (addons.mozilla.org; free)
- [ ] Package: `dist/usage-gauge-firefox.zip`
- [ ] The same five screenshots
- [ ] Description, notes to the reviewer and data collection: the sections below

Only the five screenshots above and the promo tile are store images; anything else on disk in `store/` is not
for the stores.

To redo an image after a change: `.\store\render-assets.ps1 -Only drag` (any part of its name; omit `-Only` for all).
To rebuild the packages: `.\build.ps1`.

---

## Shared details

| Field | Value |
|---|---|
| Name | Usage Gauge for Claude |
| Version | 1.4.0 |
| Category | Chrome: **Productivity** (sub-category: Tools). Firefox (it has no Productivity category): **Alerts & Updates**, plus **Other** if it allows a second |
| Language | English |
| Homepage | https://github.com/ericneal-code/usage-gauge-for-claude |
| Support | https://github.com/ericneal-code/usage-gauge-for-claude/issues, and `SUPPORT_EMAIL` |
| Privacy policy URL | https://ericneal-code.github.io/usage-gauge-for-claude/PRIVACY.html (GitHub Pages; the github.com link to PRIVACY.md fails store checks) |
| License (Firefox) | MIT |

### Short description (Chrome summary: 132 characters max; Firefox summary: 250 max)

> A sleek, customizable gauge for your claude.ai usage limits. Drag it anywhere, pick your colors, and see when each limit resets.

(128 characters.)

The manifests carry a shorter version with the disclaimer, which Chrome may show as the summary (118 characters):

> A sleek, customizable gauge for your claude.ai usage limits that you can drag anywhere. Not affiliated with Anthropic.

### Full description

For Chrome (plain text only), paste `store/description-plain.txt` instead: the same text without the `>` and `**` marks.

> **Your Claude limits, beautifully at a glance.**
>
> Usage Gauge adds a slim, polished gauge to claude.ai that looks like it was always part of the page. It shows your **5-hour limit**, your **weekly limit**, when each resets, and how full the current chat is, so you never hit a limit by surprise.
>
> **Designed to belong**
> • Built to match claude.ai: the same type, spacing and colors, in light and dark mode
> • Shrinks to a thin bar, or all the way down to a tiny ring by the model picker that opens a usage card on hover. Expands to full details when you want more
> • Smooth, understated motion that respects your system's reduced-motion setting
>
> **Put it exactly where you want it**
> • Just drag it: pick up the gauge from anywhere and every spot it can dock to lights up as you get close. Let go to snap it into place
> • Above or below the message box, pinned to the top of the chat, as a full-height bar on the left or right, or as a floating window anywhere on the page
> • Hold Alt to drop it as a floating window anywhere, even over a dock spot
> • A quick guide the first time shows every spot it can go
> • It remembers where you put it
>
> **Make it yours**
> • Choose what the bar tracks: the 5-hour limit, the weekly limit or chat capacity
> • Thin, medium or thick bar
> • Four palettes (Traffic light, Claude, Color-blind safe, Monochrome) or your own three colors, and choose where the color starts to shift
> • Show what's used, or what's left: a fuel-gauge bar that starts full and drains
> • Reorder or hide any tile
> • Check every 1 to 15 minutes
>
> **More at a glance**
> • Your current percentage on the toolbar icon
> • A pop-up with both limits, reset times and this week's usage by area (Chats, Claude Code and so on)
> • Optional alerts when a limit passes a level you choose (off until you turn them on)
> • Session, Speed and Cost estimates for the open chat (on by default; turn them off in settings). These are estimates from the conversation's text: claude.ai doesn't publish token counts, and your plan isn't billed per token
>
> **Private by design.** Usage Gauge talks only to claude.ai, with your existing sign-in. It has no server, no analytics and no tracking, and it sends your data nowhere. Settings stay in your browser.
>
> Keyboard and screen-reader friendly. Free and open source (MIT).
>
> Usage Gauge is an independent project. It is not made by, endorsed by or affiliated with Anthropic. "Claude" is a trademark of Anthropic.

---

## Chrome Web Store: Privacy practices tab

### Single purpose

> Shows the signed-in user's claude.ai usage limits and current chat capacity in a gauge on claude.ai and on the toolbar.

### Permission justifications

| Permission | Justification |
|---|---|
| `storage` | Saves the user's display settings (bar, colors, tile order, check rate) and the most recent usage reading for the toolbar badge, on the user's device. |
| `alarms` | Refreshes the toolbar badge at the user's chosen check rate (at most every 5 minutes) while no claude.ai tab is open. |
| `notifications` | Shows an optional alert when a usage limit passes the level the user set. Alerts are off by default; the user turns them on in settings. |
| Host permission `https://claude.ai/*` | Draws the gauge on claude.ai and reads the user's own usage figures and the open chat's length from claude.ai, using the user's existing sign-in. No other site is accessed. |
| Remote code | **No.** All code is included in the package; nothing is downloaded or evaluated at runtime. |

### Data usage (tick boxes)

Tick **Website content**. It reads usage figures and the open chat's text length on claude.ai to display them. Leave every other category unticked: personally identifiable information, health, financial, authentication, personal communications, location, web history, user activity.

Then certify all three statements:
- I do not sell or transfer user data to third parties, outside of the approved use cases.
- I do not use or transfer user data for purposes that are unrelated to my item's single purpose.
- I do not use or transfer user data to determine creditworthiness or for lending purposes.

> Note: the gauge processes the chat's text only to count its length on the user's device; nothing is stored or sent. If a reviewer asks, that's the explanation, and PRIVACY.md says the same.

### Assets

| Asset | File |
|---|---|
| Store icon 128×128 | `../icons/icon128.png` |
| Screenshots 1280×800 (1–5) | `screenshot-1-gauge.png`, `screenshot-2-details.png`, `screenshot-3-popup-settings.png`, `screenshot-4-drag-to-dock.png`, `screenshot-5-positions-overview.png` |
| Small promo tile 440×280 | `promo-440x280.png` |

Fee: a one-time US$5 developer registration, paid on the developer dashboard.

---

## Firefox Add-ons (AMO)

- **Upload:** `dist/usage-gauge-firefox.zip`.
- **Source code:** answer **No**. The code isn't minified, bundled or generated; the zip is the source.
- **Distribution:** "On this site" for a public listing (or "On your own" for signed, unlisted copies).
- **Notes to reviewer** (paste):

> The add-on reads the signed-in user's own usage figures from claude.ai (`/api/organizations/{org}/usage`) and the open conversation (`/api/organizations/{org}/chat_conversations/{id}`) to show them in a gauge on claude.ai. Requests go only to claude.ai, at the user's chosen interval (default once a minute, paused while the tab is hidden). The conversation's text is used only to count its length; nothing is stored or transmitted. No remote code, no analytics. Settings are kept in `storage.local`. The background script refreshes the toolbar badge at most every 5 minutes and shows optional notifications. To test: sign in to claude.ai, open any chat, and the gauge appears above the message box.

- **Data collection:** none (matches `data_collection_permissions: none` in the manifest).
- **Screenshots:** the same five PNGs as Chrome.
