// Usage Gauge for Claude: a strip above the message box showing
// your 5-hour and weekly usage limits, an estimate of how long this chat is,
// and a colored bar. Uses shared.js (globalThis.UM), loaded before it.
//
// Data comes from the endpoints claude.ai's own pages use, with your existing
// sign-in. They are not a public API: when claude.ai answers in a way this
// version does not recognize, the meter says so instead of guessing, and it
// never touches anything on the page but its own strip.

;(() => {
  'use strict'

  const UM = globalThis.UM
  if (!UM || document.getElementById('um-usage-meter')) return

  const { api } = UM
  // Firefox content scripts fetch as the extension unless they use the page's fetch.
  // eslint-disable-next-line no-undef
  const pageFetch = typeof content !== 'undefined' && content.fetch ? content.fetch.bind(content) : fetch.bind(window)

  const ROOT_ID = 'um-usage-meter'
  const DEFAULT_WINDOW = 200_000
  const CHARS_PER_TOKEN = 4

  // ---- state ---------------------------------------------------------------

  let settings = UM.normalizeSettings(null)
  let usage = null
  let status = 'loading' // loading | ok | signed_out | unavailable
  let chat = null
  let orgId = null
  let isExpanded = false
  let arrange = { isOn: false, picked: null }
  let liveMessage = ''

  const save = patch => {
    settings = UM.normalizeSettings({ ...settings, ...patch })
    render()
    UM.saveSettings(settings)
  }

  // ---- data ----------------------------------------------------------------

  const refreshUsage = async () => {
    const result = await UM.fetchUsage(pageFetch, orgId || UM.orgFromCookie(document.cookie))
    status = result.status
    if (result.orgId) orgId = result.orgId
    usage = result.status === 'ok' ? result.usage : null
    render()
    // Hand the reading to the background script for the toolbar badge and alerts.
    try {
      api.runtime.sendMessage({ type: 'usage', status, usage, orgId, at: Date.now() })
    } catch {
      // Background unavailable (reloading): the next reading tries again.
    }
  }

  const conversationId = () => {
    const m = location.pathname.match(/\/chat\/([0-9a-f-]{36})/i)
    return m ? m[1] : null
  }

  /** Characters in one message, attachments' extracted text included. */
  const messageChars = msg => {
    let n = 0
    if (typeof msg.text === 'string') n += msg.text.length
    for (const block of msg.content || []) {
      if (typeof block.text === 'string') n += block.text.length
      if (typeof block.thinking === 'string') n += block.thinking.length
      if (block.input) n += JSON.stringify(block.input).length
      if (Array.isArray(block.content)) {
        for (const inner of block.content) if (inner && typeof inner.text === 'string') n += inner.text.length
      }
    }
    for (const a of msg.attachments || []) {
      if (typeof a.extracted_content === 'string') n += a.extracted_content.length
    }
    return n
  }

  /** When a reply streamed: its earliest block start to its latest block end, in seconds. */
  const replySeconds = msg => {
    let start = Infinity
    let stop = -Infinity
    for (const block of msg.content || []) {
      const a = Date.parse(block.start_timestamp)
      const b = Date.parse(block.stop_timestamp)
      if (Number.isFinite(a)) start = Math.min(start, a)
      if (Number.isFinite(b)) stop = Math.max(stop, b)
    }
    return stop > start ? (stop - start) / 1000 : null
  }

  /**
   * Everything the meter estimates about one chat, from its messages: its
   * length now, and per reply what the model read (the whole chat so far)
   * and wrote. Cost prices that at the chat model's API rates as prompt
   * caching would: earlier context at the cache-read rate, new text at the
   * cache-write rate, the reply at the output rate. Tokens are characters
   * divided by four; hidden reasoning claude.ai does not return is not counted.
   */
  const chatStats = c => {
    const messages = (Array.isArray(c.chat_messages) ? c.chat_messages : [])
      .slice()
      .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
    const price = UM.priceFor(c.model)
    let context = 0
    let pending = 0
    let turns = 0
    let read = 0
    let written = 0
    let cost = 0
    let lastSpeed = null
    let speedTokens = 0
    let speedSeconds = 0
    for (const m of messages) {
      const tokens = messageChars(m) / CHARS_PER_TOKEN
      if (m.sender !== 'assistant') {
        pending += tokens
        continue
      }
      turns += 1
      read += context + pending
      written += tokens
      if (price) cost += (context * price.cacheRead + pending * price.cacheWrite + tokens * price.output) / 1e6
      context += pending + tokens
      pending = 0
      const secs = replySeconds(m)
      if (secs && secs >= 0.5 && tokens >= 20) {
        lastSpeed = tokens / secs
        speedTokens += tokens
        speedSeconds += secs
      }
    }
    context += pending
    return {
      tokens: Math.round(context),
      window: DEFAULT_WINDOW,
      messages: messages.length,
      model: typeof c.model === 'string' ? c.model : null,
      turns,
      read: Math.round(read),
      written: Math.round(written),
      cost: price ? cost : null,
      lastSpeed,
      avgSpeed: speedSeconds > 0 ? speedTokens / speedSeconds : null,
    }
  }

  const refreshChat = async () => {
    const id = conversationId()
    if (!id || !orgId) {
      chat = null
      render()
      return
    }
    try {
      const res = await pageFetch(
        `/api/organizations/${orgId}/chat_conversations/${id}?tree=False&rendering_mode=messages&render_all_tools=true`,
        { credentials: 'include', headers: { accept: 'application/json' } },
      )
      if (!res.ok) throw new Error(String(res.status))
      chat = chatStats(await res.json())
    } catch {
      chat = null
    }
    render()
  }

  // ---- tiles ---------------------------------------------------------------

  /** A number's color: plain until 70%, then the palette's middle, then its end from 90%. */
  const alertColor = pct => {
    if (pct === undefined || pct < 70) return ''
    const [, middle, end] = UM.paletteColors(settings)
    return pct >= 90 ? end : middle
  }

  const chatPercent = () => (chat ? (chat.tokens / chat.window) * 100 : undefined)

  const tiles = () => {
    const five = usage && usage.five_hour
    const week = usage && usage.seven_day
    const dash = status === 'loading' ? '…' : '—'
    const rawChat = chatPercent()
    const chatPct = rawChat === undefined ? undefined : Math.min(100, Math.round(rawChat))
    return [
      {
        key: 'five_hour',
        label: '5-hour limit',
        value: five ? `${Math.round(five.pct)}%` : dash,
        unit: five ? UM.resetIn(five.resetsAt) : '',
        color: five ? alertColor(five.pct) : '',
      },
      {
        key: 'seven_day',
        label: 'Weekly limit',
        value: week ? `${Math.round(week.pct)}%` : dash,
        unit: week ? UM.resetIn(week.resetsAt) : '',
        color: week ? alertColor(week.pct) : '',
      },
      {
        key: 'chat',
        label: 'Chat capacity',
        // Past the window, claude.ai summarizes or trims older parts, so the
        // estimate stops meaning a share and just says it is full.
        value: chat ? (rawChat > 100 ? '100%+' : `${chatPct}%`) : '—',
        unit: chat
          ? rawChat > 100
            ? `${UM.fmt(chat.tokens)} tokens`
            : `${UM.fmt(chat.tokens)} / ${UM.fmt(chat.window)}`
          : '',
        color: alertColor(chatPct),
      },
      { key: 'messages', label: 'Messages', value: chat ? String(chat.messages) : '—', unit: '' },
      ...(settings.advanced ? advancedTiles() : []),
    ]
  }

  /**
   * Advanced mode's tiles, named as in the Code tab version: Session (tokens
   * read and written across the chat), Speed (output tokens per minute, last
   * reply) and Cost (at API prices). Estimates from the chat's own messages.
   */
  const advancedTiles = () => {
    const perSecond = chat && (chat.lastSpeed ?? chat.avgSpeed)
    return [
      {
        key: 'processed',
        label: 'Session',
        value: chat ? UM.fmt(chat.read + chat.written) : '—',
        unit: chat ? 'tokens' : '',
      },
      {
        key: 'speed',
        label: 'Speed',
        value: perSecond ? UM.fmt(perSecond * 60) : '—',
        unit: perSecond ? '/min' : '',
      },
      {
        key: 'cost',
        label: 'Cost',
        value: chat && chat.cost !== null ? `$${chat.cost < 10 ? chat.cost.toFixed(2) : Math.round(chat.cost)}` : '—',
        unit: chat && chat.cost !== null ? 'est.' : '',
      },
    ]
  }

  /** Advanced mode's extra details row, in the Code tab version's terms. */
  const advancedDetails = () => {
    if (!settings.advanced || !chat) return null
    const chip = (name, value) => el('span', { class: 'um-chip' }, `${name} `, el('strong', {}, value))
    return el(
      'div',
      { class: 'um-breakdown' },
      el('span', { class: 'um-opt-title' }, 'This chat'),
      chip('Model', chat.model ? UM.modelName(chat.model) : '—'),
      chip('Input', UM.fmt(chat.read)),
      chip('Output', UM.fmt(chat.written)),
      chip('Requests', String(chat.turns)),
      chip('Speed', chat.avgSpeed ? `${UM.fmt(chat.avgSpeed * 60)} /min` : '—'),
      chip('Cost', chat.cost !== null ? `$${chat.cost.toFixed(2)} est.` : '—'),
    )
  }

  const ordered = (list, order) => {
    const byKey = new Map(list.map(t => [t.key, t]))
    const first = order.filter(k => byKey.has(k)).map(k => byKey.get(k))
    return [...first, ...list.filter(t => !order.includes(t.key))]
  }

  const moveTo = (keys, key, slot) => {
    const from = keys.indexOf(key)
    if (from < 0) return keys
    const rest = keys.filter(k => k !== key)
    const at = from < slot ? slot - 1 : slot
    return [...rest.slice(0, at), key, ...rest.slice(at)]
  }

  /** What the bar tracks; a limit this account does not report falls back to chat capacity. */
  /** "64% used", or with the fuel-gauge fill "36% left (64% used)". */
  const amount = usedPct =>
    settings.barFill === 'remaining'
      ? `${Math.max(0, 100 - Math.round(usedPct))}% left (${Math.round(usedPct)}% used)`
      : `${Math.round(usedPct)}% used`

  const barReading = () => {
    if (settings.source !== 'chat') {
      const w = usage && usage[settings.source]
      if (w) {
        const reset = UM.resetIn(w.resetsAt)
        return {
          pct: w.pct,
          label: UM.SOURCES[settings.source],
          detail: `${UM.SOURCES[settings.source]}: ${amount(w.pct)}${reset ? ` · ${reset}` : ''}`,
        }
      }
    }
    const c = chatPercent()
    const fallback =
      settings.source !== 'chat' && status !== 'loading' ? ` (${UM.SOURCES[settings.source]} not available)` : ''
    return {
      pct: c === undefined ? 0 : Math.min(100, c),
      label: UM.SOURCES.chat,
      detail: chat
        ? `${UM.SOURCES.chat}: ${amount(Math.min(100, c))} · ${UM.fmt(chat.tokens)} of ${UM.fmt(chat.window)} tokens (estimate)${fallback}`
        : `${UM.SOURCES.chat}: no chat open${fallback}`,
    }
  }

  // ---- drawing -------------------------------------------------------------

  const el = (tag, props = {}, ...children) => {
    const node = document.createElement(tag)
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false) continue
      if (k.startsWith('on')) node.addEventListener(k.slice(2), v)
      else if (k === 'style') Object.assign(node.style, v)
      else node.setAttribute(k, v === true ? '' : String(v))
    }
    for (const c of children.flat()) {
      if (c === null || c === undefined || c === false) continue
      node.append(c instanceof Node ? c : document.createTextNode(String(c)))
    }
    return node
  }

  /**
   * The bar, with a tooltip on hover or keyboard focus naming what it
   * measures. It fills as usage grows, or with the fuel-gauge fill starts full
   * and drains; its color always follows how much is used. Vertical in the
   * Left and Right panels, filling from the bottom.
   */
  const bar = (thickness, vertical = false) => {
    const { pct, label, detail } = barReading()
    const used = UM.clamp(pct, 0, 100)
    const shown = settings.barFill === 'remaining' ? 100 - used : used
    const fill = vertical
      ? { height: `${shown}%`, width: '100%', background: UM.blendColor(used, settings) }
      : { width: `${shown}%`, background: UM.blendColor(used, settings) }
    // The whole gauge can be dragged to lift it and dock it elsewhere (see
    // onGaugePointerDown); a side panel's bar also switches sides with ←/→.
    // A side bar's tooltip opens on the side with room.
    const side = vertical ? sideBarControls() : null
    return el(
      'div',
      {
        class: `um-bar-wrap${vertical ? ` um-vertical ${side.tipClass}` : ''}`,
      },
      el(
        'div',
        {
          class: 'um-bar',
          style: vertical ? { width: `${thickness}px` } : { height: `${thickness}px` },
          role: 'progressbar',
          tabindex: 0,
          'aria-label': vertical
            ? `${label}. Drag the gauge to move it, or use the arrow keys to switch the bar's side.`
            : `${label}. Drag the gauge to move it.`,
          'aria-valuetext': detail,
          'aria-valuemin': 0,
          'aria-valuemax': 100,
          'aria-valuenow': Math.round(shown),
          ...(vertical ? { 'aria-orientation': 'vertical', onkeydown: side.onkeydown } : {}),
        },
        el('div', { class: 'um-bar-fill', style: fill }),
      ),
      el('div', { class: 'um-tip', 'aria-hidden': 'true' }, `${detail} · drag to move`),
    )
  }

  /**
   * Left and Right: whether the bar comes before the tiles (left to right).
   * The bar sits at its snap (the chat area's edge, or next to the
   * conversation) and the tiles fill the side away from it, so they never
   * cover the sidebar or the message box.
   */
  const sideBarFirst = () => (placement === 'left') === (settings.sideSnap === 'edge')

  /**
   * A side panel's bar from the keyboard: with it focused, ← and → move it to
   * the spot on that side (the chat area's edge, or next to the
   * conversation). Dragging it is handled by dockDragStart, like every bar.
   */
  const sideBarControls = () => {
    const snapTo = sideSnap => {
      if (sideSnap !== settings.sideSnap) {
        liveMessage = sideSnap === 'edge' ? 'Bar moved to the edge.' : 'Bar moved next to the conversation.'
        save({ sideSnap })
      }
      focusLater('.um-vertical .um-bar')
    }
    // Which snap lies toward the left of the screen, for the arrow keys.
    const leftSnap = placement === 'left' ? 'edge' : 'near'
    const rightSnap = placement === 'left' ? 'near' : 'edge'

    const onkeydown = ev => {
      if (ev.key === 'ArrowLeft') snapTo(leftSnap)
      else if (ev.key === 'ArrowRight') snapTo(rightSnap)
      else return
      ev.preventDefault()
    }

    // The tooltip opens toward the side with room: rightward when the bar is
    // the left end of its panel (or column), leftward when it is the right end.
    return { onkeydown, tipClass: sideBarFirst() ? 'um-tip-right' : 'um-tip-left' }
  }

  const cell = t =>
    el(
      'div',
      { class: 'um-cell' },
      el('div', { class: 'um-label' }, t.label),
      el(
        'div',
        { class: 'um-value-row' },
        el('span', { class: 'um-value', style: t.color ? { color: t.color } : {} }, t.value),
        t.unit ? el('span', { class: 'um-unit' }, t.unit) : null,
      ),
    )

  const iconButton = (label, title, onclick, extra = {}) =>
    el('button', { type: 'button', class: 'um-icon', title, 'aria-label': title, onclick, ...extra }, label)

  const textButton = (label, onclick, extra = {}) =>
    el('button', { type: 'button', class: 'um-text-btn', onclick, ...extra }, label)

  const optionGroup = (title, choices, current, onPick) =>
    el(
      'div',
      { class: 'um-opt-group', role: 'group', 'aria-label': title },
      el('span', { class: 'um-opt-title' }, title),
      choices.map(([value, label]) =>
        textButton(label, () => onPick(value), {
          class: `um-text-btn ${value === current ? 'um-selected' : ''}`,
          'aria-pressed': value === current ? 'true' : 'false',
        }),
      ),
    )

  const notice = () => {
    if (status === 'signed_out') return el('div', { class: 'um-notice' }, 'Sign in to claude.ai to see your usage.')
    if (status === 'unavailable') {
      return el(
        'div',
        { class: 'um-notice' },
        'Usage is unavailable right now. claude.ai may have changed how it reports usage; the meter keeps retrying.',
      )
    }
    return null
  }

  const breakdown = () => {
    const rows = (usage && usage.breakdown) || []
    if (!rows.length) return null
    return el(
      'div',
      { class: 'um-breakdown' },
      el('span', { class: 'um-opt-title' }, 'This week'),
      rows.map(r => el('span', { class: 'um-chip' }, `${r.name} `, el('strong', {}, `${Math.round(r.pct)}%`))),
    )
  }

  const arrangePanel = all => {
    const keys = all.map(t => t.key)
    const slot = i =>
      arrange.picked === null
        ? null
        : el(
            'button',
            {
              type: 'button',
              class: 'um-slot',
              title: i < all.length ? `Move before ${all[i].label}` : 'Move to the end',
              'aria-label': i < all.length ? `Move before ${all[i].label}` : 'Move to the end',
              onclick: () => {
                const picked = arrange.picked
                const name = all.find(t => t.key === picked)?.label
                arrange = { ...arrange, picked: null }
                liveMessage = `${name} moved.`
                save({ order: moveTo(keys, picked, i) })
                focusLater('.um-pick')
              },
            },
            '↓',
          )
    const tile = t => {
      const isHiddenTile = settings.hidden.includes(t.key)
      const isPicked = arrange.picked === t.key
      return el(
        'span',
        { class: 'um-arrange-tile' },
        el(
          'button',
          {
            type: 'button',
            class: `um-pick ${isPicked ? 'um-picked' : ''} ${isHiddenTile ? 'um-dim' : ''}`,
            'aria-pressed': isPicked ? 'true' : 'false',
            'data-key': t.key,
            onclick: () => {
              arrange = { ...arrange, picked: isPicked ? null : t.key }
              liveMessage = isPicked ? `${t.label} put back.` : `${t.label} picked up. Choose where it goes.`
              render()
              focusLater(isPicked ? `.um-pick[data-key="${t.key}"]` : '.um-slot')
            },
          },
          `${isPicked ? '◆ ' : ''}${t.label}${isHiddenTile ? ' (hidden)' : ''}`,
        ),
        textButton(
          isHiddenTile ? 'Show' : 'Hide',
          () =>
            save({
              hidden: isHiddenTile ? settings.hidden.filter(k => k !== t.key) : [...settings.hidden, t.key],
            }),
          { 'aria-label': `${isHiddenTile ? 'Show' : 'Hide'} ${t.label}` },
        ),
      )
    }
    return el(
      'div',
      { class: 'um-arrange' },
      el(
        'div',
        { class: 'um-arrange-head' },
        el(
          'span',
          { class: 'um-note' },
          arrange.picked === null
            ? 'Click a tile to pick it up. Hide removes it from the row.'
            : 'Now click ↓ where it should go, or the tile again to put it back.',
        ),
        textButton('Reset', () => {
          arrange = { ...arrange, picked: null }
          save({ order: [...UM.DEFAULT_SETTINGS.order], hidden: [...UM.DEFAULT_SETTINGS.hidden] })
        }),
        textButton(
          'Done',
          () => {
            arrange = { isOn: false, picked: null }
            render()
            focusLater('.um-icon[data-role="shrink"]')
          },
          { class: 'um-text-btn um-strong' },
        ),
      ),
      el('div', { class: 'um-arrange-row' }, all.flatMap((t, i) => [slot(i), tile(t)]), slot(all.length)),
    )
  }

  // ---- the circle -------------------------------------------------------------
  // The smallest size: a ring by the model picker showing what the bar
  // tracks. Hovering it (or focusing it from the keyboard) opens a small
  // window with both limits and ways to get more usage; clicking it brings
  // the bar back. Going between bar and circle, the bar flies to the circle
  // (and back), so it's clear where it went.

  const svg = (tag, attrs, ...children) => {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag)
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v))
    node.append(...children)
    return node
  }

  const ring = (shown, color) => {
    const r = 8.5
    const c = 2 * Math.PI * r
    return svg(
      'svg',
      { viewBox: '0 0 24 24', class: 'um-ring', 'aria-hidden': 'true' },
      svg('circle', { cx: 12, cy: 12, r, class: 'um-ring-track' }),
      shown > 0
        ? svg('circle', {
            cx: 12,
            cy: 12,
            r,
            class: 'um-ring-fill',
            stroke: color,
            'stroke-dasharray': `${(c * shown) / 100} ${c}`,
            transform: 'rotate(-90 12 12)',
          })
        : '',
    )
  }

  /** One limit in the pop-up: name, percentage, a bar, and when it resets. */
  const popLimit = key => {
    const w = usage && usage[key]
    const name = UM.SOURCES[key]
    if (!w) {
      return el(
        'div',
        { class: 'um-pop-limit' },
        el('div', { class: 'um-pop-head' }, el('span', { class: 'um-pop-name' }, name), el('span', { class: 'um-pop-pct' }, '—')),
      )
    }
    const used = UM.clamp(w.pct, 0, 100)
    const shown = settings.barFill === 'remaining' ? 100 - used : used
    return el(
      'div',
      { class: 'um-pop-limit' },
      el('div', { class: 'um-pop-head' }, el('span', { class: 'um-pop-name' }, name), el('span', { class: 'um-pop-pct' }, amount(w.pct))),
      el('div', { class: 'um-pop-bar' }, el('div', { class: 'um-pop-fill', style: { width: `${shown}%`, background: UM.blendColor(used, settings) } })),
      el('div', { class: 'um-pop-reset' }, UM.resetIn(w.resetsAt) || ' '),
    )
  }

  const buildDot = live => {
    const { pct, label } = barReading()
    const used = UM.clamp(pct, 0, 100)
    const shown = settings.barFill === 'remaining' ? 100 - used : used
    const pop = el(
      'div',
      { class: 'um-dot-pop', role: 'group', 'aria-label': 'Usage' },
      el('div', { class: 'um-pop-title' }, 'Usage'),
      popLimit('five_hour'),
      popLimit('seven_day'),
      el(
        'div',
        { class: 'um-pop-actions' },
        el('a', { class: 'um-pop-btn um-pop-primary', href: 'https://claude.ai/settings/usage' }, 'Get more usage'),
        el('a', { class: 'um-pop-btn', href: 'https://claude.ai/upgrade' }, 'Upgrade plan'),
      ),
      el('div', { class: 'um-pop-hint' }, 'Click the circle to bring back the bar'),
    )
    const dot = el(
      'button',
      {
        type: 'button',
        class: 'um-dot',
        'aria-label': `${label}: ${amount(pct)}. Click to show the usage bar.`,
        onclick: fromDot,
      },
      ring(shown, UM.blendColor(used, settings)),
    )
    return el(
      'section',
      { id: ROOT_ID, class: 'um-root um-dotmode', 'aria-label': 'Usage gauge (circle)' },
      dot,
      pop,
      live,
    )
  }

  // ---- bar ⇄ circle -----------------------------------------------------------
  // One continuous morph, drawn as a single stroke: at one end it is exactly
  // the bar (horizontal, or vertical filling from the bottom), at the other
  // exactly the ring (starting at its top, running clockwise). In between it
  // travels in an arc while it turns, shortens, thins and bends, so it wraps
  // into the ring (or straightens out of it) as it moves. Its colored part
  // is measured along the stroke, so it always shows the real reading.

  // The ring's geometry, as drawn by ring(): a 24px circle, radius 8.5, stroke 3.2.
  const RING_R = 8.5
  const RING_W = 3.2
  const MORPH_MS = 820

  /**
   * A stroke's shape, described from its middle (so it bends from there):
   * where its midpoint is, which way it runs there (radians, screen
   * coordinates; it runs from where the bar's fill starts), its length (less
   * its round end caps), thickness, how far round it wraps (0 straight, 1
   * one full turn, clockwise), and how far from its start the colored part
   * ends.
   */
  const barShape = (rect, shown) => {
    const vertical = rect.height > rect.width
    const thick = vertical ? rect.width : rect.height
    const long = vertical ? rect.height : rect.width
    return {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
      // A side bar fills from the bottom up; a flat one from the left.
      heading: vertical ? -Math.PI / 2 : 0,
      length: Math.max(0, long - thick),
      width: thick,
      wrap: 0,
      // The real fill's rounded end sits at shown% of the bar; the stroke's
      // round caps add half the thickness at each end.
      lit: Math.max(0, (long * shown) / 100 - thick),
    }
  }

  /**
   * The ring as a stroke: it starts at 12 o'clock and runs clockwise, so its
   * middle is at 6 o'clock, running right to left.
   */
  const ringShape = (box, shown) => {
    const cx = box.left + box.width / 2
    const cy = box.top + box.height / 2
    const length = 2 * Math.PI * RING_R
    return { x: cx, y: cy + RING_R, heading: Math.PI, length, width: RING_W, wrap: 1, lit: (length * shown) / 100 }
  }

  const lerp = (a, b, t) => a + (b - a) * t
  const easeInOut = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)
  /** The turn from one heading to another the short way round (a half turn goes clockwise). */
  const shortTurn = (from, to) => {
    let d = to - from
    while (d > Math.PI) d -= 2 * Math.PI
    while (d <= -Math.PI) d += 2 * Math.PI
    return d
  }

  /**
   * The path the stroke's middle travels: a gentle arc lifted above the
   * straight line between the bar's middle and the ring's (never above the
   * top of the window), measured by distance, so path(u) is the point u of
   * the way along it.
   */
  const travelPath = (bar, ringS) => {
    const lift = Math.min(60, 18 + Math.hypot(ringS.x - bar.x, ringS.y - bar.y) * 0.08)
    const cx = (bar.x + ringS.x) / 2
    const cy = Math.max(Math.min(bar.y, ringS.y) - lift, 24)
    const curve = g => [
      (1 - g) * (1 - g) * bar.x + 2 * (1 - g) * g * cx + g * g * ringS.x,
      (1 - g) * (1 - g) * bar.y + 2 * (1 - g) * g * cy + g * g * ringS.y,
    ]
    const n = 96
    const pts = [curve(0)]
    const run = [0]
    for (let i = 1; i <= n; i++) {
      pts.push(curve(i / n))
      run.push(run[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]))
    }
    const total = run[n]
    return u => {
      if (!(total > 0)) return pts[u < 0.5 ? 0 : n]
      const d = UM.clamp(u, 0, 1) * total
      let i = 1
      while (i < n && run[i] < d) i++
      const f = (d - run[i - 1]) / Math.max(1e-9, run[i] - run[i - 1])
      return [lerp(pts[i - 1][0], pts[i][0], f), lerp(pts[i - 1][1], pts[i][1], f)]
    }
  }

  /**
   * The stroke u of the way there, by distance traveled (0 = bar, 1 = ring).
   * Everything moves together with the distance: its middle is u of the way
   * along the path, and its length, thickness, turn, bend and colored part
   * are each u of the way from the bar's to the ring's. Halfway there it is
   * halfway changed, and it is exactly the bar or the ring the moment it
   * arrives. The middle turns the short way round in step with the bend:
   * for a flat bar the two cancel at the end where the fill starts, so it
   * simply curls; a side bar also leans a quarter turn from its middle.
   */
  const shapeAt = (bar, ringS, path, u) => {
    const [x, y] = path(u)
    return {
      x,
      y,
      heading: bar.heading + shortTurn(bar.heading, ringS.heading) * u,
      length: lerp(bar.length, ringS.length, u),
      width: lerp(bar.width, ringS.width, u),
      wrap: u,
      lit: lerp(bar.lit, ringS.lit, u),
    }
  }

  /**
   * Points along a stroke, from its start up to a distance. It bends
   * clockwise through wrap × a full turn over its whole length, evenly either
   * side of its middle: a gentle arc while it is long, closing into a circle
   * only as it reaches the ring's length, so it never coils.
   */
  const strokePoints = (s, upTo) => {
    const k = s.length > 0 ? (2 * Math.PI * s.wrap) / s.length : 0
    const steps = 120
    const half = s.length / 2
    // Where the stroke starts and which way it heads there, worked back from its middle.
    const h0 = s.heading - k * half
    // Drawn as a straight line only once its whole bend is too small to see
    // (judged by the total turn, not the curvature: on a long side bar a
    // "small" curvature still bows several pixels).
    const straight = Math.abs(k * s.length) < 1e-5
    const x0 = straight ? s.x - half * Math.cos(s.heading) : s.x - (Math.sin(s.heading) - Math.sin(h0)) / k
    const y0 = straight ? s.y - half * Math.sin(s.heading) : s.y + (Math.cos(s.heading) - Math.cos(h0)) / k
    const at = d =>
      straight
        ? [x0 + d * Math.cos(h0), y0 + d * Math.sin(h0)]
        : [x0 + (Math.sin(h0 + k * d) - Math.sin(h0)) / k, y0 - (Math.cos(h0 + k * d) - Math.cos(h0)) / k]
    const end = Math.min(upTo, s.length)
    const pts = []
    for (let i = 0; i <= steps; i++) {
      const d = (s.length * i) / steps
      if (d >= end) break
      pts.push(at(d))
    }
    pts.push(at(end))
    return pts
  }

  const pointList = pts => pts.map(([px, py]) => `${px.toFixed(2)},${py.toFixed(2)}`).join(' ')

  /**
   * Runs the morph from p = from to p = to over MORPH_MS, drawn over the
   * whole window: time eases in and out into distance traveled, and the
   * shape follows the distance. If the stroke would reach past the window's
   * edge (a bar against the right edge curling outward), the whole stroke
   * shifts just enough to stay inside; the bar and the ring are on screen,
   * so the shift fades to nothing at both ends. It draws its first shape at
   * once (so it stands in for what just disappeared in the same frame),
   * calls onProgress each frame, and resolves with remove() at its final
   * shape (also if no frames are drawn, e.g. in a background tab).
   */
  const morph = (bar, ringS, shown, color, from, to, onProgress) =>
    new Promise(resolve => {
      const vw = document.documentElement.clientWidth
      const vh = document.documentElement.clientHeight
      const track = svg('polyline', { class: 'um-morph-track' })
      const fill = svg('polyline', { class: 'um-morph-fill', stroke: color })
      const overlay = svg('svg', { class: 'um-morph', width: vw, height: vh, viewBox: `0 0 ${vw} ${vh}`, 'aria-hidden': 'true' }, track, fill)
      // Sized inline too, so no page-wide rule for SVGs can resize it.
      Object.assign(overlay.style, { left: '0px', top: '0px', width: `${vw}px`, height: `${vh}px` })
      const path = travelPath(bar, ringS)
      const margin = 4
      const inside = (lo, hi, size, pad) => (lo < pad ? pad - lo : hi > size - pad ? size - pad - hi : 0)
      const draw = p => {
        const s = shapeAt(bar, ringS, path, easeInOut(p))
        const all = strokePoints(s, s.length)
        const pad = s.width / 2 + margin
        const xs = all.map(q => q[0])
        const ys = all.map(q => q[1])
        const dx = inside(Math.min(...xs), Math.max(...xs), vw, pad)
        const dy = inside(Math.min(...ys), Math.max(...ys), vh, pad)
        const shift = dx || dy ? `translate(${dx.toFixed(2)} ${dy.toFixed(2)})` : null
        for (const line of [track, fill]) {
          if (shift) line.setAttribute('transform', shift)
          else line.removeAttribute('transform')
          line.style.strokeWidth = `${s.width}px`
        }
        track.setAttribute('points', pointList(all))
        if (shown > 0) fill.setAttribute('points', pointList(strokePoints(s, s.lit)))
        else fill.removeAttribute('points')
        onProgress?.(p)
      }
      draw(from)
      document.body.append(overlay)
      const remove = () => overlay.remove()
      let started = null
      let done = false
      const finish = () => {
        if (done) return
        done = true
        draw(to)
        resolve(remove)
      }
      const step = now => {
        if (done) return
        if (started === null) started = now
        const t = Math.min(1, (now - started) / MORPH_MS)
        draw(lerp(from, to, t))
        if (t < 1) requestAnimationFrame(step)
        else finish()
      }
      requestAnimationFrame(step)
      setTimeout(finish, MORPH_MS + 300)
      setTimeout(remove, MORPH_MS + 1500)
    })

  /** Removes the stand-in once the browser has drawn what replaces it. */
  const removeAfterPaint = remove => {
    if (!remove) return
    requestAnimationFrame(() => requestAnimationFrame(remove))
    // Backstop for when no frames are drawn (a background tab).
    setTimeout(remove, 250)
  }

  const reading = () => {
    const { pct } = barReading()
    const used = UM.clamp(pct, 0, 100)
    return { shown: settings.barFill === 'remaining' ? 100 - used : used, color: UM.blendColor(used, settings) }
  }

  /** The minimized bar wraps into the circle by the model picker on its way there. */
  const toDot = () => {
    const track = document.querySelector(`#${ROOT_ID} .um-bar`)
    const from = track && track.getBoundingClientRect()
    const oldRoot = document.getElementById(ROOT_ID)
    const card = oldRoot && oldRoot.getBoundingClientRect()
    const cardStyle = oldRoot && getComputedStyle(oldRoot)
    const look = cardStyle && {
      borderRadius: cardStyle.borderRadius,
      background: cardStyle.backgroundColor,
      boxShadow: cardStyle.boxShadow,
    }
    const { shown, color } = reading()
    liveMessage = 'Usage gauge is now a small circle by the model picker. Click it to bring the bar back.'
    save({ isDot: true })
    const dot = document.querySelector(`#${ROOT_ID} .um-dot`)
    if (!dot || reducedMotion() || !from) return
    // The card the bar sat on fades away rather than vanishing (when it has
    // one: a side panel's frame is see-through).
    if (card && look && !/rgba\(.*,\s*0\)|transparent/.test(look.background)) {
      const ghost = el('um-ghost', { class: 'um-card-ghost', 'aria-hidden': 'true' })
      Object.assign(ghost.style, {
        left: `${card.left}px`,
        top: `${card.top}px`,
        width: `${card.width}px`,
        height: `${card.height}px`,
        ...look,
      })
      document.body.append(ghost)
      const fade = ghost.animate?.([{ opacity: 1 }, { opacity: 0 }], { duration: 220, easing: 'ease-out', fill: 'forwards' })
      if (fade) fade.onfinish = () => ghost.remove()
      setTimeout(() => ghost.remove(), 600)
    }
    const bar = barShape(from, shown)
    const ringS = ringShape(dot.getBoundingClientRect(), shown)
    // The circle's face fades in under the stroke as it closes.
    dot.style.opacity = '0'
    let faceIn = false
    morph(bar, ringS, shown, color, 0, 1, p => {
      if (faceIn || p < 0.8) return
      faceIn = true
      dot.style.opacity = ''
      dot.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 150, easing: 'ease-out' })
    }).then(remove => {
      dot.style.opacity = ''
      removeAfterPaint(remove)
      setTimeout(() => {
        dot.animate?.(
          [{ transform: 'scale(1)' }, { transform: 'scale(1.1)', offset: 0.4 }, { transform: 'scale(1)' }],
          { duration: 240, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
        )
      }, 40)
    })
  }

  /** The reverse: the ring straightens into the bar on its way back up. */
  const fromDot = () => {
    const dot = document.querySelector(`#${ROOT_ID} .um-dot`)
    const box = dot && dot.getBoundingClientRect()
    const { shown, color } = reading()
    liveMessage = 'Usage bar is back.'
    save({ isDot: false })
    focusLater('.um-icon[data-role="dot"]')
    const root = document.getElementById(ROOT_ID)
    const track = root && root.querySelector('.um-bar')
    if (!track || reducedMotion() || !box) return
    const bar = barShape(track.getBoundingClientRect(), shown)
    const ringS = ringShape(box, shown)
    // Only the bar waits for the stroke; the card around it (its + and −)
    // fades in over the last stretch, so it is fully there when it lands.
    track.style.visibility = 'hidden'
    const cardIn = root.animate?.([{ opacity: 0 }, { opacity: 1 }], {
      duration: 240,
      delay: MORPH_MS - 260,
      easing: 'ease-out',
      fill: 'backwards',
    })
    morph(bar, ringS, shown, color, 1, 0).then(remove => {
      // The real bar appears under the stroke in the same frame; the stroke
      // goes once the bar has been drawn.
      cardIn?.finish()
      track.style.visibility = ''
      removeAfterPaint(remove)
    })
  }

  const build = () => {
    const [full, mini] = UM.THICKNESS[settings.thickness]
    const live = el('span', { class: 'um-sr', role: 'status', 'aria-live': 'polite' }, liveMessage)

    // Four sizes: a circle by the model picker, thin bar, tiles, tiles with
    // details. + always grows one step and − always shrinks one; each shows
    // only where it can act. The circle grows back by clicking it.
    if (settings.isDot) return buildDot(live)

    const grow = () => {
      if (settings.isMinimized) save({ isMinimized: false })
      else {
        isExpanded = true
        render()
      }
      focusLater('.um-icon[data-role="grow"], .um-icon[data-role="shrink"]')
    }
    const shrink = () => {
      if (isExpanded) {
        isExpanded = false
        arrange = { isOn: false, picked: null }
        render()
      } else save({ isMinimized: true })
      focusLater('.um-icon[data-role="shrink"], .um-icon[data-role="grow"]')
    }

    // Left and Right: a vertical bar on the panel's outer edge, the tiles on
    // the side nearest the conversation.
    const isSide = placement === 'left' || placement === 'right'

    if (settings.isMinimized) {
      const plus = () => iconButton('+', 'Show the usage gauge', grow, { 'data-role': 'grow' })
      const minus = () => iconButton('−', 'Shrink to a small circle by the model picker', toDot, { 'data-role': 'dot' })
      return el(
        'section',
        { id: ROOT_ID, class: 'um-root um-minimized', 'aria-label': 'Usage gauge (minimized)' },
        placement === 'float' ? dragHandle() : null,
        ...(isSide
          ? [plus(), minus(), bar(full, true)]
          : placement === 'float'
            ? [el('div', { class: 'um-min-row' }, bar(mini), minus(), plus())]
            : [bar(mini), minus(), plus()]),
        live,
      )
    }

    const all = ordered(tiles(), settings.order)
    const shown = all.filter(t => !settings.hidden.includes(t.key))

    const row = el(
      'div',
      { class: 'um-row' },
      el('div', { class: 'um-tiles' }, shown.map(cell)),
      el(
        'div',
        { class: 'um-controls' },
        isExpanded
          ? null
          : iconButton('+', 'Show usage details', grow, { 'data-role': 'grow', 'aria-expanded': 'false' }),
        iconButton('−', isExpanded ? 'Hide usage details' : 'Shrink to a thin bar', shrink, {
          'data-role': 'shrink',
          ...(isExpanded ? { 'aria-expanded': 'true' } : {}),
        }),
      ),
    )

    const details =
      isExpanded && !arrange.isOn
        ? el(
            'div',
            { class: 'um-details' },
            breakdown(),
            advancedDetails(),
            el(
              'div',
              { class: 'um-options' },
              optionGroup(
                'Bar shows',
                Object.entries(UM.SOURCES),
                settings.source,
                source => save({ source }),
              ),
              optionGroup(
                'Thickness',
                [
                  ['thin', 'Thin'],
                  ['medium', 'Medium'],
                  ['thick', 'Thick'],
                ],
                settings.thickness,
                thickness => save({ thickness }),
              ),
              optionGroup(
                'Bar fills',
                [
                  ['used', 'Used'],
                  ['remaining', 'Remaining'],
                ],
                settings.barFill,
                barFill => save({ barFill }),
              ),
              optionGroup('Position', Object.entries(UM.POSITIONS), settings.position, position => save({ position })),
              optionGroup(
                'Colors',
                [...Object.entries(UM.PALETTES).map(([k, p]) => [k, p.name]), ['custom', 'Custom']],
                settings.palette,
                palette => save({ palette }),
              ),
            ),
            el(
              'div',
              { class: 'um-options' },
              textButton(settings.advanced ? 'Advanced: on' : 'Advanced: off', () => save({ advanced: !settings.advanced }), {
                class: `um-text-btn ${settings.advanced ? 'um-selected' : ''}`,
                'aria-pressed': settings.advanced ? 'true' : 'false',
                title: 'Adds Session, Speed and Cost tiles',
              }),
              textButton('Arrange tiles', () => {
                arrange = { isOn: true, picked: null }
                render()
                focusLater('.um-pick')
              }),
              textButton('More settings', () => {
                try {
                  api.runtime.sendMessage({ type: 'open-options' })
                } catch {
                  // Background unavailable: nothing to open.
                }
              }),
            ),
            el(
              'div',
              { class: 'um-note' },
              settings.advanced
                ? 'Chat capacity, Session, Speed and Cost are estimates from the conversation’s text (about 4 characters per token; hidden reasoning isn’t counted). Cost is what this chat would cost at Anthropic’s API prices, not your bill. Not made by or affiliated with Anthropic.'
                : 'Chat capacity is an estimate from the conversation’s text. Limits come from your claude.ai usage page. Not made by or affiliated with Anthropic.',
            ),
          )
        : null

    if (isSide) {
      const main = el('div', { class: 'um-side-main' }, row, notice(), arrange.isOn ? arrangePanel(all) : null, details)
      const vbar = bar(full, true)
      return el(
        'section',
        { id: ROOT_ID, class: 'um-root', 'aria-label': 'Usage gauge' },
        el('div', { class: 'um-side-body' }, ...(sideBarFirst() ? [vbar, main] : [main, vbar])),
        live,
      )
    }

    return el(
      'section',
      { id: ROOT_ID, class: 'um-root', 'aria-label': 'Usage gauge' },
      placement === 'float' ? dragHandle() : null,
      row,
      notice(),
      arrange.isOn ? arrangePanel(all) : null,
      details,
      bar(full),
      live,
    )
  }

  /** Puts keyboard focus back on a control after a redraw replaced it. */
  const focusLater = selector => {
    requestAnimationFrame(() => {
      const root = document.getElementById(ROOT_ID)
      const target = root && root.querySelector(selector)
      if (target) target.focus()
    })
  }

  // ---- placement -----------------------------------------------------------

  /** The box that holds the message input: the meter sits directly above it. */
  const findComposer = () => {
    const input = document.querySelector('div[contenteditable="true"].ProseMirror, div[contenteditable="true"]')
    if (!input) return null
    return input.closest('fieldset') || input.closest('form') || null
  }

  // ---- theme -----------------------------------------------------------------
  // The gauge takes its colors from the page as drawn: the message box's
  // background and text color, measured, so it matches claude.ai in any
  // theme whatever claude.ai calls its colors (its own theme variables are
  // only the stylesheet's fallback). Set on <html> as --um-page-bg,
  // --um-page-text and data-um-theme, so the gauge and everything it draws
  // over the page (drag card, guide, the morph) share them.

  const rgbOf = css => {
    const m = /rgba?\(([^)]+)\)/.exec(css || '')
    if (!m) return null
    const [r, g, b, a = 1] = m[1].split(/[\s,/]+/).filter(Boolean).map(Number)
    return [r, g, b, a].some(Number.isNaN) ? null : { r, g, b, a }
  }

  /** The message box's surface: the largest opaque box in its first few levels, else what it sits on. */
  const surfaceOf = composer => {
    let best = null
    let bestArea = 0
    const queue = [[composer, 0]]
    while (queue.length) {
      const [node, depth] = queue.shift()
      const c = rgbOf(getComputedStyle(node).backgroundColor)
      if (c && c.a > 0.5) {
        const r = node.getBoundingClientRect()
        if (r.width * r.height > bestArea) {
          best = c
          bestArea = r.width * r.height
        }
      }
      if (depth < 3) for (const child of node.children) queue.push([child, depth + 1])
    }
    if (best) return best
    for (let node = composer.parentElement; node; node = node.parentElement) {
      const c = rgbOf(getComputedStyle(node).backgroundColor)
      if (c && c.a > 0.5) return c
    }
    return null
  }

  let themeKey = ''
  const syncTheme = () => {
    const composer = findComposer()
    if (!composer) return
    const bg = surfaceOf(composer)
    if (!bg) return
    const dark = (0.2126 * bg.r + 0.7152 * bg.g + 0.0722 * bg.b) / 255 < 0.5
    // The text color: the message box's, unless it reads poorly on the
    // surface (a dimmed placeholder, say), then the page's, then a plain
    // near-black or near-white.
    const lum = c => {
      const ch = v => {
        const s = v / 255
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
      }
      return 0.2126 * ch(c.r) + 0.7152 * ch(c.g) + 0.0722 * ch(c.b)
    }
    const contrast = c => {
      const [a, b] = [lum(c), lum(bg)].sort((x, y) => y - x)
      return (a + 0.05) / (b + 0.05)
    }
    const input = composer.querySelector('[contenteditable="true"]') || composer
    const text =
      [rgbOf(getComputedStyle(input).color), rgbOf(getComputedStyle(document.body).color)].find(c => c && contrast(c) >= 7) ||
      (dark ? { r: 240, g: 238, b: 230 } : { r: 20, g: 20, b: 19 })
    const key = `${bg.r},${bg.g},${bg.b}|${text.r},${text.g},${text.b}|${dark}`
    if (key === themeKey) return
    themeKey = key
    const html = document.documentElement
    html.style.setProperty('--um-page-bg', `rgb(${bg.r}, ${bg.g}, ${bg.b})`)
    html.style.setProperty('--um-page-text', `rgb(${text.r}, ${text.g}, ${text.b})`)
    html.dataset.umTheme = dark ? 'dark' : 'light'
  }

  /**
   * Where the gauge is drawn now: the chosen Position, except that Left or
   * Right falls back to Above while the chat area has no room for a panel
   * beside the message box, rather than covering it.
   */
  let placement = settings.position

  const effectivePlacement = composer => {
    const chosen = settings.position
    if ((chosen !== 'left' && chosen !== 'right') || !composer) return chosen
    const fits = settings.isMinimized
      ? sideRoom(composer, chosen, SLIM_GAP) >= SIDE_MIN_WIDTH
      : sideRoom(composer, chosen) >= SIDE_MIN_CARD
    return fits ? chosen : 'above'
  }

  /** The room beside the message box, inside the chat area, for a Left or Right panel, keeping `gap` from the message box. */
  const sideRoom = (composer, side, gap = GAP) => {
    const box = composer.getBoundingClientRect()
    const area = chatArea(document.documentElement.clientWidth)
    return side === 'right' ? area.right - EDGE - (box.right + gap) : box.left - gap - (area.left + EDGE)
  }

  /** Top, Left, Right, Floating and the circle sit over the page; Above and Below sit in its flow. */
  const isFloating = () => ['top', 'left', 'right', 'float', 'dot'].includes(placement)

  /** Where the gauge goes now: the circle when it is that small, else its position. */
  const currentPlacement = composer => (settings.isDot ? 'dot' : effectivePlacement(composer))

  /**
   * The classes that lay the gauge out for its position: `um-stack` stacks
   * the tiles (side panels and the floating window), `um-side` adds the
   * vertical bar of the side panels, `um-floatwin` the floating window.
   */
  const positionClass = () => {
    const side = placement === 'left' || placement === 'right'
    const win = placement === 'float'
    if (placement === 'dot') return 'um-pos-dot um-float um-dotmode'
    return `um-pos-${placement}${isFloating() ? ' um-float' : ''}${side || win ? ' um-stack' : ''}${
      side ? ' um-side' : ''
    }${win ? ' um-floatwin' : ''}`
  }

  /** The bottom of claude.ai's chat title bar, which floating positions stay below. */
  const headerBottom = () => {
    const header = document.querySelector('[data-testid="chat-header"]') || document.querySelector('header')
    return header ? Math.max(0, header.getBoundingClientRect().bottom) : 0
  }

  /** Whether the gauge is where its position says, so a redraw can be skipped. */
  const isPlaced = (root, composer) => {
    if (!root || !composer) return false
    if (placement === 'above') return root.nextElementSibling === composer
    if (placement === 'below') return composer.nextElementSibling === root
    return root.parentElement === document.body
  }

  const SIDE_WIDTH = 264
  /** Minimized, a side panel is a slim column: + on top, the bar below. */
  const SIDE_MIN_WIDTH = 36
  /** The narrowest a side panel shrinks to before it overlaps the conversation instead. */
  const SIDE_MIN_CARD = 176
  /** The floating window's width, open and minimized. */
  const FLOAT_WIDTH = 288
  const FLOAT_MIN_WIDTH = 220
  const GAP = 16
  /** The slim side bar may sit this close to the message box, so it fits where space is tight (a zoomed page). */
  const SLIM_GAP = 4
  const EDGE = 8

  const DOT_SIZE = 24

  /**
   * claude.ai's model picker inside the message box: by its test id when it
   * has one, else the short button naming a model.
   */
  const modelPicker = composer => {
    const tagged = composer.querySelector('[data-testid*="model-selector" i], [data-testid*="model-picker" i]')
    if (tagged) return tagged
    return (
      [...composer.querySelectorAll('button')].find(b => {
        const t = (b.textContent || '').trim()
        return t.length > 0 && t.length < 40 && /\b(opus|sonnet|haiku|fable|claude)\b/i.test(t)
      }) || null
    )
  }

  /**
   * The circle sits just left of the model picker, centered on it. Without
   * one it sits beside the message box's bottom right corner (outside it when
   * there's room, else just below it). Its pop-up opens upward, toward the
   * side with room.
   */
  const dotSpot = (composer, box, vw, vh) => {
    const picker = modelPicker(composer)
    const area = chatArea(vw)
    let x
    let y
    if (picker && picker.getBoundingClientRect().width > 0) {
      const r = picker.getBoundingClientRect()
      x = r.left - 8 - DOT_SIZE
      y = r.top + r.height / 2 - DOT_SIZE / 2
    } else if (box.right + 10 + DOT_SIZE <= area.right - EDGE) {
      x = box.right + 10
      y = box.bottom - DOT_SIZE - 10
    } else {
      x = box.right - DOT_SIZE
      y = box.bottom + 6
    }
    return { x: UM.clamp(x, EDGE, vw - DOT_SIZE - EDGE), y: UM.clamp(y, EDGE, vh - DOT_SIZE - 4) }
  }

  const placeDot = (root, composer, box, vw, vh) => {
    const { x, y } = dotSpot(composer, box, vw, vh)
    Object.assign(root.style, { left: `${Math.round(x)}px`, top: `${Math.round(y)}px`, width: '', bottom: '', maxHeight: '' })
    root.classList.toggle('um-pop-left', x < 300)
    root.classList.toggle('um-pop-below', y < 260)
  }

  /**
   * Places a floating gauge: Top across the chat column just below its
   * title; Left or Right beside the message box, bottoms aligned, never
   * taller than the room below the title (it scrolls inside instead);
   * Floating wherever it was dragged, kept inside the window; the circle by
   * the model picker.
   */
  const placeFloating = composer => {
    const root = document.getElementById(ROOT_ID)
    if (!root || !composer || !isFloating()) return
    const box = composer.getBoundingClientRect()
    if (placement === 'dot') {
      placeDot(root, composer, box, document.documentElement.clientWidth, document.documentElement.clientHeight)
      return
    }
    const vw = document.documentElement.clientWidth
    const vh = document.documentElement.clientHeight
    const top = headerBottom() + EDGE
    const style = root.style
    style.maxHeight = ''

    if (placement === 'top') {
      style.left = `${Math.round(box.left)}px`
      style.width = `${Math.round(box.width)}px`
      style.top = `${Math.round(top)}px`
      style.bottom = ''
      return
    }

    if (placement === 'float') {
      const width = settings.isMinimized ? FLOAT_MIN_WIDTH : FLOAT_WIDTH
      style.width = `${width}px`
      style.bottom = ''
      style.maxHeight = `${Math.max(120, vh - 2 * EDGE)}px`
      const height = root.offsetHeight
      // Until it has been dragged, it starts just above the message box's right end.
      const x = settings.floatX ?? box.right - width
      const y = settings.floatY ?? box.top - height - GAP
      style.left = `${Math.round(UM.clamp(x, EDGE, Math.max(EDGE, vw - width - EDGE)))}px`
      style.top = `${Math.round(UM.clamp(y, EDGE, Math.max(EDGE, vh - height - EDGE)))}px`
      return
    }

    // Left and Right: the panel spans the chat area's full height, from just
    // below the title to the bottom of the message box, so its bar runs the
    // whole length. Its bar always sits against the chat area's outer edge,
    // open or minimized, so it never moves; open, the panel fills the room
    // from that edge to the message box, with the tiles card at the message
    // box's side, nearest the conversation. It never reaches over claude.ai's
    // sidebar (when there is no room at all, the gauge goes above instead).
    const area = chatArea(vw)
    const room =
      placement === 'right' ? area.right - EDGE - (box.right + GAP) : box.left - GAP - (area.left + EDGE)
    const width = settings.isMinimized ? SIDE_MIN_WIDTH : Math.max(room, SIDE_MIN_CARD)
    style.width = `${Math.round(width)}px`
    // Open, the panel fills the room; minimized, the slim column sits at the
    // bar's chosen snap: against the area's edge, or next to the message box
    // (at the edge instead when there is too little room to sit apart).
    const atEdge =
      !settings.isMinimized || settings.sideSnap === 'edge' || sideRoom(composer, placement) < SIDE_MIN_WIDTH
    const left =
      placement === 'right'
        ? atEdge
          ? area.right - EDGE - width
          : box.right + GAP
        : atEdge
          ? area.left + EDGE
          : box.left - GAP - width
    const bottom = Math.max(GAP, vh - box.bottom)
    style.left = `${Math.round(left)}px`
    style.top = `${Math.round(top)}px`
    style.bottom = `${Math.round(bottom)}px`
  }

  /**
   * The chat area's left and right edges, beside claude.ai's sidebar (and an
   * open side panel such as an artifact, if any). claude.ai's chat title bar
   * spans it exactly when there is one; pages without it (a new chat, for
   * one) are measured by what stands at the window's edges: a tall panel
   * hugging the left or right edge marks where the chat area ends. This
   * reads only the page's layout, so it keeps working if claude.ai renames
   * things.
   */
  const chatArea = vw => {
    const vh = document.documentElement.clientHeight
    let left = 0
    let right = vw
    const header = document.querySelector('[data-testid="chat-header"]')
    const h = header && header.getBoundingClientRect()
    if (h && h.width > 0) {
      left = Math.max(0, h.left)
      right = Math.min(vw, h.right)
    }
    const isPanel = (r, maxWidth) => r.height >= vh * 0.6 && r.width >= 40 && r.width <= maxWidth
    for (const y of [vh * 0.5, vh * 0.8]) {
      for (const e of document.elementsFromPoint(6, y)) {
        if (e.closest('#' + ROOT_ID)) continue
        const r = e.getBoundingClientRect()
        if (r.left <= 2 && isPanel(r, Math.min(480, vw * 0.45))) left = Math.max(left, r.right)
      }
      for (const e of document.elementsFromPoint(vw - 6, y)) {
        if (e.closest('#' + ROOT_ID)) continue
        const r = e.getBoundingClientRect()
        if (r.right >= vw - 2 && isPanel(r, vw * 0.6)) right = Math.min(right, r.left)
      }
    }
    return right - left >= 200 ? { left, right } : { left: 0, right: vw }
  }

  /**
   * The floating window's title strip: drag it to move the window or dock it
   * (like the rest of the gauge), or focus it and use the arrow keys (Shift for bigger
   * steps). Where it ends up is saved.
   */
  const dragHandle = () => {
    const moveTo = (x, y) => save({ floatX: Math.round(x), floatY: Math.round(y) })
    const onkeydown = ev => {
      const step = ev.shiftKey ? 40 : 10
      const delta = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[ev.key]
      if (!delta) return
      ev.preventDefault()
      const rect = document.getElementById(ROOT_ID).getBoundingClientRect()
      moveTo(rect.left + delta[0], rect.top + delta[1])
      focusLater('.um-drag')
    }
    return el(
      'div',
      {
        class: 'um-drag',
        tabindex: 0,
        role: 'button',
        title: 'Drag to move',
        'aria-label': 'Move the usage gauge: drag it, or use the arrow keys',
        onkeydown,
      },
      el('span', { class: 'um-grip', 'aria-hidden': 'true' }, '⠿'),
      el('span', { class: 'um-drag-title' }, 'Usage gauge'),
    )
  }

  // ---- drag to dock ----------------------------------------------------------
  //
  // Drag any bar (or the floating window's title strip) and the gauge lifts
  // into a small floating card that follows the pointer. Every place it can
  // dock shows as a faint outline; near one, it lights up, and releasing
  // there docks the gauge with a glide into place. Released anywhere else it
  // floats where it was dropped. Alt while dragging (or the "Snap to
  // positions when dragging" setting off) keeps it floating; Esc cancels.

  /** The drag under way, or null. While set, the page's redraws wait. */
  let dock = null
  /** Set by a drop: the next drawing of the gauge plays its settle-in animation. */
  let justDocked = false

  const DOCK_SNAP_DISTANCE = 64
  const GHOST_WIDTH = 240
  const BAND = 34

  const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

  /**
   * Where the gauge could dock now, each a screen rectangle with its
   * position, Left/Right spot and label, measured from the live page.
   */
  const dockZones = composer => {
    const box = composer.getBoundingClientRect()
    const vw = document.documentElement.clientWidth
    const vh = document.documentElement.clientHeight
    const area = chatArea(vw)
    const top = headerBottom() + EDGE
    const zones = [
      { pos: 'top', label: 'Top', left: box.left, top, width: box.width, height: BAND },
      { pos: 'above', label: 'Above', left: box.left, top: box.top - EDGE - BAND, width: box.width, height: BAND },
      {
        pos: 'below',
        label: 'Below',
        left: box.left,
        top: Math.min(box.bottom + EDGE, vh - BAND - 4),
        width: box.width,
        height: BAND,
      },
    ]
    const sideHeight = Math.max(80, box.bottom - top)
    // A side offers its spots wherever the slim side bar fits (close to the
    // message box if need be, as on a zoomed page). If the open gauge has no
    // room for its panel there, the spot is marked "thin bar" and dropping
    // on it docks the gauge as the slim bar. When the two spots would nearly
    // touch, it offers just the edge.
    const slim = s => !settings.isMinimized && sideRoom(composer, s) < SIDE_MIN_CARD
    const side = (pos, snap, x, note) => ({
      pos,
      snap,
      slim: slim(pos),
      label: `${pos === 'left' ? 'Left' : 'Right'}`,
      note: slim(pos) ? `${note} · thin bar` : note,
      left: x,
      top,
      width: SIDE_MIN_WIDTH,
      height: sideHeight,
    })
    const leftEdge = area.left + EDGE
    const leftNear = box.left - GAP - SIDE_MIN_WIDTH
    const rightNear = box.right + GAP
    const rightEdge = area.right - EDGE - SIDE_MIN_WIDTH
    if (sideRoom(composer, 'left', SLIM_GAP) >= SIDE_MIN_WIDTH) {
      zones.push(side('left', 'edge', leftEdge, 'at the edge'))
      if (leftNear - leftEdge > SIDE_MIN_WIDTH + 12) zones.push(side('left', 'near', leftNear, 'next to the chat'))
    }
    if (sideRoom(composer, 'right', SLIM_GAP) >= SIDE_MIN_WIDTH) {
      zones.push(side('right', 'edge', rightEdge, 'at the edge'))
      if (rightEdge - rightNear > SIDE_MIN_WIDTH + 12) zones.push(side('right', 'near', rightNear, 'next to the chat'))
    }
    return zones
  }

  /** How far a point is from a rectangle; 0 inside it. */
  const distanceTo = (x, y, z) =>
    Math.hypot(Math.max(z.left - x, 0, x - (z.left + z.width)), Math.max(z.top - y, 0, y - (z.top + z.height)))

  const zoneName = z => (z.note ? `${z.label} · ${z.note}` : z.label)

  /**
   * Pointer down on a bar or the title strip: nothing happens until it moves
   * a few pixels, so a click stays a click (focus, tooltip, keyboard).
   */
  const dockDragStart = ev => {
    if (ev.button !== 0 || dock) return
    const source = ev.currentTarget
    const pointerId = ev.pointerId
    const startX = ev.clientX
    const startY = ev.clientY
    let started = false
    let last = { x: startX, y: startY, alt: ev.altKey }
    try {
      source.setPointerCapture(pointerId)
    } catch {}

    // Every way a drag can end is covered, so it can never get stuck: the
    // release is heard on the whole window (not just the gauge, which may
    // lose its hold on the pointer), a move with no button down counts as a
    // release that went unheard (let go outside the window), and leaving the
    // tab or window, or Esc, puts the gauge back where it was.
    const ours = e => e.pointerId === undefined || e.pointerId === pointerId
    const move = e => {
      if (!ours(e)) return
      if (e.buttons === 0 && e.pointerType === 'mouse') return up(e)
      last = { x: e.clientX, y: e.clientY, alt: e.altKey }
      if (!started) {
        if (Math.hypot(e.clientX - startX, e.clientY - startY) < 6) return
        started = dockBegin(e)
        if (!started) return finish()
      }
      dockMove(last)
    }
    const key = e => {
      if (!started) return
      if (e.key === 'Escape') {
        e.preventDefault()
        cancel()
      } else if (e.key === 'Alt') {
        e.preventDefault()
        last = { ...last, alt: e.type === 'keydown' }
        dockMove(last)
      }
    }
    const up = e => {
      if (e && !ours(e)) return
      finish()
      if (started) dockEnd(e && e.type === 'pointercancel')
    }
    const cancel = () => {
      finish()
      if (started) dockEnd(true)
    }
    const onHidden = () => {
      if (document.hidden) cancel()
    }
    const finish = () => {
      window.removeEventListener('pointermove', move, true)
      window.removeEventListener('pointerup', up, true)
      window.removeEventListener('pointercancel', up, true)
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('keyup', key, true)
      window.removeEventListener('blur', cancel)
      document.removeEventListener('visibilitychange', onHidden)
      try {
        if (source.hasPointerCapture?.(pointerId)) source.releasePointerCapture(pointerId)
      } catch {}
    }
    window.addEventListener('pointermove', move, true)
    window.addEventListener('pointerup', up, true)
    window.addEventListener('pointercancel', up, true)
    window.addEventListener('keydown', key, true)
    window.addEventListener('keyup', key, true)
    window.addEventListener('blur', cancel)
    document.addEventListener('visibilitychange', onHidden)
  }

  /** Lifts the gauge: hides it in place, shows the card and the zones. */
  const dockBegin = e => {
    const root = document.getElementById(ROOT_ID)
    const composer = findComposer()
    if (!root || !composer) return false
    const from = root.getBoundingClientRect()
    const { pct, detail } = barReading()
    const used = UM.clamp(pct, 0, 100)
    const shown = settings.barFill === 'remaining' ? 100 - used : used

    // The card: a small floating gauge (title strip and bar), held where the
    // pointer took hold of it.
    const ghost = el(
      'div',
      { class: 'um-dock-ghost', 'aria-hidden': 'true' },
      el('div', { class: 'um-dock-ghost-title' }, el('span', { class: 'um-dock-grip' }, '⠿'), 'Usage gauge'),
      el(
        'div',
        { class: 'um-dock-ghost-bar' },
        el('div', { class: 'um-dock-ghost-fill', style: { width: `${shown}%`, background: UM.blendColor(used, settings) } }),
      ),
      el('div', { class: 'um-dock-hint' }),
    )
    const layer = el('div', { class: 'um-dock-layer', 'aria-hidden': 'true' })
    const zones = settings.dragSnap ? dockZones(composer) : []
    for (const z of zones) {
      z.node = el('div', {
        class: `um-dock-zone ${z.width < z.height ? 'um-dock-zone-v' : 'um-dock-zone-h'}`,
        // Its name, unseen (the card's hint names the one in reach); for tests and screenshots.
        'data-name': zoneName(z),
        style: { left: `${z.left}px`, top: `${z.top}px`, width: `${z.width}px`, height: `${z.height}px` },
      })
      layer.append(z.node)
    }
    document.body.append(layer, ghost)

    // Where in the card the pointer holds it: as far in as it held the gauge, within reason.
    const grabX = UM.clamp(e.clientX - from.left, 24, GHOST_WIDTH - 24)
    dock = { root, ghost, layer, zones, target: null, grabX, grabY: 18, live: detail }
    root.classList.add('um-lifted')
    document.documentElement.classList.add('um-dock-grabbing')
    requestAnimationFrame(() => {
      layer.classList.add('um-dock-shown')
      ghost.classList.add('um-dock-lifted')
    })
    return true
  }

  /** Follows the pointer; lights the nearest zone in reach unless snapping is off. */
  const dockMove = ({ x, y, alt }) => {
    if (!dock) return
    const vw = document.documentElement.clientWidth
    const vh = document.documentElement.clientHeight
    const left = UM.clamp(x - dock.grabX, EDGE, vw - GHOST_WIDTH - EDGE)
    const top = UM.clamp(y - dock.grabY, EDGE, vh - 60 - EDGE)
    dock.ghost.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)`
    dock.pos = { left, top }

    const free = alt || !settings.dragSnap
    let target = null
    if (!free) {
      let best = DOCK_SNAP_DISTANCE
      for (const z of dock.zones) {
        const d = distanceTo(x, y, z)
        if (d < best) {
          best = d
          target = z
        }
      }
    }
    if (target !== dock.target) {
      if (dock.target) dock.target.node.classList.remove('um-dock-active')
      if (target) target.node.classList.add('um-dock-active')
      dock.target = target
    }
    dock.layer.classList.toggle('um-dock-free', free)
    dock.ghost.classList.toggle('um-dock-over', Boolean(target))
    dock.ghost.querySelector('.um-dock-hint').textContent = target
      ? `Release to dock: ${zoneName(target)}`
      : free
        ? 'Release to keep it floating here'
        : settings.dragSnap
          ? 'Release to float here · hold Alt to skip snapping'
          : 'Release to float here'
  }

  /**
   * Ends the drag: cancelled, the card glides back to where the gauge was;
   * over a zone, it glides into the zone and the gauge docks there;
   * anywhere else, the gauge becomes a floating window where the card is.
   */
  const dockEnd = cancelled => {
    if (!dock) return
    const { root, ghost, layer, target } = dock
    const pos = dock.pos || { left: 0, top: 0 }
    dock = null
    layer.classList.remove('um-dock-shown')
    const quick = reducedMotion()
    document.documentElement.classList.remove('um-dock-grabbing')
    // Marked as ending, so the sweep in render() leaves them to finish their
    // animation; cleanup is safe to run more than once.
    ghost.dataset.ending = '1'
    layer.dataset.ending = '1'
    const cleanup = () => {
      ghost.remove()
      layer.remove()
    }

    if (cancelled) {
      try {
        const r = root.getBoundingClientRect()
        ghost.classList.add('um-dock-settling')
        ghost.style.transform = `translate3d(${Math.round(r.left)}px, ${Math.round(r.top)}px, 0)`
      } catch {}
      setTimeout(() => {
        try {
          root.classList.remove('um-lifted')
        } finally {
          cleanup()
          // claude.ai may have redrawn the page during the drag.
          render()
        }
      }, quick ? 0 : 220)
      return
    }

    if (target) {
      // Glide into the zone, taking its shape, then dock.
      ghost.classList.add('um-dock-settling', 'um-dock-into')
      ghost.style.transform = `translate3d(${Math.round(target.left)}px, ${Math.round(target.top)}px, 0)`
      ghost.style.width = `${Math.round(target.width)}px`
      ghost.style.height = `${Math.round(target.height)}px`
      setTimeout(() => {
        try {
          justDocked = true
          liveMessage = `Usage gauge docked: ${zoneName(target)}.`
          // A "thin bar" side spot docks the open gauge as the slim side bar.
          save({ position: target.pos, ...(target.snap ? { sideSnap: target.snap } : {}), ...(target.slim ? { isMinimized: true } : {}) })
        } finally {
          requestAnimationFrame(cleanup)
          // A background tab may never draw that frame.
          setTimeout(cleanup, 400)
        }
      }, quick ? 0 : 260)
      return
    }

    // No zone: float where it was dropped.
    ghost.classList.add('um-dock-fading')
    setTimeout(cleanup, quick ? 0 : 180)
    justDocked = true
    liveMessage = 'Usage gauge is now a floating window.'
    save({ position: 'float', floatX: Math.round(pos.left), floatY: Math.round(pos.top) })
  }

  // ---- placement guide ------------------------------------------------------
  // Shown once, the first time the gauge appears: every spot it can dock to,
  // outlined and named (the current one marked), with a card explaining how
  // to move it. Any click or Esc closes it; a press on the gauge closes it and
  // starts a drag, so it can be tried straight away.

  let guide = null
  let guideTimer = null
  const GUIDE_DELAY = 900

  const scheduleGuide = () => {
    if (settings.guideSeen || guide || guideTimer) return
    guideTimer = setTimeout(() => {
      guideTimer = null
      showGuide()
    }, GUIDE_DELAY)
  }

  const isCurrentZone = z =>
    z.pos === placement && (!z.snap || z.snap === settings.sideSnap)

  /**
   * Draws (or redraws, after a resize) the guide: every other spot outlined
   * and named, and a spotlight cut out of the scrim around the gauge where it
   * is now. The spotlight goes first, so the other spots sit above its shade.
   */
  const layoutGuide = () => {
    const composer = findComposer()
    const root = document.getElementById(ROOT_ID)
    if (!guide || !composer || !root) return
    const box = (z, extra, label, delay) =>
      el(
        'div',
        {
          class: `um-dock-zone um-guide-zone ${z.width < z.height ? 'um-dock-zone-v' : 'um-dock-zone-h'} ${extra}`,
          style: {
            left: `${Math.round(z.left)}px`,
            top: `${Math.round(z.top)}px`,
            width: `${Math.round(z.width)}px`,
            height: `${Math.round(z.height)}px`,
            animationDelay: `${delay}ms`,
          },
        },
        el('span', { class: 'um-guide-label' }, label),
      )
    const r = root.getBoundingClientRect()
    const pad = 5
    const here = { left: r.left - pad, top: r.top - pad, width: r.width + pad * 2, height: r.height + pad * 2 }
    const current = dockZones(composer).find(isCurrentZone)
    const name = current ? zoneName(current) : UM.POSITIONS[placement] || 'Here'
    // Spots the gauge itself covers (an open side panel spans both of its side's
    // spots) are left out, so nothing is drawn over it.
    const overlaps = (a, b) =>
      a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height
    const others = dockZones(composer).filter(z => !isCurrentZone(z) && !overlaps(z, here))
    const vw = document.documentElement.clientWidth
    const vh = document.documentElement.clientHeight
    // The smallest size: a ring where the circle would sit by the model
    // picker, named, appearing last.
    const spot = dotSpot(composer, composer.getBoundingClientRect(), vw, vh)
    const ringPad = 4
    const circle = {
      left: spot.x - ringPad,
      top: spot.y - ringPad,
      width: DOT_SIZE + ringPad * 2,
      height: DOT_SIZE + ringPad * 2,
    }
    guide.spots.replaceChildren(
      box(here, 'um-guide-current', `${name} · now`, 60),
      ...others.map((z, i) => box(z, '', zoneName(z), 160 + i * 70)),
      ...(overlaps(circle, here) ? [] : [box(circle, 'um-guide-dot', 'Circle · shrink with −', 160 + others.length * 70)]),
    )
    const area = chatArea(vw)
    guide.card.style.left = `${Math.round((area.left + area.right) / 2)}px`

    // Keep the spotlight's name, and the circle's, on screen.
    for (const tag of guide.spots.querySelectorAll('.um-guide-current .um-guide-label, .um-guide-dot .um-guide-label')) {
      const t = tag.getBoundingClientRect()
      const nudge = t.right > vw - EDGE ? vw - EDGE - t.right : t.left < EDGE ? EDGE - t.left : 0
      tag.style.marginLeft = `${Math.round(nudge)}px`
    }

    // The card never hides the gauge: if they meet, it moves above or below it,
    // whichever has more room.
    guide.card.style.top = ''
    const c = guide.card.getBoundingClientRect()
    if (overlaps(here, { left: c.left, top: c.top, width: c.width, height: c.height })) {
      const roomAbove = here.top
      const roomBelow = vh - (here.top + here.height)
      const half = c.height / 2
      const y = roomAbove >= roomBelow ? here.top - 18 - half : here.top + here.height + 18 + half
      guide.card.style.top = `${Math.round(UM.clamp(y, EDGE + half, vh - EDGE - half))}px`
    }
  }

  const showGuide = () => {
    if (settings.guideSeen || guide || dock) return
    const root = document.getElementById(ROOT_ID)
    if (!root || !findComposer()) return

    const close = () => closeGuide()
    const card = el(
      'div',
      { class: 'um-guide-card', role: 'dialog', 'aria-labelledby': 'um-guide-title', 'aria-describedby': 'um-guide-text' },
      el('div', { class: 'um-guide-kicker' }, 'Usage Gauge'),
      el('h2', { class: 'um-guide-title', id: 'um-guide-title' }, 'Put the gauge anywhere'),
      el(
        'p',
        { class: 'um-guide-text', id: 'um-guide-text' },
        'Drag the gauge from anywhere on it to one of the outlined spots to dock it there, or drop it anywhere else to keep it floating.',
      ),
      el(
        'ul',
        { class: 'um-guide-tips' },
        el('li', {}, el('kbd', {}, 'Alt'), ' while dragging keeps it floating'),
        el('li', {}, el('kbd', {}, '+'), ' and ', el('kbd', {}, '−'), ' change its size, down to a circle by the model picker'),
        el('li', {}, 'Every option is in the add-on’s settings'),
      ),
      el('button', { type: 'button', class: 'um-guide-ok', onclick: close }, 'Got it'),
    )
    const spots = el('div', { class: 'um-guide-spots', 'aria-hidden': 'true' })
    const layer = el('div', { class: 'um-guide' }, spots, card)

    // Any press outside the card closes the guide; on the bar it also goes
    // on to start a drag (the guide never blocks the page).
    const onDown = e => {
      if (!card.contains(e.target)) closeGuide()
    }
    const onKey = e => {
      if (e.key === 'Escape') {
        e.preventDefault()
        closeGuide()
      }
    }
    const onResize = () => layoutGuide()
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('resize', onResize)

    guide = { layer, spots, card, root, off: () => {
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('resize', onResize)
    } }
    document.body.append(layer)
    layoutGuide()
    root.classList.add('um-guide-target')
    requestAnimationFrame(() => layer.classList.add('um-guide-shown'))
  }

  const closeGuide = () => {
    if (!guide) return
    const { layer, root, off } = guide
    guide = null
    off()
    // Saved without redrawing the gauge, so a press on the gauge that closed
    // the guide still carries on into a drag.
    settings = UM.normalizeSettings({ ...settings, guideSeen: true })
    UM.saveSettings(settings)
    document.getElementById(ROOT_ID)?.classList.remove('um-guide-target')
    root.classList.remove('um-guide-target')
    layer.classList.remove('um-guide-shown')
    layer.classList.add('um-guide-out')
    setTimeout(() => layer.remove(), reducedMotion() ? 0 : 240)
  }

  /**
   * The whole gauge is the grab area: pressing anywhere on it and moving
   * lifts it into the drag card (dockDragStart waits for a few pixels of
   * movement, so plain clicks are untouched). Presses on its controls
   * (buttons, links, fields) stay with them, and Arrange mode keeps its own
   * clicks. The floating window's title strip is a control but drags too.
   */
  const NO_DRAG = 'button, a, input, select, textarea, [contenteditable], [role="button"]:not(.um-drag)'
  const onGaugePointerDown = ev => {
    if (ev.button !== 0 || dock || arrange.isOn || settings.isDot) return
    if (ev.target.closest(NO_DRAG)) return
    dockDragStart(ev)
  }

  const render = () => {
    if (dock) return
    // Never leave a drag behind: sweep away any card or outline that isn't
    // part of a drag still finishing (render runs at least every 30 seconds).
    for (const n of document.querySelectorAll('.um-dock-ghost:not([data-ending]), .um-dock-layer:not([data-ending])')) n.remove()
    document.documentElement.classList.remove('um-dock-grabbing')
    try {
      syncTheme()
    } catch {}
    try {
      const composer = findComposer()
      const old = document.getElementById(ROOT_ID)
      if (!composer || !composer.parentElement) {
        if (old) old.remove()
        return
      }
      const hadFocus = old && old.contains(document.activeElement)
      placement = currentPlacement(composer)
      const next = build()
      next.addEventListener('pointerdown', onGaugePointerDown)
      if (arrange.isOn) next.classList.add('um-arranging')
      next.className += ` ${positionClass()}`
      if (justDocked) {
        // Just dropped: settle into place.
        next.classList.add('um-dock-in')
        justDocked = false
      }
      if (guide) next.classList.add('um-guide-target')
      if (old && old.parentElement) old.replaceWith(next)
      if (!isPlaced(next, composer)) {
        if (placement === 'above') composer.parentElement.insertBefore(next, composer)
        else if (placement === 'below') composer.parentElement.insertBefore(next, composer.nextSibling)
        else document.body.append(next)
      }
      placeFloating(composer)
      if (!settings.guideSeen && !settings.isDot) scheduleGuide()
      if (hadFocus && !next.contains(document.activeElement)) focusLater('button')
      liveMessage = ''
    } catch {
      // Never let the meter break claude.ai's own page.
    }
  }

  // ---- lifecycle -----------------------------------------------------------

  let lastPath = location.pathname
  const onNavigate = () => {
    if (location.pathname === lastPath) return
    lastPath = location.pathname
    chat = null
    refreshChat()
  }

  const start = async () => {
    settings = await UM.loadSettings()
    render()

    // Follow claude.ai's theme as it changes: its markers on <html> and
    // <body>, and the system's light or dark setting. Measured at once and
    // again a moment later, in case the page fades between themes.
    const themeChanged = () => {
      syncTheme()
      setTimeout(syncTheme, 400)
    }
    const markers = ['class', 'data-mode', 'data-theme', 'data-color-mode']
    new MutationObserver(themeChanged).observe(document.documentElement, { attributes: true, attributeFilter: markers })
    new MutationObserver(themeChanged).observe(document.body, { attributes: true, attributeFilter: markers })
    window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', themeChanged)

    await refreshUsage()
    refreshChat()
    let lastCheck = Date.now()

    // One check per chosen interval (Check rate setting), and none while the
    // tab is in the background: a hidden tab catches up when it is shown.
    const check = () => {
      lastCheck = Date.now()
      refreshUsage()
      refreshChat()
    }
    const due = () => Date.now() - lastCheck >= settings.checkMinutes * 60_000
    setInterval(() => {
      if (!document.hidden && due()) check()
      else render() // keeps the reset countdowns current
    }, 30_000)
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && due()) check()
    })

    // claude.ai is a single-page app: follow route changes, and put the meter
    // back whenever claude.ai redraws the message box.
    let pending = false
    new MutationObserver(() => {
      if (pending) return
      pending = true
      requestAnimationFrame(() => {
        pending = false
        if (dock) return
        onNavigate()
        const composer = findComposer()
        const root = document.getElementById(ROOT_ID)
        if (composer && (!isPlaced(root, composer) || currentPlacement(composer) !== placement)) render()
        else if (!composer && root) root.remove()
        else placeFloating(composer)
      })
    }).observe(document.body, { childList: true, subtree: true })

    // A floating gauge follows the message box as the window changes size, and
    // a side panel moves above the message box (or back) as room comes and goes.
    window.addEventListener('resize', () => {
      const composer = findComposer()
      if (composer && currentPlacement(composer) !== placement) render()
      else placeFloating(composer)
    })

    // Refresh soon after a message is sent.
    document.addEventListener(
      'keydown',
      ev => {
        if (ev.key === 'Enter' && !ev.shiftKey && ev.target instanceof Element && ev.target.closest('[contenteditable="true"]')) {
          setTimeout(() => {
            refreshChat()
            refreshUsage()
          }, 8_000)
        }
      },
      true,
    )

    api.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.settings) {
        const next = UM.normalizeSettings(changes.settings.newValue)
        // Skip changes this tab already has (its own saves), so a save in the
        // middle of a gesture doesn't redraw the gauge under the pointer.
        if (JSON.stringify(next) === JSON.stringify(settings)) return
        settings = next
        render()
      }
    })
  }

  start()
})()
