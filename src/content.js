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
    // A side panel's bar can be dragged (or moved with ←/→) between its two
    // snaps; its tooltip opens on the side with room.
    const side = vertical ? sideBarControls() : null
    return el(
      'div',
      {
        class: `um-bar-wrap${vertical ? ` um-vertical ${side.tipClass}` : ''}`,
        ...(side ? { onpointerdown: side.onpointerdown } : {}),
      },
      el(
        'div',
        {
          class: 'um-bar',
          style: vertical ? { width: `${thickness}px` } : { height: `${thickness}px` },
          role: 'progressbar',
          tabindex: 0,
          'aria-label': vertical ? `${label}. Drag sideways or use the arrow keys to move the bar.` : label,
          'aria-valuetext': detail,
          'aria-valuemin': 0,
          'aria-valuemax': 100,
          'aria-valuenow': Math.round(shown),
          ...(vertical ? { 'aria-orientation': 'vertical', onkeydown: side.onkeydown } : {}),
        },
        el('div', { class: 'um-bar-fill', style: fill }),
      ),
      el('div', { class: 'um-tip', 'aria-hidden': 'true' }, vertical ? `${detail} · drag to move` : detail),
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
   * Dragging a side panel's bar: it follows the pointer sideways, then snaps
   * to whichever spot is nearer, the chat area's edge or next to the
   * conversation. A movement of a few pixels is a click, not a drag. With the
   * bar focused, ← and → move it to the snap on that side.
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

    const onpointerdown = ev => {
      if (ev.button !== 0) return
      const wrap = ev.currentTarget
      const root = document.getElementById(ROOT_ID)
      const composer = findComposer()
      if (!root || !composer) return
      const box = composer.getBoundingClientRect()
      const area = chatArea(document.documentElement.clientWidth)
      // The bar's two snaps, as screen x positions of its center.
      const edgeX = placement === 'left' ? area.left + EDGE + SIDE_MIN_WIDTH / 2 : area.right - EDGE - SIDE_MIN_WIDTH / 2
      const nearX = placement === 'left' ? box.left - GAP - SIDE_MIN_WIDTH / 2 : box.right + GAP + SIDE_MIN_WIDTH / 2
      const startX = ev.clientX
      const lo = Math.min(edgeX, nearX)
      const hi = Math.max(edgeX, nearX)
      // Minimized, the whole slim column moves; open, just the bar within the panel.
      const moving = settings.isMinimized ? root : wrap
      let dragging = false
      wrap.setPointerCapture(ev.pointerId)
      const move = e => {
        const dx = e.clientX - startX
        if (!dragging && Math.abs(dx) < 5) return
        if (!dragging) {
          dragging = true
          root.classList.add('um-dragging')
        }
        const rect = wrap.getBoundingClientRect()
        const center = rect.left + rect.width / 2 - (parseFloat(moving.dataset.dx) || 0)
        const limited = UM.clamp(center + dx, lo, hi) - center
        moving.dataset.dx = String(limited)
        moving.style.transform = `translateX(${limited}px)`
      }
      const up = e => {
        wrap.removeEventListener('pointermove', move)
        wrap.removeEventListener('pointerup', up)
        wrap.removeEventListener('pointercancel', up)
        root.classList.remove('um-dragging')
        moving.style.transform = ''
        delete moving.dataset.dx
        if (!dragging) return
        const x = UM.clamp(e.clientX, lo, hi)
        snapTo(Math.abs(x - edgeX) <= Math.abs(x - nearX) ? 'edge' : 'near')
      }
      wrap.addEventListener('pointermove', move)
      wrap.addEventListener('pointerup', up)
      wrap.addEventListener('pointercancel', up)
    }

    const onkeydown = ev => {
      if (ev.key === 'ArrowLeft') snapTo(leftSnap)
      else if (ev.key === 'ArrowRight') snapTo(rightSnap)
      else return
      ev.preventDefault()
    }

    // The tooltip opens toward the side with room: rightward when the bar is
    // the left end of its panel (or column), leftward when it is the right end.
    return { onpointerdown, onkeydown, tipClass: sideBarFirst() ? 'um-tip-right' : 'um-tip-left' }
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

  const build = () => {
    const [full, mini] = UM.THICKNESS[settings.thickness]
    const live = el('span', { class: 'um-sr', role: 'status', 'aria-live': 'polite' }, liveMessage)

    // Three sizes: thin bar, tiles, tiles with details. + always grows one
    // step and − always shrinks one; each shows only where it can act.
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
      return el(
        'section',
        { id: ROOT_ID, class: 'um-root um-minimized', 'aria-label': 'Usage gauge (minimized)' },
        placement === 'float' ? dragHandle() : null,
        ...(isSide
          ? [iconButton('+', 'Show the usage gauge', grow, { 'data-role': 'grow' }), bar(full, true)]
          : placement === 'float'
            ? [el('div', { class: 'um-min-row' }, bar(mini), iconButton('+', 'Show the usage gauge', grow, { 'data-role': 'grow' }))]
            : [bar(mini), iconButton('+', 'Show the usage gauge', grow, { 'data-role': 'grow' })]),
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

  /**
   * Where the gauge is drawn now: the chosen Position, except that Left or
   * Right falls back to Above while the chat area has no room for a panel
   * beside the message box, rather than covering it.
   */
  let placement = settings.position

  const effectivePlacement = composer => {
    const chosen = settings.position
    if ((chosen !== 'left' && chosen !== 'right') || !composer) return chosen
    const need = settings.isMinimized ? SIDE_MIN_WIDTH : SIDE_MIN_CARD
    return sideRoom(composer, chosen) >= need ? chosen : 'above'
  }

  /** The room beside the message box, inside the chat area, for a Left or Right panel. */
  const sideRoom = (composer, side) => {
    const box = composer.getBoundingClientRect()
    const area = chatArea(document.documentElement.clientWidth)
    return side === 'right' ? area.right - EDGE - (box.right + GAP) : box.left - GAP - (area.left + EDGE)
  }

  /** Top, Left, Right and Floating sit over the page; Above and Below sit in its flow. */
  const isFloating = () => ['top', 'left', 'right', 'float'].includes(placement)

  /**
   * The classes that lay the gauge out for its position: `um-stack` stacks
   * the tiles (side panels and the floating window), `um-side` adds the
   * vertical bar of the side panels, `um-floatwin` the floating window.
   */
  const positionClass = () => {
    const side = placement === 'left' || placement === 'right'
    const win = placement === 'float'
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
  const EDGE = 8

  /**
   * Places a floating gauge: Top across the chat column just below its
   * title; Left or Right beside the message box, bottoms aligned, never
   * taller than the room below the title (it scrolls inside instead);
   * Floating wherever it was dragged, kept inside the window.
   */
  const placeFloating = composer => {
    const root = document.getElementById(ROOT_ID)
    if (!root || !composer || !isFloating()) return
    const box = composer.getBoundingClientRect()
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
    // bar's chosen snap: against the area's edge, or next to the message box.
    const atEdge = !settings.isMinimized || settings.sideSnap === 'edge'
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
   * The chat area's left and right edges: claude.ai's chat title bar spans
   * it exactly, beside the sidebar. The whole window when it can't be found.
   */
  const chatArea = vw => {
    const header = document.querySelector('[data-testid="chat-header"]')
    if (!header) return { left: 0, right: vw }
    const r = header.getBoundingClientRect()
    return r.width > 0 ? { left: Math.max(0, r.left), right: Math.min(vw, r.right) } : { left: 0, right: vw }
  }

  /**
   * The floating window's title strip: drag it to move the window, or focus
   * it and use the arrow keys (Shift for bigger steps). Where it ends up is
   * saved.
   */
  const dragHandle = () => {
    const moveTo = (x, y) => save({ floatX: Math.round(x), floatY: Math.round(y) })
    const onpointerdown = ev => {
      if (ev.button !== 0) return
      const root = document.getElementById(ROOT_ID)
      if (!root) return
      const rect = root.getBoundingClientRect()
      const dx = ev.clientX - rect.left
      const dy = ev.clientY - rect.top
      const handle = ev.currentTarget
      handle.setPointerCapture(ev.pointerId)
      root.classList.add('um-dragging')
      let x = rect.left
      let y = rect.top
      const move = e => {
        const vw = document.documentElement.clientWidth
        const vh = document.documentElement.clientHeight
        x = UM.clamp(e.clientX - dx, EDGE, vw - rect.width - EDGE)
        y = UM.clamp(e.clientY - dy, EDGE, vh - rect.height - EDGE)
        root.style.left = `${Math.round(x)}px`
        root.style.top = `${Math.round(y)}px`
      }
      const up = () => {
        handle.removeEventListener('pointermove', move)
        handle.removeEventListener('pointerup', up)
        handle.removeEventListener('pointercancel', up)
        root.classList.remove('um-dragging')
        moveTo(x, y)
        focusLater('.um-drag')
      }
      handle.addEventListener('pointermove', move)
      handle.addEventListener('pointerup', up)
      handle.addEventListener('pointercancel', up)
      ev.preventDefault()
    }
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
        onpointerdown,
        onkeydown,
      },
      el('span', { class: 'um-grip', 'aria-hidden': 'true' }, '⠿'),
      el('span', { class: 'um-drag-title' }, 'Usage gauge'),
    )
  }

  const render = () => {
    try {
      const composer = findComposer()
      const old = document.getElementById(ROOT_ID)
      if (!composer || !composer.parentElement) {
        if (old) old.remove()
        return
      }
      const hadFocus = old && old.contains(document.activeElement)
      placement = effectivePlacement(composer)
      const next = build()
      next.className += ` ${positionClass()}`
      if (old && old.parentElement) old.replaceWith(next)
      if (!isPlaced(next, composer)) {
        if (placement === 'above') composer.parentElement.insertBefore(next, composer)
        else if (placement === 'below') composer.parentElement.insertBefore(next, composer.nextSibling)
        else document.body.append(next)
      }
      placeFloating(composer)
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
        onNavigate()
        const composer = findComposer()
        const root = document.getElementById(ROOT_ID)
        if (composer && (!isPlaced(root, composer) || effectivePlacement(composer) !== placement)) render()
        else if (!composer && root) root.remove()
        else placeFloating(composer)
      })
    }).observe(document.body, { childList: true, subtree: true })

    // A floating gauge follows the message box as the window changes size, and
    // a side panel moves above the message box (or back) as room comes and goes.
    window.addEventListener('resize', () => {
      const composer = findComposer()
      if (composer && effectivePlacement(composer) !== placement) render()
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
        settings = UM.normalizeSettings(changes.settings.newValue)
        render()
      }
    })
  }

  start()
})()
