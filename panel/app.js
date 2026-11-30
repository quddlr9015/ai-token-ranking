// The AI Token Ranking panel: draws what the worker (src/worker.ts) reports and sends the person's
// choices back with orca.plugin.request. The whole panel is redrawn from `state` on each change.
import { FAMILIES, FAMILY_IDS, familyColor, familyDot, rankSplit, stackBar } from './families.js'
import { createMap, usageColor, usageStep } from './map.js'
import { LANGUAGES, matchLanguage, stringsFor } from './strings.js'

/** The language Orca runs in, used while Settings says "System". */
const SYSTEM_LANGUAGE = matchLanguage(orca.locale)
let language = SYSTEM_LANGUAGE
let t = stringsFor(language)
/** A family's name; "other" is translated, the rest are brand names. */
const familyLabel = (family) => (family === 'other' ? t.otherFamily : FAMILIES[family]?.label ?? family)
const PREFS_KEY = 'panel-prefs'
const DAY_MS = 24 * 60 * 60 * 1000
/** Uploaded pictures are squares this many pixels wide, and the server takes at most 64 KB. */
const AVATAR_SIZE = 128
const AVATAR_MAX_BYTES = 64 * 1024
const AVATAR_COLORS = ['#1e8e5a', '#c15f3c', '#a43f86', '#3e4fa8', '#9a4a21', '#5b6676']
const MEDALS = [
  { color: 'var(--gold)', ink: '#1b1b1e' },
  { color: 'var(--silver)', ink: '#1b1b1e' },
  { color: 'var(--bronze)', ink: '#fff' }
]

const state = {
  overview: null,
  board: null,
  boardError: null,
  countryBoard: null,
  selectedCountry: null,
  /** A day inside the shown period; null shows the current one. */
  boardDate: null,
  prefs: { tab: 'usage', scope: 'people', period: 'week', family: 'all', country: 'all', metric: 'tokens', mapLayer: 'usage', language: 'system' },
  /** Pictures as data URLs by their address; the panel cannot load remote images, so the worker fetches them. */
  avatars: {},
  confirmingDelete: false,
  actionError: null
}
/** Picture addresses already asked of the worker, so a failed one is not asked again on every redraw. */
const requestedAvatars = new Set()

const ICONS = {
  logo: '<path d="M3 3v18h18"/><path d="M7 16v-4"/><path d="M11 16V8"/><path d="M15 16v-6"/><path d="M19 16V5"/>',
  usage: '<path d="M3 3v18h18"/><path d="M8 17v-5"/><path d="M13 17V8"/><path d="M18 17v-3"/>',
  ranking: '<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/>',
  settings: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/>',
  left: '<path d="m15 18-6-6 6-6"/>',
  right: '<path d="m9 18 6-6-6-6"/>',
  close: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  github: '<path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4"/><path d="M9 18c-4.51 2-5-2-7-2"/>'
}

const icon = (name, size = 16) =>
  '<svg width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICONS[name] + '</svg>'

/** Text from the worker or the server goes into the page only through this. */
const esc = (value) =>
  String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char])

// Token counts read as 12.3M / 4.5B in every language, as on the leaderboard and in Herdr.
const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })
const tokens = (value) => compact.format(value)
const money = (value) => '$' + value.toLocaleString('en', { maximumFractionDigits: value >= 100 ? 0 : 2 })
const count = (value) => value.toLocaleString(language)
let relative = new Intl.RelativeTimeFormat(language, { numeric: 'auto' })
const todayUtc = () => new Date().toISOString().slice(0, 10)
const shiftDay = (day, days) => new Date(Date.parse(day + 'T00:00:00Z') + days * DAY_MS).toISOString().slice(0, 10)
const shortDay = (day) =>
  new Date(day + 'T00:00:00Z').toLocaleDateString(language, { month: 'short', day: 'numeric', timeZone: 'UTC' })
const monthName = (day) =>
  new Date(day + 'T00:00:00Z').toLocaleDateString(language, { month: 'long', year: 'numeric', timeZone: 'UTC' })
const failureText = (failure) => (failure instanceof Error ? failure.message : String(failure))
let regionNames = new Intl.DisplayNames([language], { type: 'region' })
const countryName = (code) => regionNames.of(code) ?? code
/** The flag emoji for an ISO 3166-1 alpha-2 code, from its two regional indicator letters. */
const flag = (code) => String.fromCodePoint(...[...code].map((letter) => 0x1f1a5 + letter.charCodeAt(0)))

function ago(ms) {
  const seconds = Math.round((ms - Date.now()) / 1000)
  if (seconds > -45) return t.justNow
  if (seconds > -3600) return relative.format(Math.round(seconds / 60), 'minute')
  if (seconds > -86400) return relative.format(Math.round(seconds / 3600), 'hour')
  return relative.format(Math.round(seconds / 86400), 'day')
}

/** A flag after a login, for accounts that chose to show theirs. */
const loginFlag = (country) => (country ? '<span class="login-flag" title="' + esc(countryName(country)) + '">' + flag(country) + '</span>' : '')

