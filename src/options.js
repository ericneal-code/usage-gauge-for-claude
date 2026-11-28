// Settings page: every option, saved as it changes.
;(() => {
  'use strict'
  const UM = globalThis.UM
  const $ = id => document.getElementById(id)
  let settings = UM.normalizeSettings(null)

  const save = async patch => {
    settings = UM.normalizeSettings({ ...settings, ...patch })
    await UM.saveSettings(settings)
    draw()
  }

  // Palette choices, each with a swatch of its three colors.
  const palettes = $('palettes')
  for (const [key, p] of [...Object.entries(UM.PALETTES), ['custom', { name: 'Custom', colors: null }]]) {
    const label = document.createElement('label')
    const input = Object.assign(document.createElement('input'), { type: 'radio', name: 'palette', value: key })
    const swatch = document.createElement('span')
    swatch.className = 'swatch'
    swatch.dataset.palette = key
    label.append(input, ` ${p.name} `, swatch)
    palettes.append(label)
  }

  const draw = () => {
    for (const name of ['source', 'thickness', 'palette', 'checkMinutes', 'position', 'barFill', 'sideSnap']) {
      for (const input of document.querySelectorAll(`input[name="${name}"]`)) input.checked = input.value === String(settings[name])
    }
    for (const sw of document.querySelectorAll('.swatch')) {
      const colors = sw.dataset.palette === 'custom' ? settings.customColors : UM.PALETTES[sw.dataset.palette].colors
      sw.style.background = `linear-gradient(90deg, ${colors[0]}, ${colors[1]}, ${colors[2]})`
    }
    settings.customColors.forEach((c, i) => ($(`c${i}`).value = c))
    $('custom').disabled = settings.palette !== 'custom'
    $('blendStart').value = settings.blendStart
    $('blendOut').textContent = settings.blendStart
    $('showBadge').checked = settings.showBadge
    $('alertsOn').checked = settings.alertsOn
    $('advanced').checked = settings.advanced
    $('dragSnap').checked = settings.dragSnap
    $('alertAt').value = settings.alertAt
    $('alertAt').disabled = !settings.alertsOn
    $('alertOut').textContent = settings.alertAt

    // Preview: the bar's color at each step from 0 to 100%.
    const preview = $('preview')
    preview.replaceChildren()
    for (let p = 0; p <= 100; p += 5) {
      const step = document.createElement('span')
      step.style.background = UM.blendColor(p, settings)
      step.title = `${p}%`
      preview.append(step)
    }
  }

  document.addEventListener('change', ev => {
    const t = ev.target
    if (!(t instanceof HTMLInputElement)) return
    if (t.type === 'radio') save({ [t.name]: t.name === 'checkMinutes' ? Number(t.value) : t.value })
    else if (t.id === 'showBadge' || t.id === 'alertsOn' || t.id === 'advanced' || t.id === 'dragSnap') save({ [t.id]: t.checked })
    else if (/^c[0-2]$/.test(t.id)) {
      const customColors = [...settings.customColors]
      customColors[Number(t.id[1])] = t.value
      save({ customColors, palette: 'custom' })
    }
  })
  document.addEventListener('input', ev => {
    const t = ev.target
    if (t.id === 'blendStart') save({ blendStart: Number(t.value) })
    if (t.id === 'alertAt') save({ alertAt: Number(t.value) })
  })
  $('resetLayout').addEventListener('click', () => save({ order: [...UM.DEFAULT_SETTINGS.order], hidden: [...UM.DEFAULT_SETTINGS.hidden] }))
  $('showGuide').addEventListener('click', () => {
    save({ guideSeen: false })
    $('guideNote').hidden = false
  })
  $('resetAll').addEventListener('click', () => save({ ...UM.DEFAULT_SETTINGS }))

  UM.api.storage.onChanged.addListener(async (changes, area) => {
    if (area === 'local' && changes.settings) {
      settings = UM.normalizeSettings(changes.settings.newValue)
      draw()
    }
  })

  UM.loadSettings().then(s => {
    settings = s
    draw()
  })
})()
