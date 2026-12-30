import { calendarDay, counters } from './daily.js'

// Seven-day windows end today, seven days ago, etc. Never impute missing observations.
export function weeklyReport({ today, yesterday, history = [] }, at, offset = 0) {
  const rows = new Map([today, yesterday, ...history].filter(Boolean).map((row) => [row.date, row]))
  const totals = Object.fromEntries(counters.map((key) => [key, 0]))
  let active = 0
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = calendarDay(at, offset * 7 + 6 - i)
    const row = rows.get(date.toDateString())
    if (!row || !counters.some((key) => row[key] > 0)) return { date }
    active++
    for (const key of counters) totals[key] += row[key]
    return { date, row }
  })
  const levels = [1, 3, 5, 7]
  const level = levels.filter((goal) => active >= goal).length
  return { days, totals, active, level, next: levels[level] }
}

const languages = {
  en: {
    period: 'Seven-day period', language: 'Recap language', title: 'Weekly recap', active: 'Active days', level: 'Level', next: 'Next level at',
    metrics: ['Working', 'Waiting', 'Blocked', 'Changes to Done', 'Changes to Waiting or Blocked'],
    date: 'Date', copy: 'Copy recap', close: 'Close', copied: 'Recap copied.', manual: 'Select and copy the text below.',
    note: 'Estimates from visible panel updates. Times add up across agents. — means no recorded activity. Demo excluded.',
  },
  es: {
    period: 'Periodo de siete días', language: 'Idioma del resumen', title: 'Resumen semanal', active: 'Días activos', level: 'Nivel', next: 'Próximo nivel',
    metrics: ['Trabajando', 'En espera', 'Bloqueado', 'Cambios a Finalizado', 'Cambios a En espera o Bloqueado'],
    date: 'Fecha', copy: 'Copiar resumen', close: 'Cerrar', copied: 'Resumen copiado.', manual: 'Selecciona y copia el texto.',
    note: 'Estimaciones del panel visible. Se suman los tiempos de los agentes. — indica que no hay actividad registrada. Sin demo.',
  },
  fr: {
    period: 'Période de sept jours', language: 'Langue du bilan', title: 'Bilan hebdomadaire', active: 'Jours actifs', level: 'Niveau', next: 'Prochain niveau',
    metrics: ['En cours', 'En attente', 'Bloqué', 'Passages à Terminé', 'Passages à En attente ou Bloqué'],
    date: 'Date', copy: 'Copier le bilan', close: 'Fermer', copied: 'Bilan copié.', manual: 'Sélectionnez et copiez le texte.',
    note: 'Estimations du panneau visible. Les durées des agents se cumulent. — indique une absence d’activité enregistrée. Démo exclue.',
  },
  de: {
    period: 'Sieben-Tage-Zeitraum', language: 'Sprache des Berichts', title: 'Wochenrückblick', active: 'Aktive Tage', level: 'Stufe', next: 'Nächste Stufe',
    metrics: ['In Arbeit', 'Wartend', 'Blockiert', 'Wechsel zu Fertig', 'Wechsel zu Wartend oder Blockiert'],
    date: 'Datum', copy: 'Bericht kopieren', close: 'Schließen', copied: 'Bericht kopiert.', manual: 'Text markieren und kopieren.',
    note: 'Schätzungen bei sichtbarem Panel. Agentenzeiten werden addiert. — bedeutet keine erfasste Aktivität. Ohne Demo.',
  },
  pt: {
    period: 'Período de sete dias', language: 'Idioma do resumo', title: 'Resumo semanal', active: 'Dias ativos', level: 'Nível', next: 'Próximo nível',
    metrics: ['Trabalhando', 'Aguardando', 'Bloqueado', 'Mudanças para Concluído', 'Mudanças para Aguardando ou Bloqueado'],
    date: 'Data', copy: 'Copiar resumo', close: 'Fechar', copied: 'Resumo copiado.', manual: 'Selecione e copie o texto.',
    note: 'Estimativas do painel visível. Os tempos dos agentes se somam. — indica ausência de atividade registrada. Sem demonstração.',
  },
  ja: {
    period: '7日間の期間', language: 'レポートの言語', title: '週間レポート', active: '活動日数', level: 'レベル', next: '次のレベル',
    metrics: ['作業中', '待機中', 'ブロック中', '完了への変更', '待機中・ブロック中への変更'],
    date: '日付', copy: 'コピー', close: '閉じる', copied: 'コピーしました。', manual: '下のテキストを選択してコピーしてください。',
    note: 'パネル表示中の推定値です。各エージェントの時間を合計しています。— は活動記録なし。デモは含みません。',
  },
}