/** The person's picture once the worker has fetched it, else their initial on a color picked from the login. */
function avatar(login, size, url = null) {
  const style = 'width:' + size + 'px;height:' + size + 'px'
  const picture = url && state.avatars[url]
  if (picture) return '<img class="avatar" style="' + style + '" src="' + esc(picture) + '" alt="">'
  let hash = 0
  for (const char of login) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  const color = AVATAR_COLORS[hash % AVATAR_COLORS.length]
  return '<span class="avatar" style="' + style + ';font-size:' + Math.round(size * 0.42) + 'px;background:' + color + '">' + esc(login.slice(0, 1)) + '</span>'
}

/** A dropdown whose choice goes to the change handler under `name`; options are [value, label] pairs. */
function dropdown(name, label, options, selected, disabled = false) {
  return '<select class="select" data-change="' + name + '" aria-label="' + esc(label) + '"' + (disabled ? ' disabled' : '') + '>' + options.map(([value, text]) =>
    '<option value="' + esc(value) + '"' + (value === selected ? ' selected' : '') + '>' + esc(text) + '</option>'
  ).join('') + '</select>'
}

/** Options are [value, label] pairs; a third item set to true disables that option alone. */
function segmented(name, options, selected, disabled = false) {
  return '<div class="segmented" role="group">' + options.map(([value, label, off = false]) =>
    '<button data-action="' + name + '" data-value="' + value + '" aria-pressed="' + (value === selected) + '"' + (disabled || off ? ' disabled' : '') + '>' + label + '</button>'
  ).join('') + '</div>'
}

function notice(title, body, tone = '') {
  return '<div class="notice ' + tone + '"><div class="title">' + esc(title) + '</div><div class="small">' + esc(body) + '</div></div>'
}

// ---- Usage ----

function figure(label, totals) {
  return '<div class="figure"><div class="label">' + label + '</div><div class="value num">' + money(totals.cost) +
    '</div><div class="sub num">' + t.tokensUnit(tokens(totals.tokens)) + '</div></div>'
}

function chart(days, totals, mix) {
  // Weighted by cost; by tokens when there is no price table yet.
  const byCost = days.some((day) => Object.values(day.families).some((usage) => usage.cost > 0))
  const measure = (usage) => (usage ? (byCost ? usage.cost : usage.tokens) : 0)
  const format = byCost ? money : tokens
  const sum = (day, field) => Object.values(day.families).reduce((total, usage) => total + usage[field], 0)
  const peak = Math.max(...days.map((day) => Object.values(day.families).reduce((total, usage) => total + measure(usage), 0)))
  // The most used family sits at the bottom of every bar, so the bars read alike.
  const order = mix.map((part) => part.family)
  const bars = days.map((day) => {
    const title = shortDay(day.day) + ' · ' + money(sum(day, 'cost')) + ' · ' + t.tokensUnit(tokens(sum(day, 'tokens')))
    const segments = order.filter((family) => measure(day.families[family]) > 0)
    if (segments.length === 0) return '<div class="bar empty" title="' + esc(title) + '"></div>'
    return '<div class="bar" title="' + esc(title) + '">' + segments.map((family) =>
      '<span style="height:' + (measure(day.families[family]) / peak) * 100 + '%;--c:' + familyColor(family) + '"></span>').join('') + '</div>'
  }).join('')
  const legend = order.map((family) => '<span>' + familyDot(family) + familyLabel(family) + '</span>').join('')
  return '<section><div class="section-head"><span class="title">' + t.last30 + '</span>' +
    '<span class="legend">' + legend + '</span></div>' +
    '<div class="chart-total"><span class="value num">' + money(totals.cost) + '</span><span class="muted small num">' + t.last30Detail(tokens(totals.tokens), count(totals.commits)) + '</span></div>' +
    '<div class="muted small num peak">' + t.peak(format(peak)) + '</div>' +
    '<div class="chart">' + bars + '</div>' +
    '<div class="axis"><span>' + shortDay(days[0].day) + '</span><span>' + t.todayAxis + '</span></div></section>'
}

/** Explorer ranks by how many AI makers were used this month. */
const EXPLORER_TIERS = [[10, 'tierMaster'], [7, 'tierNavigator'], [4, 'tierPathfinder'], [2, 'tierExplorer'], [1, 'tierStarter'], [0, 'tierNone']]

function explorerCard(explorer) {
  const used = explorer.used.length
  const tier = t[EXPLORER_TIERS.find(([least]) => used >= least)[1]]
  const badges = FAMILY_IDS.filter((family) => family !== 'other').map((family) => {
    const on = explorer.used.includes(family)
    return '<span class="badge' + (on ? ' on' : '') + '" style="' + (on ? '--badge:' + familyColor(family) : '') + '" title="' + esc(familyLabel(family)) + '">' +
      familyDot(on ? family : 'other') + familyLabel(family) + '</span>'
  }).join('')
  return '<section class="explorer"><div class="section-head"><span class="title">' + t.explorerTitle + '</span>' +
    '<span class="rank-pill">' + tier + '</span></div>' +
    '<div class="muted small num">' + t.explorerCount(used, explorer.total) + '</div>' +
    '<div class="badges">' + badges + '</div></section>'
}

