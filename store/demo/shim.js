// Demo harness for store screenshots: stands in for the browser extension
// APIs and for claude.ai's answers, with sample figures. Not shipped.
;(() => {
  const q = new URLSearchParams(location.search)
  const settings = {
    ...(q.has('advanced') ? { advanced: q.get('advanced') === '1' } : {}),
    isMinimized: q.get('min') === '1',
    // dot=1: the circle by the model picker (the smallest size).
    isDot: q.get('dot') === '1',
    // The one-time placement guide shows only when asked for (guide=1).
    guideSeen: q.get('guide') !== '1',
    palette: q.get('palette') || 'traffic',
    source: 'five_hour',
    ...(q.get('pos') ? { position: q.get('pos') } : {}),
    ...(q.get('fill') ? { barFill: q.get('fill') } : {}),
    ...(q.get('snap') ? { sideSnap: q.get('snap') } : {}),
    ...(q.get('thk') ? { thickness: q.get('thk') } : {}),
    ...(q.get('fx') ? { floatX: Number(q.get('fx')), floatY: Number(q.get('fy')) } : {}),
  }
  const now = Date.now()
  const iso = ms => new Date(now + ms).toISOString()
  const last = {
    status: 'ok',
    at: now - 60_000,
    orgId: 'demo',
    usage: {
      five_hour: { pct: Number(q.get('five') || 64), resetsAt: iso(2 * 3600e3 + 10 * 60e3 + 30e3) },
      seven_day: { pct: 38, resetsAt: iso(4 * 86400e3 + 3600e3) },
      breakdown: [
        { name: 'Chats', pct: 22 },
        { name: 'Claude Code', pct: 14 },
        { name: 'Cowork', pct: 2 },
      ],
    },
  }
  const store = { settings, last }
  window.chrome = {
    storage: {
      local: { get: async k => ({ [k]: store[k] }), set: async o => Object.assign(store, o) },
      onChanged: { addListener() {} },
    },
    runtime: { sendMessage: async () => {}, openOptionsPage() {} },
  }

  // A sample conversation: 24 messages, about 92k tokens, replies streamed at ~85 tok/s.
  const messages = []
  let t = now - 3600e3
  for (let i = 0; i < 24; i++) {
    const human = i % 2 === 0
    const chars = human ? 2400 : 28000
    const start = new Date(t).toISOString()
    t += human ? 30e3 : (chars / 4 / 85) * 1000
    messages.push({
      index: i,
      sender: human ? 'human' : 'assistant',
      text: '',
      content: [{ type: 'text', text: 'x'.repeat(chars), start_timestamp: start, stop_timestamp: new Date(t).toISOString() }],
      attachments: [],
    })
    t += 60e3
  }
  const usageAnswer = {
    five_hour: { utilization: last.usage.five_hour.pct, resets_at: last.usage.five_hour.resetsAt },
    seven_day: { utilization: 38, resets_at: last.usage.seven_day.resetsAt },
    seven_day_breakdown: { rows: last.usage.breakdown.map(r => ({ display_name: r.name, percent_of_limit: r.pct })) },
  }
  const json = body =>
    Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } }))
  window.fetch = async url => {
    const u = String(url)
    if (u.endsWith('/api/organizations')) return json([{ uuid: 'demo', capabilities: ['chat'] }])
    if (u.includes('/usage')) return json(usageAnswer)
    if (u.includes('/chat_conversations/')) return json({ model: 'claude-opus-5-5', chat_messages: messages })
    return new Response('', { status: 404 })
  }
  if (q.get('dark') === '1') document.documentElement.setAttribute('data-mode', 'dark')
  // Extra room under the message box, for the Below position.
  if (q.get('pb')) {
    const s = document.createElement('style')
    s.textContent = '.wrap { padding-bottom: ' + Number(q.get('pb')) + 'px !important; }'
    document.head.append(s)
  }
  // For the all-positions picture: `nogauge` draws the page without a gauge,
  // `ghost` draws only the gauge over a see-through page, laid out as usual.
  if (q.get('nogauge') === '1' || q.get('ghost') === '1') {
    const s = document.createElement('style')
    s.textContent =
      q.get('nogauge') === '1'
        ? '#um-usage-meter { display: none !important; }'
        : 'html, body { background: transparent !important; } body * { visibility: hidden !important; } #um-usage-meter, #um-usage-meter * { visibility: visible !important; } #um-usage-meter .um-tip { visibility: hidden !important; }'
    document.head.append(s)
  }
  // Hide the empty caption area (used by the small views of positions.html).
  if (q.get('nocap') === '1') {
    const s = document.createElement('style')
    s.textContent = '.caption { display: none !important; }'
    document.head.append(s)
  }
  // A stand-in for claude.ai's chat title bar, for checking floating positions.
  if (q.get('hdr') === '1') {
    addEventListener('DOMContentLoaded', () => {
      const h = document.createElement('div')
      h.setAttribute('data-testid', 'chat-header')
      h.textContent = 'Planning the rollout'
      const sideW = Number(q.get('side') || 0)
      h.style.cssText = 'position:fixed;top:0;left:' + sideW + 'px;right:0;height:46px;display:flex;align-items:center;justify-content:center;font-weight:600;background:#f5f4ef;border-bottom:1px solid rgba(0,0,0,.08);z-index:30'
      // nohead=1: no chat title bar, like claude.ai's new-chat page.
      if (q.get('nohead') !== '1') document.body.append(h)
      if (sideW) {
        // A stand-in for claude.ai's sidebar: the chat area starts beside it.
        const s = document.createElement('div')
        s.style.cssText = 'position:fixed;top:0;left:0;bottom:0;width:' + sideW + 'px;background:#ebe9e1;border-right:1px solid rgba(0,0,0,.08);padding:60px 16px;box-sizing:border-box;font-size:14px;line-height:2.4;color:#444'
        s.innerHTML = 'Recents<br>Planning the rollout<br>Kitchen remodel budget<br>Spanish practice<br>Trip to Lisbon<br>Garden layout<br>Weekly meal plan'
        document.body.append(s)
        document.body.style.paddingLeft = sideW + 'px'
        document.body.style.boxSizing = 'border-box'
      }
    })
  }
  if (q.get('exp') === '1') addEventListener('load', () => setTimeout(() => document.querySelector('#um-usage-meter [data-role="grow"]')?.click(), 300))
  // For the drag screenshot: pick the gauge up by its bar and hold it over
  // the dock spot named in `drag` (its label, as the card's hint shows it),
  // using the add-on's own drag code. A drawn hand stands in for the pointer.
  if (q.get('drag')) {
    addEventListener('load', () =>
      setTimeout(async () => {
        const wrap = document.querySelector('#um-usage-meter .um-bar-wrap')
        if (!wrap) return
        const r = wrap.getBoundingClientRect()
        const fire = (type, x, y) =>
          wrap.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: x, clientY: y, pointerId: 1, button: 0, buttons: 1, isPrimary: true }))
        const wait = ms => new Promise(res => setTimeout(res, ms))
        const x0 = r.left + Math.min(120, r.width / 2)
        const y0 = r.top + r.height / 2
        fire('pointerdown', x0, y0)
        for (let i = 1; i <= 6; i++) {
          fire('pointermove', x0 - i * 12, y0 - i * 12)
          await wait(16)
        }
        // The hint names each spot as "Label · note"; find the zone the same way.
        const want = q.get('drag')
        const at = Number(q.get('dragy') || 0.45)
        let x = Number(q.get('dragx') || 0)
        let y = 0
        for (const z of document.querySelectorAll('.um-dock-zone')) {
          const b = z.getBoundingClientRect()
          fire('pointermove', b.left + b.width / 2, b.top + b.height * at)
          await wait(16)
          if (document.querySelector('.um-dock-hint')?.textContent.endsWith(want)) {
            x = x || b.left + b.width / 2
            y = b.top + b.height * at
            break
          }
        }
        fire('pointermove', x, y)
        const hand = document.createElement('div')
        hand.innerHTML =
          '<svg width="22" height="28" viewBox="0 0 22 28"><path d="M2 2 L2 22 L7.5 16.8 L11 25 L14.6 23.4 L11.2 15.4 L18.5 15.4 Z" fill="#1f1e1d" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>'
        hand.style.cssText = 'position:fixed;z-index:2147483647;line-height:0;pointer-events:none;filter:drop-shadow(0 2px 3px rgba(0,0,0,.35));left:' + (x - 2) + 'px;top:' + (y - 2) + 'px'
        document.body.append(hand)
      }, 800),
    )
  }
  // Show the bar's tooltip, which normally needs a pointer hovering.
  if (q.get('tip') === '1') {
    const s = document.createElement('style')
    s.textContent = '#um-usage-meter .um-tip { opacity: 1 !important; visibility: visible !important; }'
    document.head.append(s)
  }
  // pop=1: hold the circle's pop-up open, which normally needs a pointer hovering.
  if (q.get('pop') === '1') {
    const s = document.createElement('style')
    s.textContent =
      '#um-usage-meter .um-dot-pop { opacity: 1 !important; visibility: visible !important; transform: none !important; } #um-usage-meter .um-pop-fill { transform: none !important; }'
    document.head.append(s)
  }
  // trace=back (with dot=1) or trace=down (with min=1): run the trip between
  // circle and bar and log, every frame, what is on screen there: the flying
  // copy (and its opacity), the gauge's opacity and whether its bar or circle
  // shows. Written into <pre id="trace"> for checking that no frame is blank.
  if (q.get('trace')) {
    addEventListener('load', () =>
      setTimeout(() => {
        const back = q.get('trace') === 'back'
        document.querySelector(back ? '#um-usage-meter .um-dot' : '#um-usage-meter [data-role="dot"]')?.click()
        const t0 = performance.now()
        const rows = []
        let last = ''
        let samples = 0
        let blank = 0
        const step = () => {
          const t = Math.round(performance.now() - t0)
          const copy = document.querySelector('.um-flyer')
          const root = document.getElementById('um-usage-meter')
          const target = root && root.querySelector(back ? '.um-bar' : '.um-dot')
          const vis = n => (n ? getComputedStyle(n).visibility === 'visible' : false)
          const op = n => (n ? Number(getComputedStyle(n).opacity).toFixed(2) : '-')
          const anim = copy ? copy.getAnimations()[0] : null
          // How much of the flying copy is colored, as a percentage of its length.
          const greenPct = copy
            ? Math.round((parseFloat(getComputedStyle(copy, '::before').width) / Math.max(1, copy.getBoundingClientRect().width)) * 100)
            : null
          const curlOn = !!document.querySelector('.um-curl')
          const state = `copy=${copy ? `${op(copy)} green=${greenPct}% w=${Math.round(copy.getBoundingClientRect().width)}` : 'none'}  curl=${curlOn ? 'on' : 'off'}  gauge=${op(root)}  target=${vis(target) ? op(target) : 'hidden'}`
          samples++
          // Blank: no copy on screen and the bar or circle not fully shown.
          if (!copy && !(vis(target) && op(target) === '1.00' && op(root) === '1.00')) blank++
          if (state !== last) rows.push(`${String(t).padStart(5)} ms  ${state}${anim ? `  flight=${Math.round(anim.currentTime || 0)}ms` : ''}`)
          last = state
          if (t < 1300) requestAnimationFrame(step)
          else {
            const pre = document.createElement('pre')
            pre.id = 'trace'
            pre.textContent = `trace=${q.get('trace')}  ${samples} frames, ${blank} blank\n` + rows.join('\n')
            pre.style.cssText =
              'position:fixed;inset:0;z-index:2147483647;margin:0;padding:16px;background:#fff;color:#111;font:13px/1.45 Consolas,monospace;white-space:pre'
            document.body.append(pre)
            // Also hand it to the local test server, which saves it.
            fetch(`/trace?n=${q.get('trace')}`, { method: 'POST', body: pre.textContent }).catch(() => {})
          }
        }
        requestAnimationFrame(step)
      }, 800),
    )
  }
  // flight=0.4: click − on the minimized bar and freeze the flight to the
  // circle at that fraction of the way, for checking the animation.
  if (q.get('flight')) {
    addEventListener('load', () =>
      setTimeout(() => {
        document.querySelector('#um-usage-meter [data-role="dot"]')?.click()
        const at = Number(q.get('flight'))
        for (const a of document.getAnimations()) {
          const total = a.effect?.getComputedTiming().endTime || 0
          a.currentTime = total * at
          a.pause()
        }
      }, 800),
    )
  }
})()
