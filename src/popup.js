// Toolbar pop-up: the last usage reading, a refresh, and links.
;(() => {
  'use strict'
  const UM = globalThis.UM
  const { api } = UM
  const $ = id => document.getElementById(id)

  const tile = (label, value, unit, color) => {
    const box = document.createElement('div')
    box.className = 'tile'
    const l = document.createElement('div')
    l.className = 'label'
    l.textContent = label
    const v = document.createElement('div')
    v.className = 'value'
    v.textContent = value
    if (color) v.style.color = color
    const u = document.createElement('div')
    u.className = 'unit'
    u.textContent = unit || ''
    box.append(l, v, u)
    return box
  }

  const draw = async () => {
    const settings = await UM.loadSettings()
    const { last } = await api.storage.local.get('last')
    const tiles = $('tiles')
    tiles.replaceChildren()
    const ok = last && last.status === 'ok' && last.usage
    for (const key of ['five_hour', 'seven_day']) {
      const w = ok ? last.usage[key] : null
      const pct = w ? Math.round(w.pct) : undefined
      const color = pct === undefined || pct < 70 ? '' : UM.paletteColors(settings)[pct >= 90 ? 2 : 1]
      tiles.append(tile(UM.SOURCES[key], w ? `${pct}%` : '—', w ? UM.resetIn(w.resetsAt) : '', color))
    }
    const key = settings.source === 'seven_day' ? 'seven_day' : 'five_hour'
    const w = ok ? last.usage[key] || last.usage.five_hour : null
    const pct = w ? UM.clamp(w.pct, 0, 100) : 0
    const fill = $('bar').querySelector('.fill')
    fill.style.width = `${pct}%`
    fill.style.background = UM.blendColor(pct, settings)
    $('bar').setAttribute('aria-valuenow', String(Math.round(pct)))
    $('bar').setAttribute('aria-label', UM.SOURCES[key])

    const bd = $('breakdown')
    bd.replaceChildren()
    for (const r of (ok && last.usage.breakdown) || []) {
      const chip = document.createElement('span')
      chip.className = 'chip'
      chip.textContent = `${r.name} `
      const strong = document.createElement('strong')
      strong.textContent = `${Math.round(r.pct)}%`
      chip.append(strong)
      bd.append(chip)
    }
    if (bd.childElementCount) bd.prepend(Object.assign(document.createElement('span'), { className: 'muted', textContent: 'This week' }))

    $('status').textContent = !last
      ? 'No reading yet. Open claude.ai while signed in.'
      : last.status === 'signed_out'
        ? 'Sign in to claude.ai to see your usage.'
        : last.status === 'unavailable'
          ? 'Usage is unavailable right now. claude.ai may have changed how it reports usage.'
          : `Updated ${UM.ago(last.at)}.`
  }

  $('refresh').addEventListener('click', async () => {
    $('status').textContent = 'Checking…'
    try {
      await api.runtime.sendMessage({ type: 'refresh' })
    } catch {
      // Background asleep or unavailable: show what we have.
    }
    draw()
  })
  $('settings').addEventListener('click', () => api.runtime.openOptionsPage())
  api.storage.onChanged.addListener(draw)
  draw()
})()