/** Each AI's share of the last 30 days: one stacked bar, then a line per family. */
function aiMix(mix) {
  if (mix.length === 0) return ''
  const total = Math.max(1, mix.reduce((sum, part) => sum + part.tokens, 0))
  const parts = mix.map((part) => ({ ...part, share: part.tokens / total }))
  const lines = parts.map((part) =>
    '<div class="mix-line">' + familyDot(part.family) + '<span class="name">' + familyLabel(part.family) + '</span>' +
    '<span class="tokens num">' + tokens(part.tokens) + '</span><span class="cost num">' + money(part.cost) + '</span>' +
    '<span class="share num">' + Math.round(part.share * 100) + '%</span></div>').join('')
  return '<section><div class="section-head"><span class="title">' + t.aiMix + '</span></div>' +
    stackBar(parts, 'split big') + '<div class="mix">' + lines + '</div></section>'
}

function topModels(overview) {
  const total = Math.max(1, overview.last30.tokens)
  const lines = overview.topModels.map((model) => {
    const share = (model.tokens / total) * 100
    return '<div><div class="model-line">' + familyDot(model.family) + '<span class="name">' + esc(model.model) + '</span>' +
      '<span class="cost num">' + money(model.cost) + '</span><span class="share num">' + Math.round(share) + '%</span></div>' +
      '<div class="meter"><span style="width:' + share + '%;background:' + familyColor(model.family) + '"></span></div></div>'
  }).join('')
  return '<section><div class="section-head"><span class="title">' + t.topModels + '</span></div>' +
    (lines ? '<div class="models">' + lines + '</div>' : '<div class="empty-text">' + t.noUsage + '</div>') + '</section>'
}

function usageTab(overview) {
  return '<section class="figures">' + figure(t.today, overview.today) + figure(t.thisWeek, overview.week) + figure(t.thisMonth, overview.month) + '</section>' +
    chart(overview.recent, overview.last30, overview.mix) + aiMix(overview.mix) + explorerCard(overview.explorer) + topModels(overview)
}

// ---- Ranking ----

function signInCard(overview) {
  if (overview.signIn) {
    return '<div class="notice"><div class="title">' + t.codeTitle + '</div><div class="code">' + esc(overview.signIn.userCode) + '</div>' +
      '<div class="muted small">' + esc(overview.signIn.url) + '</div>' +
      '<div class="actions"><button class="button primary" data-action="open-github">' + icon('github', 15) + t.openGitHub + '</button>' +
      '<button class="button ghost" data-action="cancel-signin">' + t.cancel + '</button>' +
      '<span class="muted small">' + t.waiting + '</span></div></div>'
  }
  return '<div class="notice"><div class="title">' + t.joinTitle + '</div><div class="small muted">' + t.joinBody + '</div>' +
    '<div class="actions"><button class="button primary" data-action="signin">' + icon('github', 15) + t.signIn + '</button></div></div>'
}

const amountOf = (entry) => (state.prefs.metric === 'commits' ? count(entry.commits) : tokens(entry.tokens))

function periodLabel(board) {
  if (board.periodTo >= todayUtc()) return { day: t.currentDay, week: t.currentWeek, month: t.currentMonth }[state.prefs.period]
  if (state.prefs.period === 'day') return shortDay(board.periodFrom)
  if (state.prefs.period === 'month') return monthName(board.periodFrom)
  return shortDay(board.periodFrom) + ' – ' + shortDay(board.periodTo)
}

function meCard(overview, board) {
  const mine = board.mine
  const login = overview.account.login
  let detail = t.noUsageThisPeriod
  let gap = ''
  // Usage can be unranked, as on a country's board for someone not showing their flag.
  if (mine && (mine.tokens > 0 || mine.commits > 0)) detail = t.mineDetail(tokens(mine.tokens), money(mine.cost), count(mine.commits))
  if (mine && mine.rank) {
    // The people just above and below on the board shown, as far as its top 100 reach.
    const byCommits = state.prefs.metric === 'commits'
    const difference = (value) => (byCommits ? count(value) + ' ' + t.commits : t.tokensUnit(tokens(value)))
    const amount = (entry) => (byCommits ? entry.commits : entry.tokens)
    const above = board.entries.find((entry) => entry.rank === mine.rank - 1)
    const below = board.entries.find((entry) => entry.rank === mine.rank + 1)
    const lines = []
    if (mine.rank === 1) lines.push('<span style="color:var(--accent)">' + t.leading + '</span>')
    else if (above) lines.push(t.toPass(esc(above.login), difference(Math.max(0, amount(above) - amount(mine)))))
    if (below) lines.push('<span class="muted">' + t.aheadOf(esc(below.login), difference(Math.max(0, amount(mine) - amount(below)))) + '</span>')
    gap = lines.map((line) => '<div class="gap num">' + line + '</div>').join('')
  }
  const place = mine && mine.rank
    ? '<div class="big num">#' + mine.rank + '</div><div class="of">' + t.of(count(board.participants)) + '</div>'
    : '<div class="of">' + t.unranked + '</div>'
  const ownFlag = overview.account.showFlag && overview.account.shareCountry ? loginFlag(overview.account.country) : ''
  return '<div class="me">' + avatar(login, 40, overview.account.avatarUrl) + '<div class="who"><div class="login">' + esc(login) + ownFlag + '</div><div class="detail num">' + detail + '</div>' + gap + '</div>' +
    '<div class="place">' + place + '</div></div>'
}

