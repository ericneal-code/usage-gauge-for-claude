// Background script: the toolbar badge, limit alerts, and a periodic usage
// check so the badge stays current while no claude.ai tab is open.
// Chrome runs it as a service worker (shared.js loaded with importScripts);
// Firefox loads shared.js before it from the manifest.

/* global importScripts */
if (typeof globalThis.UM === 'undefined' && typeof importScripts === 'function') {
  importScripts('shared.js')
}

;(() => {
  'use strict'

  const UM = globalThis.UM
  const { api } = UM
  const action = api.action || api.browserAction
  const ALARM = 'um-refresh'

  /** The last reading, kept in storage so a restarted worker still has it. */
  const getLast = async () => (await api.storage.local.get('last')).last || null
  const setLast = last => api.storage.local.set({ last })

  const badgeFor = async last => {
    const settings = await UM.loadSettings()
    if (!action) return
    if (!settings.showBadge || !last || last.status !== 'ok' || !last.usage) {
      await action.setBadgeText({ text: '' })
      await action.setTitle({ title: 'Usage Gauge for Claude' })
      return
    }
    const key = settings.source === 'seven_day' ? 'seven_day' : 'five_hour'
    const w = last.usage[key] || last.usage.five_hour || last.usage.seven_day
    if (!w) {
      await action.setBadgeText({ text: '' })
      return
    }
    const pct = Math.round(w.pct)
    await action.setBadgeText({ text: `${pct}` })
    await action.setBadgeBackgroundColor({ color: UM.blendColor(pct, settings) })
    if (action.setBadgeTextColor) await action.setBadgeTextColor({ color: '#ffffff' })
    await action.setTitle({
      title: `${UM.SOURCES[key]}: ${pct}%${w.resetsAt ? `, ${UM.resetIn(w.resetsAt)}` : ''}`,
    })
  }

  /** Alerts once per window when a limit crosses the chosen level. */
  const maybeAlert = async last => {
    const settings = await UM.loadSettings()
    if (!settings.alertsOn || !last || last.status !== 'ok' || !api.notifications) return
    const { alerted = {} } = await api.storage.local.get('alerted')
    let changed = false
    for (const key of ['five_hour', 'seven_day']) {
      const w = last.usage[key]
      if (!w) continue
      // One alert per reset window: the window's reset time is its identity.
      const id = `${key}:${w.resetsAt || 'none'}`
      if (w.pct >= settings.alertAt && !alerted[id]) {
        alerted[id] = true
        changed = true
        api.notifications.create(`um-${id}`, {
          type: 'basic',
          iconUrl: api.runtime.getURL('icons/icon128.png'),
          title: `${UM.SOURCES[key]} at ${Math.round(w.pct)}%`,
          message: w.resetsAt ? `It ${UM.resetIn(w.resetsAt)}.` : 'Usage Gauge for Claude',
        })
      }
    }
    if (changed) {
      // Keep only recent windows so the record never grows.
      const keys = Object.keys(alerted).slice(-20)
      await api.storage.local.set({ alerted: Object.fromEntries(keys.map(k => [k, true])) })
    }
  }

  const record = async last => {
    await setLast(last)
    await badgeFor(last)
    await maybeAlert(last)
  }

  /** Checks usage directly; keeps the last good reading when this cannot. */
  const refresh = async () => {
    const prev = await getLast()
    const result = await UM.fetchUsage(fetch, prev && prev.orgId)
    if (result.status === 'ok') {
      await record({ ...result, at: Date.now() })
    } else if (!prev || prev.status !== 'ok') {
      await record({ ...result, at: Date.now() })
    } else {
      await badgeFor(prev)
    }
  }

  api.runtime.onMessage.addListener((msg, sender) => {
    if (!msg || typeof msg !== 'object') return
    if (msg.type === 'usage') {
      // Only a page of claude.ai may report a reading.
      const url = sender && (sender.url || (sender.tab && sender.tab.url))
      if (!url || !url.startsWith('https://claude.ai/')) return
      const last = { status: msg.status, usage: msg.status === 'ok' ? msg.usage : null, orgId: msg.orgId, at: Date.now() }
      record(last)
    } else if (msg.type === 'open-options') {
      api.runtime.openOptionsPage()
    } else if (msg.type === 'refresh') {
      return refresh().then(() => true)
    }
  })

  /**
   * The background check follows the Check rate setting, but never more
   * often than every 5 minutes: open claude.ai tabs make the frequent checks.
   */
  const schedule = async () => {
    const settings = await UM.loadSettings()
    const period = Math.max(5, settings.checkMinutes)
    const existing = await api.alarms.get(ALARM)
    if (!existing || existing.periodInMinutes !== period) {
      await api.alarms.clear(ALARM)
      api.alarms.create(ALARM, { periodInMinutes: period })
    }
  }

  api.storage.onChanged.addListener(async (changes, area) => {
    if (area === 'local' && changes.settings) {
      badgeFor(await getLast())
      schedule()
    }
  })

  api.alarms.onAlarm.addListener(async alarm => {
    if (alarm.name !== ALARM) return
    // Skip when a claude.ai tab reported a reading within the check rate.
    const [settings, last] = await Promise.all([UM.loadSettings(), getLast()])
    if (last && last.status === 'ok' && Date.now() - last.at < settings.checkMinutes * 60_000) return
    refresh()
  })

  const setup = () => {
    schedule()
    refresh()
  }
  api.runtime.onInstalled.addListener(setup)
  api.runtime.onStartup.addListener(setup)
})()
