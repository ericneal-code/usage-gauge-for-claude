// Demo harness for store screenshots: stands in for the browser extension
// APIs and for claude.ai's answers, with sample figures. Not shipped.
;(() => {
  const q = new URLSearchParams(location.search)
  const settings = {
    ...(q.has('advanced') ? { advanced: q.get('advanced') === '1' } : {}),
    isMinimized: q.get('min') === '1',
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
      document.body.append(h)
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
  // Show the bar's tooltip, which normally needs a pointer hovering.
  if (q.get('tip') === '1') {
    const s = document.createElement('style')
    s.textContent = '#um-usage-meter .um-tip { opacity: 1 !important; visibility: visible !important; }'
    document.head.append(s)
  }
})()