function podium(entries) {
  // Second, first, third from left to right, the winner raised.
  const steps = [{ index: 1, size: 30, base: 26 }, { index: 0, size: 38, base: 38 }, { index: 2, size: 30, base: 18 }]
  return '<div class="podium">' + steps.map(({ index, size, base }) => {
    const entry = entries[index]
    const medal = MEDALS[index]
    return '<div class="step"><span class="ring" style="background:' + medal.color + '">' + avatar(entry.login, size, entry.avatarUrl) + '</span>' +
      '<span class="login">' + esc(entry.login) + loginFlag(entry.country) + '</span><span class="amount num">' + amountOf(entry) + '</span>' +
      '<span class="cost num">' + money(entry.cost) + '</span>' +
      '<span class="base" style="height:' + base + 'px;background:color-mix(in srgb, ' + medal.color + ' 24%, transparent)">' + entry.rank + '</span></div>'
  }).join('') + '</div>'
}

function change(entry) {
  if (entry.previousRank === null) return '<span class="change new">' + t.newEntry + '</span>'
  const moved = entry.previousRank - entry.rank
  if (moved > 0) return '<span class="change up">▲' + moved + '</span>'
  if (moved < 0) return '<span class="change down">▼' + -moved + '</span>'
  return '<span class="change same">–</span>'
}

function rows(entries, me) {
  return '<div class="rows">' + entries.map((entry) =>
    '<div class="row' + (entry.login === me ? ' mine' : '') + '"><span class="place num">' + entry.rank + '</span>' + avatar(entry.login, 22, entry.avatarUrl) +
    '<span class="login">' + esc(entry.login) + loginFlag(entry.country) + (entry.login === me ? '<span class="you">' + t.you + '</span>' : '') + '</span>' +
    change(entry) + '<span class="cost num">' + money(entry.cost) + '</span><span class="amount num">' + amountOf(entry) + '</span></div>'
  ).join('') + '</div>'
}

/** The AI a country uses most, with its share of the country's tokens as a whole percent. */
function leaderOf(entry) {
  const top = rankSplit(entry.families)[0]
  return top ? { family: top.family, label: familyLabel(top.family), share: Math.round(top.share * 100) } : null
}

/** The card under the map for the selected country, or for one the board does not list. */
function countryDetail(countryBoard, code) {
  const entry = countryBoard?.countries.find((item) => item.country === code)
  const head = '<div class="detail-head"><span class="flag big" aria-hidden="true">' + flag(code) + '</span><div class="who"><div class="name">' + esc(countryName(code)) + '</div>' +
    (entry ? '<div class="muted small num">#' + entry.rank + ' · ' + t.members(count(entry.members)) + '</div>' : '') + '</div>' +
    '<button class="icon-button" data-action="country" data-value="' + code + '" aria-label="' + t.close + '">' + icon('close', 15) + '</button></div>'
  if (!entry) return '<div class="detail-card">' + head + '<div class="muted small">' + t.countryNoData(countryBoard?.minMembers ?? 3) + '</div></div>'
  const listedTotal = Math.max(1, countryBoard.countries.reduce((sum, item) => sum + item.tokens, 0))
  const parts = rankSplit(entry.families)
  const lines = parts.map((part) =>
    '<div class="mix-line">' + familyDot(part.family) + '<span class="name">' + familyLabel(part.family) + '</span>' +
    '<span class="tokens num">' + tokens(part.tokens) + '</span><span class="cost num">' + money(part.cost) + '</span>' +
    '<span class="share num">' + Math.round(part.share * 100) + '%</span></div>').join('')
  return '<div class="detail-card">' + head +
    '<div class="stats"><div><div class="label">' + t.tokens + '</div><div class="value num">' + tokens(entry.tokens) + '</div></div>' +
    '<div><div class="label">' + t.cost + '</div><div class="value num">' + money(entry.cost) + '</div></div>' +
    '<div><div class="label">' + t.perMember + '</div><div class="value num">' + tokens(entry.tokens / entry.members) + '</div></div></div>' +
    stackBar(parts, 'split big') + '<div class="mix">' + lines + '</div>' +
    '<div class="muted small">' + t.shareOfListed(Math.round((entry.tokens / listedTotal) * 100)) + '</div>' +
    '<button class="button" data-action="country-ranking" data-value="' + code + '">' + icon('ranking', 14) + t.seeCountryRanking + '</button></div>'
}

