# Store listing kit: Usage Gauge for Claude

Everything to paste into the Chrome Web Store and Firefox Add-ons (AMO) forms.
Screenshots and the promo tile are in this folder (`screenshot-*.png`, `promo-440x280.png`).

Before submitting, replace `SUPPORT_EMAIL` below with a dedicated address (not your personal email),
and publish the GitHub repository so the privacy-policy and homepage links work.

---

## Shared details

| Field | Value |
|---|---|
| Name | Usage Gauge for Claude |
| Version | 1.2.0 |
| Category | Chrome: **Productivity** (sub-category: Tools). Firefox: **Productivity**, also **Other** if allowed a second |
| Language | English |
| Homepage | https://github.com/ericneal-code/usage-gauge-for-claude |
| Support | https://github.com/ericneal-code/usage-gauge-for-claude/issues, and `SUPPORT_EMAIL` |
| Privacy policy URL | https://github.com/ericneal-code/usage-gauge-for-claude/blob/main/PRIVACY.md (or the GitHub Pages copy, once set up) |
| License (Firefox) | MIT |

### Short description (Chrome summary: 132 characters max; Firefox summary: 250 max)

> See your claude.ai 5-hour and weekly usage limits, reset times and chat capacity at a glance, right above the message box.

(119 characters.)

### Full description

> **Know where you stand before you hit a limit.**
>
> Usage Gauge adds a small, tidy gauge above the claude.ai message box that shows:
>
> • **5-hour limit** and **weekly limit**: how much you've used, and when each resets
> • **Chat capacity**: roughly how much of the conversation's context window is used
> • **Messages** in the current chat (optional)
> • A colored bar that fills as you go: green, then orange, then red
>
> It matches claude.ai's look and follows its light and dark themes.
>
> **Make it yours**
> • Choose what the bar tracks and how thick it is
> • Pick a palette (Traffic light, Claude, Color-blind safe, Monochrome) or your own colors
> • Reorder or hide tiles with Arrange mode
> • Three sizes: + makes it bigger, − makes it smaller, down to a thin bar
> • Place it above or below the message box, at the top of the chat, as a side panel on the left or right, or as a floating window you can drag anywhere
> • Drag the bar to move it: spots it can dock to light up as you get close, and dropping it anywhere else leaves it floating
> • Show what's used, or what's left: a fuel-gauge bar that starts full and drains
> • Set how often it checks: every 1 to 15 minutes
>
> **More at a glance**
> • Your current percentage on the toolbar icon
> • A pop-up with both limits, reset times and this week's usage by area (Chats, Claude Code and so on)
> • Optional alerts when a limit passes a level you choose
>
> **Session, Speed and Cost** tiles (on by default; switch them off with Advanced mode): estimated tokens processed, output speed, and what the chat would cost at Anthropic's API prices. These are estimates from the conversation's text. claude.ai doesn't publish token counts, and your plan isn't billed per token.
>
> **Private by design.** Usage Gauge talks only to claude.ai, with your existing sign-in. It has no server, no analytics and no tracking, and it sends your data nowhere. Settings stay in your browser.
>
> Keyboard and screen-reader friendly. Open source (MIT).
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
| `notifications` | Shows an optional alert when a usage limit passes the level the user set. Alerts can be turned off in settings. |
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
| Screenshots 1280×800 (1–5) | `screenshot-1-gauge.png`, `screenshot-2-details.png`, `screenshot-3-popup-settings.png`, `screenshot-5-positions-overview.png` (store-ready copies without transparency: `chrome-screenshots/demo-*.png`) |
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
- **Screenshots:** the same four PNGs.
