# Usage Gauge for Claude

A browser add-on for Chrome and Firefox that shows your claude.ai usage at a glance, in a strip above the message box:

- **5-hour limit** and **weekly limit**, as percentages, with when each resets
- **Chat capacity**: an estimate of how much of the conversation's context window is used
- **Messages** in the current chat (optional; hidden by default, show it with Arrange tiles)
- A colored bar for whichever you choose to track

It follows claude.ai's light and dark themes.

> Not made by, endorsed by or affiliated with Anthropic. "Claude" is a trademark of Anthropic.

## Features

- **Bar options**: track the 5-hour limit, the weekly limit or chat capacity, at thin, medium or thick.
- **Colors**: Traffic light, Claude, Color-blind safe or Monochrome palettes, or pick your own three colors and where the blend starts.
- **Arrange tiles**: reorder or hide the tiles. Open the details (**+**), choose **Arrange tiles**, click a tile, then click **↓** where it should go.
- **Four sizes**: a small circle by the model picker, a thin bar, the tiles, or the tiles with details. **+** always makes it bigger and **−** smaller; from the thin bar, **−** flies it down into the circle. Hover the circle for a small window with both limits, their reset times and links to get more usage or upgrade; click it to bring the bar back.
- **Position**: above or below the message box, pinned to the top of the chat (just below its title), as a panel to the left or right (its bar runs the full height of the chat, with the tiles beside the message box; if the window is too narrow for a panel, it sits above the message box until there is room). or as a **floating window** anywhere on the page. A side panel's bar sits against the edge of the chat area or next to the conversation (with the bar focused, ←/→ switch between them), and its tiles move to the open side. A floating window also moves with the arrow keys from its title strip. It remembers where you put it.
- **Drag to dock**: drag the gauge from anywhere on it and it lifts into a floating card. Every place it can go lights up as you get close; let go to dock it there, or anywhere else to leave it floating. Hold **Alt** to keep it floating for that drag, turn off **Snap to positions when dragging** to always float, and press **Esc** to cancel.
- **Placement guide**: the first time the gauge appears, a one-time guide spotlights where it is now, outlines every other spot it can go, and explains how to move it. Click anywhere, press **Esc** or choose **Got it** to close it (pressing the bar closes it and starts a drag). **Show the placement guide** in settings brings it back.
- **Bar fills**: **Used** fills up as you use more; **Remaining** starts full and drains, like a fuel gauge.
- **Toolbar badge** with your current percentage, and a pop-up with both limits and this week's breakdown (Chats, Claude Code and so on).
- **Alerts** when a limit passes a level you choose (80% by default). Off until you turn them on in settings.
- **Check rate**: how often it checks your usage and the open chat (every 1, 2, 5, 10 or 15 minutes; 1 by default). It also updates when you send a message or switch chats, and pauses while its tab is in the background.
- **Advanced mode** (on by default, as in the Code tab version) shows **Session** (tokens read and written across the chat), **Speed** (output tokens per minute) and **Cost** tiles, plus a row with the chat's model, input, output, requests and average speed. These are estimates from the conversation's text: claude.ai doesn't report token counts, and the cost is what the chat would cost at Anthropic's API prices with prompt caching, not what your plan charges.
- **Keyboard and screen-reader friendly**: every control is a real button with a label.

## Install

### From the stores

Links will appear here once the add-on is published.

### From source

1. Download or clone this repository.
2. In PowerShell, run `./build.ps1`. It writes `dist/chrome` and `dist/firefox`.
3. Load the add-on:
   - **Chrome**: go to `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and choose `dist/chrome`.
   - **Firefox**: go to `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on…**, and choose `dist/firefox/manifest.json`. Firefox removes temporary add-ons when it restarts.

## How it works

The add-on reads the same usage figures claude.ai shows on its usage page, using your existing sign-in, and estimates chat capacity from the size of the conversation's text (about 4 characters per token). claude.ai doesn't offer a public API for this. If claude.ai changes how it reports usage, the meter says usage is unavailable rather than showing wrong numbers.

## Using Claude Code?

There is a matching gauge for Claude Code (the desktop app's Code tab, the `claude` terminal app and VS Code), with real token counts, speed and cost from Claude Code itself: [Token meter for Claude Code](https://github.com/ericneal-code/token-meter).

## Privacy

Nothing leaves your browser except requests to claude.ai itself. There are no analytics and no tracking. See [PRIVACY.md](PRIVACY.md).

## License

MIT