function countryRows(countryBoard, mine) {
  if (countryBoard.countries.length === 0) return '<div class="empty-text">' + t.countriesEmpty(countryBoard.minMembers) + '</div>'
  const peak = countryBoard.countries[0].tokens
  return '<div class="rows">' + countryBoard.countries.map((entry) => {
    const leader = leaderOf(entry)
    const classes = 'row country' + (entry.country === mine ? ' mine' : '') + (entry.country === state.selectedCountry ? ' selected' : '')
    return '<div class="' + classes + '" data-action="country" data-value="' + entry.country + '"><span class="place num">' + entry.rank + '</span>' +
      '<span class="flag" aria-hidden="true">' + flag(entry.country) + '</span>' +
      '<div class="who"><div class="line"><span class="login">' + esc(countryName(entry.country)) +
      (entry.country === mine ? '<span class="you">' + t.yourCountry + '</span>' : '') + '</span>' +
      '<span class="amount num">' + tokens(entry.tokens) + '</span></div>' +
      '<div class="meter"><span style="width:' + (entry.tokens / peak) * 100 + '%;background:' + usageColor(usageStep(entry.tokens, peak)) + '"></span></div>' +
      '<div class="line muted small"><span>' + t.members(count(entry.members)) + (leader ? ' · ' + familyDot(leader.family) + t.mostUsed(leader.label, leader.share) : '') + '</span>' +
      '<span class="num">' + money(entry.cost) + '</span></div></div></div>'
  }).join('') + '</div>'
}

function countriesView(overview) {
  const { countryBoard, prefs } = state
  const atCurrent = !countryBoard || countryBoard.periodTo >= todayUtc()
  const parts = ['<div class="controls bare"><div class="line">' +
    '<div class="period"><button class="icon-button" data-action="prev" aria-label="' + t.previous + '"' + (countryBoard ? '' : ' disabled') + '>' + icon('left', 15) + '</button>' +
    '<span class="label">' + (countryBoard ? periodLabel(countryBoard) : '…') + '</span>' +
    '<button class="icon-button" data-action="next" aria-label="' + t.next + '"' + (atCurrent ? ' disabled' : '') + '>' + icon('right', 15) + '</button></div>' +
    segmented('period', [['day', t.day], ['week', t.week], ['month', t.month]], prefs.period) + '</div></div>']
  // The map shows even before totals arrive, in plain grey.
  parts.push('<div id="map-slot"></div>')
  if (state.selectedCountry) parts.push(countryDetail(countryBoard, state.selectedCountry))
  if (state.boardError) parts.push(notice(t.boardFailed, state.boardError, 'error'))
  if (countryBoard) parts.push('<section>' + countryRows(countryBoard, overview.account?.country) + '</section>', '<div class="muted small note">' + t.countriesRule(countryBoard.minMembers) + '</div>')
  return parts.join('')
}

function rankingTab(overview) {
  const scope = segmented('scope', [['people', t.people], ['countries', t.countries]], state.prefs.scope)
  if (state.prefs.scope === 'countries') return '<div class="scope">' + scope + '</div>' + countriesView(overview)
  const { board, prefs } = state
  const byCommits = prefs.metric === 'commits'
  const parts = ['<div class="scope">' + scope + '</div>']
  if (!overview.account) parts.push(signInCard(overview))
  else if (board) parts.push('<section>' + meCard(overview, board) + '</section>')

  const atCurrent = !board || board.periodTo >= todayUtc()
  const families = [['all', t.allAis], ...FAMILY_IDS.map((family) => [family, familyLabel(family)])]
  // Countries come with the board; a saved country with no one on this board still shows as chosen.
  const boardCountries = board?.countries ?? []
  const regions = [['all', '🌐 ' + t.worldwide],
    ...boardCountries.map((entry) => [entry.country, flag(entry.country) + ' ' + countryName(entry.country) + ' · ' + count(entry.participants)])]
  if (prefs.country !== 'all' && !boardCountries.some((entry) => entry.country === prefs.country)) {
    regions.push([prefs.country, flag(prefs.country) + ' ' + countryName(prefs.country)])
  }
  let countryNote = ''
  if (prefs.country !== 'all') {
    const account = overview.account
    const join = account && !(account.showFlag && account.shareCountry) ? ' ' + t.countryBoardJoin(t.showFlag) : ''
    countryNote = '<div class="muted small">' + t.countryBoardNote + join + '</div>'
  }
  const boardParts = ['<div class="controls"><div class="filters">' +
    dropdown('family', 'AI', families, byCommits ? 'all' : prefs.family, byCommits) +
    dropdown('country', t.countryLabel, regions, prefs.country) + '</div>' +
    '<div class="line">' + segmented('period', [['day', t.day], ['week', t.week], ['month', t.month]], prefs.period) +
    segmented('metric', [['tokens', t.tokens], ['commits', t.commits]], prefs.metric) + '</div>' +
    '<div class="line"><div class="period"><button class="icon-button" data-action="prev" aria-label="' + t.previous + '"' + (board ? '' : ' disabled') + '>' + icon('left', 15) + '</button>' +
    '<span class="label">' + (board ? periodLabel(board) : '…') + '</span>' +
    '<button class="icon-button" data-action="next" aria-label="' + t.next + '"' + (atCurrent ? ' disabled' : '') + '>' + icon('right', 15) + '</button>' +
    (board ? '<span class="count num">' + t.ranked(count(board.participants)) + '</span>' : '') + '</div></div>' + countryNote + '</div>']

  if (board) {
    const me = overview.account?.login
    if (board.entries.length === 0) boardParts.push('<div class="empty-text">' + t.emptyBoard + '</div>')
    else if (board.entries.length >= 3) boardParts.push(podium(board.entries), rows(board.entries.slice(3), me))
    else boardParts.push(rows(board.entries, me))
  }
  parts.push('<section class="board">' + boardParts.join('') + '</section>')
  if (state.boardError) parts.push(notice(t.boardFailed, state.boardError, 'error'))
  return parts.join('')
}