export function reportLanguage(locale) {
  const code = locale?.split('-')[0]
  return Object.hasOwn(languages, code) ? code : 'en'
}

function dateRange(report, lang) {
  const date = new Intl.DateTimeFormat(lang, { month: 'short', day: 'numeric', year: 'numeric' })
  return date.formatRange(report.days[0].date, report.days[6].date)
}

export function formatReport(report, locale) {
  const lang = reportLanguage(locale)
  const text = languages[lang]
  const range = dateRange(report, lang)
  const number = new Intl.NumberFormat(lang)
  const unit = (unit) => new Intl.NumberFormat(lang, { style: 'unit', unit, unitDisplay: 'narrow' })
  const hours = unit('hour'), minutes = unit('minute')
  function time(ms) {
    const mins = Math.floor(ms / 60000)
    if (ms && !mins) return `<${minutes.format(1)}`
    if (mins < 60) return minutes.format(mins)
    return [hours.format(Math.floor(mins / 60)), mins % 60 ? minutes.format(mins % 60) : ''].join(' ').trim()
  }
  const values = (row) => counters.map((key, i) => i < 3 ? time(row[key]) : number.format(row[key]))
  const totals = values(report.totals)
  const progress = `${text.active}: ${report.active}/7 · ${text.level} ${report.level}/4`
  const summary = [`${text.title} · ${range}`, progress, ...text.metrics.map((label, i) => `${label}: ${totals[i]}`), text.note, 'Agent Headquarters for Orca'].join('\n')
  return { text, range, values, totals, progress, summary }
}

export function setupWeekly(daily) {
  const el = (id) => document.getElementById(id)
  const dialog = el('weekly')
  const language = el('week-language')
  const period = el('week-period')
  const manual = el('week-manual')
  const status = el('week-status')
  let locale = navigator.language
  try { locale = localStorage.getItem('hq.recapLanguage') || locale } catch {}
  language.value = reportLanguage(locale)
  let reports, current
  function render() {
    const lang = language.value
    dialog.lang = lang
    const report = reports[period.selectedIndex]
    current = formatReport(report, lang)
    const { text, totals, progress, values } = current
    el('week-title').textContent = text.title
    period.setAttribute('aria-label', text.period)
    language.setAttribute('aria-label', text.language)
    for (const [i, option] of Array.from(period.options).entries()) option.textContent = dateRange(reports[i], lang)
    el('week-progress').textContent = progress
    el('week-goal').textContent = report.next ? `${text.next}: ${report.next}/7` : '★ ★ ★ ★'
    el('week-meter').value = report.active
    el('week-meter').setAttribute('aria-label', text.active)
    el('week-note').textContent = text.note
    el('week-copy').textContent = text.copy
    el('week-close').textContent = text.close
    status.textContent = ''
    manual.hidden = true
    const list = el('week-totals')
    list.replaceChildren()
    for (const [i, label] of text.metrics.entries()) {
      const term = document.createElement('dt'), value = document.createElement('dd')
      term.textContent = label
      value.textContent = totals[i]
      list.append(term, value)
    }
    const table = el('week-table')
    const dates = new Intl.DateTimeFormat(lang, { month: 'numeric', day: 'numeric' })
    const headings = Array.from(table.tHead.rows[0].cells)
    const labels = [text.date, ...text.metrics.slice(0, 4)]
    headings.forEach((heading, i) => { heading.textContent = labels[i] })
    const body = table.tBodies[0]
    body.replaceChildren()
    for (const { date, row } of report.days) {
      const tr = body.insertRow()
      const th = document.createElement('th')
      th.scope = 'row'
      th.textContent = dates.format(date)
      tr.append(th)
      const cells = row ? values(row).slice(0, 4) : ['—', '—', '—', '—']
      for (const cell of cells) tr.insertCell().textContent = cell
    }
  }
  el('week-open').onclick = () => {
    const now = Date.now()
    const data = daily.read(now)
    reports = [0, 1, 2, 3].map((offset) => weeklyReport(data, now, offset))
    period.selectedIndex = 0
    render()
    dialog.showModal()
  }
  dialog.onclose = () => el('week-open').focus()
  language.onchange = () => {
    try { localStorage.setItem('hq.recapLanguage', language.value) } catch {}
    render()
  }
  period.onchange = render
  el('week-copy').onclick = async () => {
    const snapshot = current
    try {
      await navigator.clipboard.writeText(snapshot.summary)
      if (current === snapshot) status.textContent = snapshot.text.copied
    } catch {
      if (!dialog.open || current !== snapshot) return
      status.textContent = snapshot.text.manual
      manual.hidden = false
      manual.value = snapshot.summary
      manual.select()
    }
  }
}
