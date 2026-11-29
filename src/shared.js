// Shared by the meter (content script), the toolbar pop-up, the settings page
// and the background script: settings, palettes, color math, formatting and
// reading claude.ai's usage data. Exposed as globalThis.UM.

;(() => {
  'use strict'

  const api = typeof browser !== 'undefined' ? browser : chrome

  /** Built-in bar palettes: [start, middle, end] colors. */
  const PALETTES = {
    traffic: { name: 'Traffic light', colors: ['#3FA46A', '#D97757', '#D64545'] },
    claude: { name: 'Claude', colors: ['#C96442', '#C96442', '#B5432E'] },
    colorblind: { name: 'Color-blind safe', colors: ['#3B7DD8', '#E69F00', '#C25B00'] },
    mono: { name: 'Monochrome', colors: ['#8A8A85', '#5F5E5A', '#2C2C2A'] },
  }

  const SOURCES = {
    five_hour: '5-hour limit',
    seven_day: 'Weekly limit',
    chat: 'Chat capacity',
  }

  const THICKNESS = { thin: [6, 4], medium: [10, 6], thick: [14, 8] }

  const DEFAULT_SETTINGS = {
    source: 'five_hour',
    thickness: 'medium',
    palette: 'traffic',
    customColors: ['#3FA46A', '#D97757', '#D64545'],
    /** Where the blend leaves the start color, in percent. */
    blendStart: 50,
    /** Tile order, as in the Code tab version; Messages comes last, hidden. */
    order: ['chat', 'processed', 'speed', 'cost', 'five_hour', 'seven_day', 'messages'],
    hidden: ['messages'],
    isMinimized: false,
    /** Smallest size: a small circle by the model picker, with usage in a pop-up. */
    isDot: false,
    showBadge: true,
    alertsOn: false,
    alertAt: 80,
    /** Shows the Session, Speed and Cost tiles (on, as in the Code tab version). */
    advanced: true,
    /** How often to check usage and the open chat, in minutes. */
    checkMinutes: 1,
    /** Where the gauge sits: above or below the message box, or floating at the top, left or right. */
    position: 'above',
    /** `used` fills as usage grows; `remaining` starts full and drains, like a fuel gauge. */
    barFill: 'used',
    /** Where the floating window was dragged to, in pixels from the window's top left; unset until moved. */
    floatX: null,
    floatY: null,
    /** Left and Right: the bar against the chat area's `edge`, or `near` the conversation. */
    sideSnap: 'edge',
    /** Dragging the gauge snaps it to a position when dropped near one; off, it always floats. */
    dragSnap: true,
    /** The one-time guide to where the gauge can go has been shown. */
    guideSeen: false,
  }

  /** The positions offered, with their labels. */
  const POSITIONS = { above: 'Above', below: 'Below', top: 'Top', left: 'Left', right: 'Right', float: 'Floating' }

  /** The check rates offered, in minutes. */
  const CHECK_RATES = [1, 2, 5, 10, 15]

  /**
   * Anthropic API list prices, US dollars per million tokens, as published
   * for each model family: input, output, cache read, cache write (5-minute
   * writes cost 1.25x input). Matched against the chat's model id by prefix,
   * most specific first. A model not listed gets no cost estimate.
   */
  const PRICES = [
    ['claude-fable-5-2', { input: 8, output: 40, cacheRead: 0.2 }],
    ['claude-mythos-5-2', { input: 8, output: 40, cacheRead: 0.2 }],
    ['claude-fable-5', { input: 10, output: 50, cacheRead: 1 }],
    ['claude-mythos-5', { input: 10, output: 50, cacheRead: 1 }],
    ['claude-opus-5-5', { input: 4, output: 20, cacheRead: 0.2 }],
    ['claude-opus-5', { input: 5, output: 25, cacheRead: 0.5 }],
    ['claude-opus-4', { input: 5, output: 25, cacheRead: 0.5 }],
    ['claude-sonnet-5-5', { input: 2, output: 10, cacheRead: 0.1 }],
    ['claude-sonnet-5', { input: 2, output: 10, cacheRead: 0.2 }],
    ['claude-sonnet-4', { input: 3, output: 15, cacheRead: 0.3 }],
    ['claude-haiku-5-5', { input: 0.1, output: 0.5, cacheRead: 0.01 }],
    ['claude-haiku-4', { input: 1, output: 5, cacheRead: 0.1 }],
  ]

  const priceFor = model => {
    if (typeof model !== 'string') return null
    const hit = PRICES.find(([prefix]) => model.startsWith(prefix))
    return hit ? { ...hit[1], cacheWrite: hit[1].input * 1.25 } : null
  }

  /** A readable model name from its id: "claude-opus-5-5" becomes "Opus 5.5". */
  const modelName = model => {
    if (typeof model !== 'string') return 'Unknown model'
    const m = model.match(/^claude-([a-z]+)-(\d+)(?:-(\d+))?/)
    if (!m) return model
    return `${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[2]}${m[3] && m[3].length <= 2 ? `.${m[3]}` : ''}`
  }

  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n))

  /** Merges stored settings over the defaults, dropping values out of range. */
  const normalizeSettings = raw => {
    const s = { ...DEFAULT_SETTINGS, ...(raw && typeof raw === 'object' ? raw : {}) }
    if (!(s.source in SOURCES)) s.source = DEFAULT_SETTINGS.source
    if (!(s.thickness in THICKNESS)) s.thickness = DEFAULT_SETTINGS.thickness
    if (s.palette !== 'custom' && !(s.palette in PALETTES)) s.palette = DEFAULT_SETTINGS.palette
    const isHex = c => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c)
    if (!Array.isArray(s.customColors) || s.customColors.length !== 3 || !s.customColors.every(isHex)) {
      s.customColors = [...DEFAULT_SETTINGS.customColors]
    }
    s.blendStart = clamp(Number(s.blendStart) || 0, 0, 90)
    s.alertAt = clamp(Math.round(Number(s.alertAt) || DEFAULT_SETTINGS.alertAt), 10, 100)
    s.order = Array.isArray(s.order) ? s.order.filter(k => typeof k === 'string') : []
    s.hidden = Array.isArray(s.hidden) ? s.hidden.filter(k => typeof k === 'string') : []
    if (!(s.position in POSITIONS)) s.position = DEFAULT_SETTINGS.position
    if (s.barFill !== 'remaining') s.barFill = 'used'
    for (const k of ['floatX', 'floatY']) s[k] = Number.isFinite(s[k]) ? Math.round(s[k]) : null
    if (s.sideSnap !== 'near') s.sideSnap = 'edge'
    if (!CHECK_RATES.includes(Number(s.checkMinutes))) s.checkMinutes = DEFAULT_SETTINGS.checkMinutes
    s.checkMinutes = Number(s.checkMinutes)
    for (const k of ['isMinimized', 'isDot', 'showBadge', 'alertsOn', 'advanced', 'dragSnap', 'guideSeen']) s[k] = Boolean(s[k])
    return s
  }

  const loadSettings = async () => {
    try {
      const got = await api.storage.local.get('settings')
      return normalizeSettings(got && got.settings)
    } catch {
      return normalizeSettings(null)
    }
  }

  const saveSettings = async settings => {
    try {
      await api.storage.local.set({ settings: normalizeSettings(settings) })
    } catch {
      // Storage unavailable: the change holds until the page closes.
    }
  }

  // ---- color ---------------------------------------------------------------

  const hexToRgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))
  const rgbToHex = rgb => `#${rgb.map(v => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('')}`
  const rgbToHsl = ([r, g, b]) => {
    r /= 255
    g /= 255
    b /= 255
    const max = Math.max(r, g, b)
    const min = Math.min(r, g, b)
    const l = (max + min) / 2
    if (max === min) return [null, 0, l] // gray: no hue
    const d = max - min
    const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
    const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4
    return [h * 60, s, l]
  }
  const hslToRgb = ([h, s, l]) => {
    const k = n => (n + h / 30) % 12
    const a = s * Math.min(l, 1 - l)
    const f = n => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))
    return [f(0), f(8), f(4)].map(v => v * 255)
  }

  /**
   * Blends two `#rrggbb` colors, `t` from 0 (all `a`) to 1 (all `b`), around
   * the color wheel the short way, so green to orange passes through yellow
   * rather than through a muddy brown. A gray end takes the other end's hue.
   */
  const mix = (a, b, t) => {
    t = clamp(t, 0, 1)
    const [h1, s1, l1] = rgbToHsl(hexToRgb(a))
    const [h2, s2, l2] = rgbToHsl(hexToRgb(b))
    const from = h1 ?? h2 ?? 0
    const to = h2 ?? h1 ?? 0
    const turn = ((to - from + 540) % 360) - 180
    const h = (from + turn * t + 360) % 360
    return rgbToHex(hslToRgb([h, s1 + (s2 - s1) * t, l1 + (l2 - l1) * t]))
  }

  const paletteColors = settings =>
    settings.palette === 'custom' ? settings.customColors : (PALETTES[settings.palette] || PALETTES.traffic).colors

  /**
   * The bar's one color for a percentage: the start color up to
   * `blendStart`, blending to the middle color halfway to 100%, then to the
   * end color at 100%.
   */
  const blendColor = (pct, settings) => {
    const [start, middle, end] = paletteColors(settings)
    const from = settings.blendStart
    if (pct <= from) return start
    const half = from + (100 - from) / 2
    if (pct <= half) return mix(start, middle, (pct - from) / (half - from || 1))
    return mix(middle, end, (pct - half) / (100 - half || 1))
  }

  // ---- formatting -------------------------------------------------------------

  const fmt = n => {
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)}M`
    if (n >= 1_000) return `${(n / 1_000).toFixed(n >= 10_000 ? 0 : 1)}k`
    return String(Math.round(n))
  }

  const resetIn = (iso, now = Date.now()) => {
    if (!iso) return ''
    const ms = Date.parse(iso) - now
    if (!(ms > 0)) return ''
    const hours = Math.floor(ms / 3_600_000)
    const mins = Math.round((ms % 3_600_000) / 60_000)
    if (hours >= 24) return `resets in ${Math.round(hours / 24)}d`
    return hours > 0 ? `resets in ${hours}h ${mins}m` : `resets in ${mins}m`
  }

  const ago = (ts, now = Date.now()) => {
    if (!ts) return 'never'
    const mins = Math.round((now - ts) / 60_000)
    if (mins < 1) return 'just now'
    if (mins < 60) return `${mins} min ago`
    const hours = Math.round(mins / 60)
    return hours < 24 ? `${hours} h ago` : `${Math.round(hours / 24)} d ago`
  }

  // ---- usage data -------------------------------------------------------------

  /** Reads one limit window; `utilization` is a percentage, 0 to 100. */
  const readWindow = w => {
    if (!w || typeof w !== 'object') return null
    const raw = w.utilization ?? w.percent
    if (typeof raw !== 'number' || !Number.isFinite(raw)) return null
    return { pct: Math.round(raw * 10) / 10, resetsAt: typeof w.resets_at === 'string' ? w.resets_at : null }
  }

  /** Turns claude.ai's usage answer into what the meter shows, or null if unrecognized. */
  const parseUsage = u => {
    if (!u || typeof u !== 'object') return null
    const five = readWindow(u.five_hour)
    const week = readWindow(u.seven_day)
    if (!five && !week) return null
    const rows = u.seven_day_breakdown && Array.isArray(u.seven_day_breakdown.rows) ? u.seven_day_breakdown.rows : []
    const breakdown = rows
      .filter(r => r && typeof r.display_name === 'string' && typeof r.percent_of_limit === 'number')
      .map(r => ({ name: r.display_name, pct: r.percent_of_limit }))
    return { five_hour: five, seven_day: week, breakdown }
  }

  const orgFromCookie = cookie => {
    const m = (cookie || '').match(/(?:^|;\s*)lastActiveOrg=([^;]+)/)
    return m ? decodeURIComponent(m[1]) : null
  }

  /**
   * Fetches usage with the given fetch (the page's, or the extension's) and
   * says why when it cannot: signed out, or claude.ai answered in a way this
   * version does not recognize.
   */
  const fetchUsage = async (doFetch, orgId) => {
    let org = orgId
    const get = async path => {
      const res = await doFetch(`https://claude.ai${path}`, { credentials: 'include', headers: { accept: 'application/json' } })
      if (res.status === 401 || res.status === 403) throw Object.assign(new Error('signed out'), { kind: 'signed_out' })
      if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { kind: 'unavailable' })
      return res.json()
    }
    try {
      if (!org) {
        const orgs = await get('/api/organizations')
        const pick = Array.isArray(orgs) ? orgs.find(o => (o.capabilities || []).includes('chat')) || orgs[0] : null
        org = pick && pick.uuid
        if (!org) return { status: 'signed_out' }
      }
      const usage = parseUsage(await get(`/api/organizations/${org}/usage`))
      return usage ? { status: 'ok', usage, orgId: org } : { status: 'unavailable', orgId: org }
    } catch (err) {
      return { status: err.kind || 'unavailable', orgId: org }
    }
  }

  globalThis.UM = {
    api,
    PALETTES,
    SOURCES,
    THICKNESS,
    DEFAULT_SETTINGS,
    normalizeSettings,
    loadSettings,
    saveSettings,
    mix,
    blendColor,
    paletteColors,
    fmt,
    resetIn,
    ago,
    parseUsage,
    fetchUsage,
    orgFromCookie,
    clamp,
    priceFor,
    modelName,
    CHECK_RATES,
    POSITIONS,
  }
})()