// ---- Settings ----

function setting(action, title, detail, checked, disabled = false) {
  return '<div class="setting' + (disabled ? ' disabled' : '') + '"><div class="text"><div class="title">' + title + '</div><div class="detail">' + detail + '</div></div>' +
    '<button class="switch" role="switch" aria-checked="' + checked + '" aria-label="' + esc(title) + '" data-action="' + action + '"' + (disabled ? ' disabled' : '') + '></button></div>'
}

function languageSetting() {
  const systemName = LANGUAGES.find(([code]) => code === SYSTEM_LANGUAGE)[1]
  const options = [['system', t.languageSystem(systemName)], ...LANGUAGES]
  return '<div class="setting"><div class="text"><div class="title">' + t.language + '</div></div>' +
    dropdown('language', t.language, options, state.prefs.language) + '</div>'
}

/** The account with the picture others see, which can be swapped for the GitHub one, an upload, or the initial. */
function profileCard(overview) {
  const account = overview.account
  const choices = [['github', t.avatarGithub], ['custom', t.avatarCustom, !account.hasCustomAvatar], ['initials', t.avatarInitials]]
  return '<section class="stack"><div class="account">' +
    '<label class="avatar-drop" title="' + esc(t.avatarChoose + ' ' + t.avatarDrop) + '">' + avatar(account.login, 56, account.avatarUrl) +
    '<input type="file" accept="image/png,image/jpeg,image/webp" data-change="avatar-file" hidden></label>' +
    '<div><div class="login">' + esc(account.login) + '</div>' +
    '<div class="muted small">' + (overview.uploadedAt ? t.lastUpload(ago(overview.uploadedAt)) : t.notUploaded) + '</div></div></div>' +
    (account.viaHerdr ? '<div class="muted small">' + t.viaHerdr + '</div>' : '') +
    '<div class="avatar-controls"><div class="title">' + t.avatarTitle + '</div>' +
    '<div class="line">' + segmented('avatar-choice', choices, account.avatarChoice) +
    '<label class="button">' + t.avatarChoose + '<input type="file" accept="image/png,image/jpeg,image/webp" data-change="avatar-file" hidden></label></div>' +
    '<div class="muted small">' + t.avatarHint + '</div></div></section>'
}

function settingsTab(overview) {
  const account = overview.account
  const alertsSetting = setting('toggle-alerts', t.alerts, t.alertsDetail, overview.alerts)
  if (!account) return signInCard(overview) + '<section class="stack">' + languageSetting() + alertsSetting + '</section>' + notice(t.privacyTitle, t.privacy)
  const deleteButtons = state.confirmingDelete
    ? '<button class="button danger solid" data-action="delete-confirm">' + t.confirmDelete + '</button><button class="button ghost" data-action="delete-cancel">' + t.cancel + '</button>'
    : '<button class="button danger" data-action="delete">' + t.deleteData + '</button>'
  return profileCard(overview) +
    '<section class="stack">' + languageSetting() + '</section>' +
    '<section class="stack">' +
    setting('toggle-listed', t.listed, t.listedDetail, account.listed) +
    setting('toggle-commits', t.shareCommits, t.shareCommitsDetail, account.shareCommits) +
    alertsSetting +
    setting('toggle-country', t.shareCountry, t.shareCountryDetail(account.country ? flag(account.country) + ' ' + esc(countryName(account.country)) : t.unknownCountry), account.shareCountry) +
    setting('toggle-flag', t.showFlag, t.showFlagDetail, account.showFlag && account.shareCountry, !account.shareCountry) + '</section>' +
    notice(t.privacyTitle, t.privacy) +
    '<div class="buttons"><button class="button" data-action="signout">' + t.signOut + '</button>' + deleteButtons + '</div>'
}

// ---- World map ----

/** Created the first time the country view shows, then moved into each redraw's slot. */
let worldMap = null

function placeMap() {
  const slot = document.getElementById('map-slot')
  if (!slot) return
  worldMap ??= createMap({
    layer: state.prefs.mapLayer,
    strings: t,
    format: { tokens, money, count, name: countryName, flag, familyLabel },
    onSelect: (code) => selectCountry(code, false),
    onLayerChange: (layer) => choose({ mapLayer: layer })
  })
  slot.replaceWith(worldMap.element)
  worldMap.update(state.countryBoard?.countries ?? [], state.overview.account?.country ?? null, state.selectedCountry)
}

/** Selecting the selected country again closes its card. From the map, the card is in view already;
 *  from a row further down, zoom the map to the country and scroll back up to it. */
function selectCountry(code, fromRow) {
  // Clicking the map again (a double-click zooms) keeps the country; its row and the card's close button toggle it.
  state.selectedCountry = fromRow && state.selectedCountry === code ? null : code
  render()
  if (!state.selectedCountry || !fromRow) return
  worldMap?.zoomTo(code)
  document.querySelector('.map-card')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
}

// ---- Frame ----

function footer(overview) {
  let status = overview.scannedAt ? t.updated(ago(overview.scannedAt)) : t.scanning
  if (overview.scanning) status = t.scanning
  else if (overview.pendingFiles > 0) status = t.pending(count(overview.pendingFiles))
  return '<footer><span class="status">' + esc(status) + '</span>' +
    '<button class="icon-button' + (overview.scanning ? ' spin' : '') + '" data-action="refresh" aria-label="' + t.refresh + '" title="' + t.refresh + '"' + (overview.scanning ? ' disabled' : '') + '>' + icon('refresh', 15) + '</button></footer>'
}

function render() {
  const overview = state.overview
  const app = document.getElementById('app')
  if (!overview) {
    app.innerHTML = '<main><div class="empty-text">' + t.scanning + '</div></main>'
    return
  }
  const tabs = [['usage', t.tabUsage], ['ranking', t.tabRanking], ['settings', t.tabSettings]]
  const body = { usage: usageTab, ranking: rankingTab, settings: settingsTab }[state.prefs.tab](overview)
  const errors = [overview.error, state.actionError].filter(Boolean).map((message) => notice(t.failed, message, 'error')).join('')
  app.innerHTML =
    '<header><div class="brand">' + icon('logo', 18) + 'AI Token Ranking' +
    (overview.weekRank ? '<span class="rank-pill num">' + t.weekRank(overview.weekRank) + '</span>' : '') + '</div>' +
    '<nav class="tabs" role="tablist">' + tabs.map(([id, label]) =>
      '<button class="tab" role="tab" data-action="tab" data-value="' + id + '" aria-selected="' + (state.prefs.tab === id) + '">' + icon(id, 15) + label + '</button>'
    ).join('') + '</nav></header>' +
    '<main>' + errors + body + '</main>' + footer(overview)
  placeMap()
  void fetchAvatars()
}

// ---- Talking to the worker ----

/** Asks the worker for pictures on screen that it has not fetched yet, then redraws with them. */
async function fetchAvatars() {
  const account = state.overview?.account
  const shown = [account?.avatarUrl, ...(state.board?.entries ?? []).map((entry) => entry.avatarUrl)]
  const urls = [...new Set(shown)].filter((url) => url && !requestedAvatars.has(url))
  if (urls.length === 0) return
  for (const url of urls) requestedAvatars.add(url)
  const pictures = await orca.plugin.request('avatars.get', { urls }).catch(() => ({}))
  if (Object.keys(pictures).length === 0) return
  Object.assign(state.avatars, pictures)
  render()
}

/** Crops the middle square of an image file to AVATAR_SIZE pixels and encodes it as WebP. */
async function squareImage(file) {
  const bitmap = await createImageBitmap(file)
  const side = Math.min(bitmap.width, bitmap.height)
  const canvas = document.createElement('canvas')
  canvas.width = AVATAR_SIZE
  canvas.height = AVATAR_SIZE
  canvas.getContext('2d').drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, AVATAR_SIZE, AVATAR_SIZE)
  const image = canvas.toDataURL('image/webp', 0.85)
  if ((image.length - image.indexOf(',') - 1) * 0.75 > AVATAR_MAX_BYTES) throw new Error('too large')
  return image
}

async function uploadAvatar(file) {
  if (!file) return
  let image
  try {
    image = await squareImage(file)
  } catch {
    state.actionError = t.avatarFailed
    render()
    return
  }
  await run('avatar.upload', { image })
}

/** Switches the panel's text, numbers and dates, and tells the worker for its status bar and notifications. */
function applyLanguage() {
  language = state.prefs.language === 'system' ? SYSTEM_LANGUAGE : matchLanguage(state.prefs.language)
  t = stringsFor(language)
  relative = new Intl.RelativeTimeFormat(language, { numeric: 'auto' })
  regionNames = new Intl.DisplayNames([language], { type: 'region' })
  document.documentElement.lang = language
  // The map keeps the strings it was made with, so the next redraw makes it again.
  worldMap = null
  void orca.plugin.request('language.set', { language }).catch(() => undefined)
}

async function loadBoard() {
  if (state.prefs.scope === 'countries') return loadCountries()
  const { period, family, metric, country } = state.prefs
  // Commits are ranked across all models only.
  const query = { period, family: metric === 'commits' ? 'all' : family, metric }
  if (state.boardDate) query.date = state.boardDate
  if (country !== 'all') query.country = country
  try {
    state.board = await orca.plugin.request('board.get', query)
    state.boardError = null
  } catch (failure) {
    state.boardError = failureText(failure)
  }
  render()
}

async function loadCountries() {
  const query = { period: state.prefs.period }
  if (state.boardDate) query.date = state.boardDate
  try {
    state.countryBoard = await orca.plugin.request('countries.get', query)
    state.boardError = null
  } catch (failure) {
    // A server without the country board answers 404.
    state.boardError = /HTTP 404|not_found|No such/i.test(failureText(failure)) ? t.countriesUnavailable : failureText(failure)
  }
  render()
}

async function run(name, input) {
  try {
    state.overview = await orca.plugin.request(name, input)
    state.actionError = null
  } catch (failure) {
    state.actionError = failureText(failure)
  }
  render()
}

function choose(changes) {
  Object.assign(state.prefs, changes)
  void orca.storage.set(PREFS_KEY, state.prefs).catch(() => undefined)
  render()
}

function chooseBoard(changes, boardDate = null) {
  state.boardDate = boardDate
  choose(changes)
  void loadBoard()
}

const shownBoard = () => (state.prefs.scope === 'countries' ? state.countryBoard : state.board)

const ACTIONS = {
  tab: (value) => choose({ tab: value }),
  period: (value) => chooseBoard({ period: value }),
  metric: (value) => chooseBoard({ metric: value }),
  scope: (value) => chooseBoard({ scope: value }),
  country: (value) => selectCountry(value, true),
  'country-ranking': (value) => chooseBoard({ scope: 'people', country: value }),
  prev: () => chooseBoard({}, shiftDay(shownBoard().periodFrom, -1)),
  next: () => chooseBoard({}, shiftDay(shownBoard().periodTo, 1)),
  refresh: () => run('overview.refresh'),
  signin: () => run('auth.start'),
  'cancel-signin': () => run('auth.cancel'),
  'open-github': () => orca.shell?.openExternal(state.overview.signIn.url),
  'toggle-listed': () => run('account.set', { listed: !state.overview.account.listed }),
  'toggle-commits': () => run('account.set', { shareCommits: !state.overview.account.shareCommits }),
  'toggle-country': () => run('account.set', { shareCountry: !state.overview.account.shareCountry }),
  'toggle-alerts': () => run('alerts.set', { on: !state.overview.alerts }),
  'toggle-flag': () => run('account.set', { showFlag: !state.overview.account.showFlag }),
  'avatar-choice': (value) => run('avatar.set', { choice: value }),
  signout: () => run('auth.signOut'),
  delete: () => { state.confirmingDelete = true; render() },
  'delete-cancel': () => { state.confirmingDelete = false; render() },
  'delete-confirm': () => { state.confirmingDelete = false; return run('account.delete') }
}

document.addEventListener('click', (event) => {
  const target = event.target.closest('[data-action]')
  if (!target || target.disabled) return
  void ACTIONS[target.dataset.action]?.(target.dataset.value)
})

document.addEventListener('change', (event) => {
  const target = event.target
  if (target.dataset.change === 'language') {
    state.prefs.language = target.value
    applyLanguage()
    choose({})
  }
  if (target.dataset.change === 'avatar-file') void uploadAvatar(target.files[0])
  if (target.dataset.change === 'family' || target.dataset.change === 'country') chooseBoard({ [target.dataset.change]: target.value })
})

// A picture dropped on your own picture in Settings becomes the uploaded one.
document.addEventListener('dragover', (event) => {
  if (event.target.closest('.avatar-drop')) event.preventDefault()
})
document.addEventListener('drop', (event) => {
  if (!event.target.closest('.avatar-drop')) return
  event.preventDefault()
  void uploadAvatar(event.dataTransfer.files[0])
})

orca.plugin.on('overview.changed', (overview) => {
  const previous = state.overview
  state.overview = overview
  render()
  if (previous?.account?.login !== overview.account?.login || previous?.uploadedAt !== overview.uploadedAt) void loadBoard()
})

const saved = await orca.storage.get(PREFS_KEY).catch(() => null)
if (saved && typeof saved === 'object') Object.assign(state.prefs, saved)
applyLanguage()
render()
state.overview = await orca.plugin.request('overview.get')
render()
void loadBoard()
// Keeps "updated 3 minutes ago" current.
setInterval(render, 30_000)
















