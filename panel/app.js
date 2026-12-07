// The League of Tokens panel: draws what the worker (src/worker.ts) reports and sends the person's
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
/** Ready-made pictures in panel/avatars/; picking one uploads it like a photo of your own. */
const AVATAR_TEMPLATES = [
  'knight', 'wizard', 'ninja', 'viking', 'archer', 'robot', 'pirate', 'king',
  'fox', 'cat', 'shiba', 'panda', 'rabbit', 'penguin', 'raccoon', 'tiger'
]
/** How many UTC days the record and the top-half shares look back. */
const HISTORY_DAYS = 20
/** Invite links open the server's invite page, which shows the code and how to join. */
const INVITE_ORIGIN = 'https://leagueoftokens.kohanacloud.com/join/'
/** The plugin's page on Orca's site, whose Open in Orca button shows it in Orca with its Update button. */
const PLUGIN_PAGE = 'https://orca.dev/plugins/quddlr9015/ai-token-ranking'
/** The desktop app's own updater (absent in Orca), from app/preload.cjs in the desktop app. */
const desktopApp = orca.desktopApp ?? null
const LEAGUE_ERRORS = ['no_league', 'league_full', 'too_many_leagues', 'bad_invite_code', 'bad_league_name', 'not_owner']

const state = {
  overview: null,
  board: null,
  boardError: null,
  countryBoard: null,
  selectedCountry: null,
  /** The signed-in user's leagues, null until asked for; the board of the chosen one. */
  leagues: null,
  leagueBoard: null,
  /** 'create' or 'join' while that window is open over the Ranking tab. */
  leagueDialog: null,
  /** What is typed in the league window, kept across redraws, and why the server refused it. */
  leagueDraft: '',
  leagueError: null,
  confirmingLeave: false,
  inviteCopied: false,
  /** A day inside the shown period; null shows the current one. */
  boardDate: null,
  /** By board ('all' or 'league:<id>'): the last HISTORY_DAYS day boards, oldest first (null if they failed), and this month's board. */
  history: {},
  seasons: {},
  historyError: null,
  /** The user's worldwide place in each of the last three months, null until asked for. */
  pastMonths: null,
  /** Days of the record opened to their full board. */
  expanded: new Set(),
  prefs: {
    tab: 'usage', scope: 'people', period: 'month', family: 'all', country: 'all', league: null, metric: 'tokens', mapLayer: 'usage',
    /** The record shows the worldwide board ('all') or the chosen league ('league'). */
    record: 'all',
    countryMeasure: 'total', language: 'system',
    /** 'system' follows Orca's or the system's appearance; 'light' and 'dark' keep that one. */
    theme: 'system'
  },
  /** Pictures as data URLs by their address; the panel cannot load remote images, so the worker fetches them. */
  avatars: {},
  confirmingDelete: false,
  /** Whether the character picker is open over the Settings tab. */
  avatarPicker: false,
  /** The username being typed in Settings, kept across redraws; null shows the account's. */
  loginDraft: null,
  loginError: null,
  actionError: null,
  /** In the desktop app: the downloaded update, { version, required }, or null. */
  appUpdate: null
}
/** Picture addresses already asked of the worker, so a failed one is not asked again on every redraw. */
const requestedAvatars = new Set()
/** Picture addresses drawn in the current redraw without the picture yet. */
const wantedAvatars = new Set()
/** What is being loaded now: 'leagues', 'months', or a board key. */
const loading = new Set()

const ICONS = {
  ranking: '<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/>',
  settings: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/>',
  left: '<path d="m15 18-6-6 6-6"/>',
  right: '<path d="m9 18 6-6-6-6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  close: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  github: '<path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4"/><path d="M9 18c-4.51 2-5-2-7-2"/>',
  lock: '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>'
}

const icon = (name, size = 16) =>
  '<svg width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICONS[name] + '</svg>'

const PROVIDER_NAMES = { github: 'GitHub', google: 'Google' }
/** Google's "G" in its own colours, as its sign-in guidelines ask. */
const GOOGLE_G = '<path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>' +
  '<path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>' +
  '<path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/>' +
  '<path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>'
const providerIcon = (provider, size = 15) => (provider === 'google'
  ? '<svg width="' + size + '" height="' + size + '" viewBox="0 0 48 48" aria-hidden="true">' + GOOGLE_G + '</svg>'
  : icon('github', size))
/** Same rule as the server: 3 to 39 letters, digits and hyphens, a letter or digit at each end. */
/** The server's rule: 2 to 39 letters of any language, digits and hyphens, starting and ending with a letter or digit. */
const LOGIN_PATTERN = /^[\p{L}\p{N}][\p{L}\p{M}\p{N}-]{0,37}[\p{L}\p{M}\p{N}]$/u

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
  if (url) wantedAvatars.add(url)
  let hash = 0
  for (const char of login) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  const color = AVATAR_COLORS[hash % AVATAR_COLORS.length]
  return '<span class="avatar" style="' + style + ';font-size:' + Math.round(size * 0.42) + 'px;background:' + color + '">' + esc(Array.from(login)[0] ?? '') + '</span>'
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
    '<button type="button" data-action="' + name + '" data-value="' + value + '" aria-pressed="' + (value === selected) + '"' + (disabled || off ? ' disabled' : '') + '>' + label + '</button>'
  ).join('') + '</div>'
}

function notice(title, body, tone = '') {
  return '<div class="notice ' + tone + '"><div class="title">' + esc(title) + '</div><div class="small">' + esc(body) + '</div></div>'
}

// ---- Tiers ----

/**
 * Tiers from lowest to highest, as in ranked games: a tier covers the top 'top' share of this month's worldwide board
 * (Gold is the top half, Challenger the top 1%). Names are t.tierNames in this order; the emblems are panel/tiers/<id>.png.
 * Each tier's colour is the CSS variable --tier-<id>, a darker shade in the light theme so its name stays readable.
 */
const TIERS = [
  { id: 'iron', top: 1 }, { id: 'bronze', top: 0.88 }, { id: 'silver', top: 0.7 }, { id: 'gold', top: 0.5 }, { id: 'platinum', top: 0.35 },
  { id: 'emerald', top: 0.22 }, { id: 'diamond', top: 0.12 }, { id: 'master', top: 0.06 }, { id: 'grandmaster', top: 0.03 }, { id: 'challenger', top: 0.01 }
]
const tierColor = (tier) => 'var(--tier-' + TIERS[tier].id + ')'
/** The lowest place a tier reaches on a board of 'participants'; first place always reaches every tier. */
const tierCutoff = (tier, participants) => Math.max(1, Math.floor(TIERS[tier].top * participants))
const tierOf = (rank, participants) => TIERS.findLastIndex((_, tier) => rank <= tierCutoff(tier, participants))
const tierName = (tier) => t.tierNames[tier]

/** A tier's emblem; null draws the unranked one. */
function emblem(tier, size, className = '') {
  const id = tier === null ? 'iron' : TIERS[tier].id
  return '<img class="emblem' + (tier === null ? ' unranked' : '') + (className ? ' ' + className : '') + '" src="tiers/' + id + '.png" width="' + size + '" height="' + size + '" alt="">'
}

/** Someone's tier from their place on this month's worldwide board, or null when that board does not list them. */
function tierFor(login) {
  const season = state.seasons.all
  if (!season) return null
  const rank = login === state.overview.account?.login ? season.mine?.rank : season.entries.find((entry) => entry.login === login)?.rank
  return rank ? tierOf(rank, season.participants) : null
}

/** A small emblem and the tier name, or nothing without a tier. */
function tierLabel(tier) {
  if (tier === null) return ''
  return '<span class="tier-label">' + emblem(tier, 14) + tierName(tier) + '</span>'
}


// ---- Record ----

/** A day card is blue when the rank is in the top half of that day's board, red otherwise. */
const isHigh = (rank, participants) => rank <= Math.ceil(participants / 2)
/** History and season boards are kept per board: the worldwide one, or a league's. */
const boardKey = (league) => (league ? 'league:' + league.id : 'all')
const recordKey = () => boardKey(state.prefs.record === 'league' ? currentLeague() : null)

const rankText = (rank) => t.rank(count(rank))
const monthLong = (day) => new Date(day + 'T00:00:00Z').toLocaleDateString(language, { month: 'long', timeZone: 'UTC' })
const monthShort = (day) => new Date(day + 'T00:00:00Z').toLocaleDateString(language, { month: 'short', timeZone: 'UTC' })
const dayWithWeekday = (day) =>
  new Date(day + 'T00:00:00Z').toLocaleDateString(language, { month: 'numeric', day: 'numeric', weekday: 'short', timeZone: 'UTC' })
const relativeDay = (day) => relative.format(Math.round((Date.parse(day) - Date.parse(todayUtc())) / DAY_MS), 'day')
const weekStartOf = (day) => shiftDay(day, -((new Date(day + 'T00:00:00Z').getUTCDay() + 6) % 7))

/** Two letters for a model: its line (Opus, Sonnet, Codex…) or else its first two letters. */
function modelChip(model, family) {
  const line = MODEL_LINES.find((name) => model.includes(name)) ?? model
  return '<span class="model-chip" style="--m:' + familyColor(family) + '" title="' + esc(model) + '">' + esc(line.slice(0, 1).toUpperCase() + line.slice(1, 2)) + '</span>'
}
const MODEL_LINES = ['opus', 'sonnet', 'haiku', 'codex', 'gpt', 'gemini', 'grok', 'deepseek', 'qwen', 'kimi', 'glm', 'mistral', 'llama']

/** The profile: picture, name, tiers of the last three months, and the button that scans and uploads again. */
function profileHeader(overview) {
  const account = overview.account
  const ownFlag = account.showFlag && account.shareCountry ? loginFlag(account.country) : ''
  const seasons = (state.pastMonths ?? []).filter((month) => month.rank).map((month) => {
    const past = tierOf(month.rank, month.participants)
    return '<span class="season">' + emblem(past, 16) + esc(monthShort(month.from)) + ' ' + tierName(past) + '</span>'
  }).join('')
  const busy = overview.scanning
  return '<section class="profile">' + emblem(tierFor(account.login), 150, 'ghost') +
    '<div class="p-row">' + avatar(account.login, 64, account.avatarUrl) +
    '<div class="p-text"><div class="p-name">' + esc(account.login) + ownFlag + '</div>' +
    (seasons ? '<div class="seasons">' + seasons + '</div>' : '') + '</div></div>' +
    '<div class="update-row"><button class="update" data-action="refresh"' + (busy ? ' disabled aria-busy="true"' : '') + '>' +
    icon('refresh', 13) + (busy ? t.updating : t.updateRecord) + '</button>' +
    '<span class="updated">' + esc(statusText(overview)) + '</span></div></section>'
}

/** Worldwide or the chosen league, once the user is in one. */
function recordModes() {
  const league = currentLeague()
  if (!league) return ''
  const onLeague = state.prefs.record === 'league'
  const size = (key) => (state.seasons[key] ? '<small class="num">' + count(state.seasons[key].participants) + '</small>' : '')
  return '<div class="modes" role="group">' +
    '<button data-action="record-scope" data-value="all" aria-pressed="' + !onLeague + '">' + t.globalLeague + size('all') + '</button>' +
    '<button data-action="record-scope" data-value="league" aria-pressed="' + onLeague + '">' + esc(league.name) + size(boardKey(league)) + '</button></div>'
}

/**
 * This month's tier from the place on the worldwide board, the share of the board at or above it, and the way to
 * the next tier: the tokens of whoever holds that tier's lowest place when the board lists them, else that place.
 */
function tierCard(overview) {
  const season = state.seasons.all
  const mine = season?.mine
  const head = '<h2>' + t.season(monthLong(todayUtc())) + '<small>' + t.globalLeague + '</small></h2>'
  const monthTokens = mine?.tokens ?? overview.month.tokens
  const sub = '<div class="tier-sub">' + t.tokensUnit('<span class="num">' + tokens(monthTokens) + '</span>') + '</div>'
  if (!mine?.rank) {
    return '<section class="card">' + head + '<div class="tier">' + emblem(null, 60) + '<div><div class="tier-name muted">' + t.unrankedTier + '</div>' + sub + '</div></div>' +
      '<p class="card-note">' + (overview.account ? t.unrankedNote : t.unrankedSignIn) + '</p></section>'
  }
  const tier = tierOf(mine.rank, season.participants)
  const share = Math.max(0.1, Math.round((mine.rank / season.participants) * 1000) / 10)
  let progress = '<div class="progress-text"><span>' + t.topTier + '</span></div>'
  if (tier < TIERS.length - 1) {
    const here = tierCutoff(tier, season.participants)
    const target = tierCutoff(tier + 1, season.participants)
    const filled = here === target ? 1 : (here - mine.rank + 1) / (here - target + 1)
    const holder = season.entries.find((entry) => entry.rank === target)
    const goal = holder ? t.toNextTier('<b>' + tierName(tier + 1) + '</b>', tokens(Math.max(0, holder.tokens - mine.tokens))) : t.toNextTierRank('<b>' + tierName(tier + 1) + '</b>', count(target))
    progress = '<div class="progress" style="--tier:' + tierColor(tier + 1) + ';--tier-dim:' + tierColor(tier) + '"><div class="progress-track"><i style="width:' + filled * 100 + '%"></i></div>' +
      '<div class="progress-text"><span>' + goal + '</span><span class="num">' + rankText(target) + '</span></div></div>'
  }
  return '<section class="card">' + head + '<div class="tier">' + emblem(tier, 60) +
    '<div><div class="tier-name" style="color:' + tierColor(tier) + '">' + tierName(tier) + '</div>' + sub + '</div>' +
    '<div class="tier-place"><span class="num">' + rankText(mine.rank) + '</span><small>' + t.of(count(season.participants)) + ' · ' + t.topShare(share) + '</small></div></div>' +
    progress + '<p class="card-note">' + t.tierRule + '</p></section>'
}

/** Each shown day, newest first, with the user's standing and the badges it earned. */
function matchesOf(days, overview) {
  const usage = new Map(overview.recent.map((day) => [day.day, day]))
  let best = 0
  let previousRank = null
  let streak = 0
  const list = days.map((board) => {
    const mine = board.mine?.rank ? board.mine : null
    const badges = []
    streak = mine ? streak + 1 : 0
    if (mine) {
      if (mine.rank === 1 && previousRank > 1) badges.push([t.badgeRetake, 'gold'])
      else if (previousRank && mine.rank < previousRank) badges.push([t.badgeClimb(previousRank - mine.rank), 'blue'])
      if (best > 0 && mine.tokens > best) badges.push([t.badgeBest, 'violet'])
      if (mine.commits > 0 && board.entries.every((entry) => entry.commits <= mine.commits)) badges.push([t.badgeCommits, 'green'])
      if (streak === 5 || streak === 10) badges.push([t.badgeStreak(streak), 'gray'])
      best = Math.max(best, mine.tokens)
      previousRank = mine.rank
    }
    return { day: board.periodFrom, board, mine, usage: usage.get(board.periodFrom), badges: badges.slice(0, 2) }
  })
  return list.reverse()
}

/** Boards up to this size get a bar per rank; larger ones only the figures. */
const HISTOGRAM_MAX = 10

function summaryCard(matches) {
  const played = matches.filter((match) => match.mine)
  const head = '<h2>' + t.recentDays(HISTORY_DAYS) + '<small>' + t.daysPlayed(played.length) + '</small></h2>'
  if (played.length === 0) return '<section class="card">' + head + '<div class="empty-text">' + t.noRecord + '</div></section>'
  const ranks = played.map((match) => match.mine.rank)
  const firsts = ranks.filter((rank) => rank === 1).length
  const average = ranks.reduce((sum, rank) => sum + rank, 0) / ranks.length
  const spent = played.reduce((sum, match) => sum + match.mine.tokens, 0)
  const cost = matches.reduce((sum, match) => sum + rankSplit(match.usage?.families).reduce((total, part) => total + part.cost, 0), 0)
  const figure = (label, value) => '<div><small>' + label + '</small><span class="num">' + value + '</span></div>'
  const size = Math.max(...played.map((match) => match.board.participants))
  let histogram = ''
  if (size <= HISTOGRAM_MAX) {
    const buckets = Array.from({ length: size }, (_, index) => ranks.filter((rank) => rank === index + 1).length)
    const peak = Math.max(...buckets)
    histogram = '<div class="hist" aria-hidden="true">' + buckets.map((times, index) =>
      '<span title="' + esc(rankText(index + 1) + ' · ' + times) + '"><i class="' + (isHigh(index + 1, size) ? '' : 'low') + '" style="height:' +
      Math.max(4, (times / peak) * 100) + '%"></i><em>' + (index + 1) + '</em></span>').join('') + '</div>'
  }
  return '<section class="card">' + head + '<div class="sum-figures">' + figure(t.tokens, tokens(spent)) + figure(t.cost, money(cost)) +
    figure(t.averageRankTitle, average.toFixed(1)) + '</div>' +
    '<div class="sum-line"><p><b>' + t.firsts(firsts) + '</b> · ' + t.bestRank(Math.min(...ranks)) + '</p>' + histogram + '</div>' +
    '<p class="card-note">' + t.dayColors + '</p></section>'
}

/** The three people the user is most evenly matched with, comparing daily tokens on days both ranked. */
function rivalsCard(days, key) {
  const me = state.overview.account.login
  const records = new Map()
  for (const board of days) {
    const mine = board.mine
    if (!mine?.rank) continue
    for (const entry of board.entries) {
      if (entry.login === me) continue
      const record = records.get(entry.login) ?? { entry, wins: 0, losses: 0 }
      if (mine.tokens > entry.tokens) record.wins++
      else record.losses++
      record.entry = entry
      records.set(entry.login, record)
    }
  }
  const rivals = [...records.values()]
    .filter((record) => record.wins + record.losses >= 3)
    .sort((a, b) => Math.abs(a.wins - a.losses) - Math.abs(b.wins - b.losses) || b.wins + b.losses - (a.wins + a.losses))
    .slice(0, 3)
  const rows = rivals.map(({ entry, wins, losses }) => {
    const rate = wins / (wins + losses)
    return '<div class="rival">' + avatar(entry.login, 26, entry.avatarUrl) +
      '<div class="who"><strong>' + esc(entry.login) + loginFlag(entry.country) + '</strong><small>' + tierLabel(tierFor(entry.login)) + '</small></div>' +
      '<span class="record num">' + t.winLoss(wins, losses) + '</span><span class="rate num ' + (rate >= 0.5 ? 'good' : 'bad') + '">' + Math.round(rate * 100) + '%</span></div>'
  }).join('')
  return '<section class="card"><h2>' + t.rivalsTitle + '<small>' + t.rivalsNote + '</small></h2>' +
    (rows || '<div class="empty-text small">' + t.noRivals + '</div>') + '</section>'
}

/** The days grouped by week (Monday first), newest first. */
function matchHistory(matches, label) {
  const thisWeek = weekStartOf(todayUtc())
  const weeks = []
  for (const match of matches) {
    const start = weekStartOf(match.day)
    if (weeks.at(-1)?.start !== start) weeks.push({ start, matches: [] })
    weeks.at(-1).matches.push(match)
  }
  return weeks.map((week) => {
    let title = shortDay(week.start) + ' – ' + shortDay(shiftDay(week.start, 6))
    if (week.start === thisWeek) title = t.thisWeek
    else if (week.start === shiftDay(thisWeek, -7)) title = t.lastWeek
    const played = week.matches.filter((match) => match.mine)
    const average = played.reduce((sum, match) => sum + match.mine.rank, 0) / Math.max(1, played.length)
    const firsts = played.filter((match) => match.mine.rank === 1).length
    return '<div class="week"><div class="week-head"><strong>' + title + '</strong>' +
      (played.length > 0 ? '<span class="num">' + t.weekSummary(played.length, firsts, average.toFixed(1)) + '</span>' : '') + '</div>' +
      week.matches.map((match) => matchCard(match, label)).join('') + '</div>'
  }).join('')
}

/** One day: the rank in colour (blue for the top half), tokens, badges, the top four and the full board on demand. */
function matchCard(match, label) {
  const left = '<span class="when">' + esc(relativeDay(match.day)) + '</span>'
  const date = '<span class="date">' + esc(dayWithWeekday(match.day)) + '</span>'
  if (!match.mine) {
    return '<article class="match idle"><div class="m-left"><span class="mode">' + t.rest + '</span>' + left + date + '</div>' +
      '<p class="idle-text">' + t.restText + '</p></article>'
  }
  const { mine, board } = match
  const account = state.overview.account
  const mineEntry = { rank: mine.rank, login: account.login, country: null, avatarUrl: account.avatarUrl, tokens: mine.tokens, commits: mine.commits }
  const firstFour = board.entries.slice(0, 4)
  const top = firstFour.some((entry) => entry.login === account.login) ? firstFour : [...firstFour.slice(0, 3), mineEntry]
  const players = top.map((entry) =>
    '<li class="' + (entry.login === account.login ? 'self' : '') + '"><em>' + entry.rank + '</em>' + avatar(entry.login, 14, entry.avatarUrl) +
    '<span>' + (entry.login === account.login ? t.you : esc(entry.login)) + '</span></li>').join('')
  const families = rankSplit(match.usage?.families)
  const cost = families.reduce((sum, part) => sum + part.cost, 0)
  const model = match.usage?.model ? modelChip(match.usage.model, families[0]?.family) : '<span class="model-chip empty"></span>'
  const badges = match.badges.map(([text, tone]) => '<span class="mbadge ' + tone + '">' + esc(text) + '</span>').join('')
  const expanded = state.expanded.has(match.day)
  let detail = ''
  if (expanded) {
    const shown = board.entries.slice(0, 10)
    const rows = shown.some((entry) => entry.login === account.login) ? shown : [...shown, mineEntry]
    const peak = Math.max(1, board.entries[0]?.tokens ?? mine.tokens)
    detail = '<div class="m-detail"><table><thead><tr><th>' + t.colRank + '</th><th>' + t.colPlayer + '</th><th>' + t.tokens + '</th><th>' + t.commits + '</th></tr></thead><tbody>' +
      rows.map((entry) =>
        '<tr class="' + (entry.login === account.login ? 'self' : '') + '"><td>' + entry.rank + '</td><td><span class="who">' + avatar(entry.login, 18, entry.avatarUrl) +
        '<span>' + esc(entry.login) + '</span></span></td><td><span class="bar" aria-hidden="true"><i style="width:' + (entry.tokens / peak) * 100 + '%"></i></span>' +
        tokens(entry.tokens) + '</td><td>' + count(entry.commits) + '</td></tr>').join('') + '</tbody></table></div>'
  }
  return '<article class="match' + (isHigh(mine.rank, board.participants) ? '' : ' low') + '" title="' + esc(t.of(count(board.participants)) + ' ' + rankText(mine.rank)) + '">' +
    '<div class="m-left"><span class="mode">' + esc(label) + '</span>' + left +
    '<span class="place num">' + rankText(mine.rank) + '</span>' + date + '</div>' +
    '<div class="m-main">' + model + '<div><div class="tokens num">' + tokens(mine.tokens) + '<small>' + t.tokens + '</small></div>' +
    '<div class="sub">' + money(cost) + ' · ' + t.commitCount(count(mine.commits)) + '</div></div>' +
    (badges ? '<div class="mbadges">' + badges + '</div>' : '') + '</div>' +
    '<ol class="m-players">' + players + '</ol>' +
    '<button class="m-toggle" data-action="expand" data-value="' + match.day + '" aria-expanded="' + expanded + '" aria-label="' + (expanded ? t.hideDay : t.showDay) + '">' + icon('down', 12) + '</button>' +
    detail + '</article>'
}

/** The models used most over the last 30 days. */
function modelsCard(overview) {
  const total = Math.max(1, overview.last30.tokens)
  const rows = overview.topModels.map((model) =>
    '<div class="model-row">' + modelChip(model.model, model.family) + '<div class="model-text"><strong>' + esc(model.model) + '</strong>' +
    '<small class="num">' + Math.round((model.tokens / total) * 100) + '%</small></div>' +
    '<div class="right"><span class="num">' + tokens(model.tokens) + '</span><small class="num">' + money(model.cost) + '</small></div></div>').join('')
  return '<section class="card"><h2>' + t.topModels + '</h2>' + (rows || '<div class="empty-text small">' + t.noUsage + '</div>') + '</section>'
}

function recordTab(overview) {
  if (!overview.account) return signInCard(overview) + tierCard(overview) + modelsCard(overview)
  const key = recordKey()
  const days = state.history[key]
  const parts = [profileHeader(overview), recordModes(), tierCard(overview)]
  if (state.historyError) parts.push(notice(t.boardFailed, state.historyError, 'error'))
  if (days) {
    const matches = matchesOf(days, overview)
    parts.push(summaryCard(matches), rivalsCard(days, key), matchHistory(matches, key === 'all' ? t.globalLeague : currentLeague().name))
  } else if (days === undefined) parts.push('<div class="empty-text">…</div>')
  parts.push(modelsCard(overview))
  return parts.join('')
}


// ---- Ranking ----

function signInCard(overview) {
  if (overview.signIn && !overview.signIn.link) return codeCard(overview.signIn)
  const buttons = overview.signInProviders.map((provider, index) =>
    '<button class="button' + (index === 0 ? ' primary' : '') + '" data-action="signin" data-value="' + provider + '">' +
    providerIcon(provider) + t.signInWith(PROVIDER_NAMES[provider]) + '</button>').join('')
  return '<div class="notice"><div class="title">' + t.joinTitle + '</div><div class="small muted">' + t.joinBody + '</div>' +
    '<div class="actions">' + buttons + '</div><div class="small muted scope-note">' + icon('lock', 12) + t.signInScope + '</div></div>'
}

/** The code to enter at GitHub or Google while a sign-in waits. */
function codeCard(signIn) {
  const name = PROVIDER_NAMES[signIn.provider]
  return '<div class="notice"><div class="title">' + t.codeOn(name) + '</div><div class="code">' + esc(signIn.userCode) + '</div>' +
    '<div class="muted small">' + esc(signIn.url) + '</div>' +
    '<div class="actions"><button class="button primary" data-action="open-signin">' + providerIcon(signIn.provider) + t.openSite(name) + '</button>' +
    '<button class="button ghost" data-action="cancel-signin">' + t.cancel + '</button>' +
    '<span class="muted small">' + t.waiting + '</span></div></div>'
}

/** Asks an account whose username the server made up to pick one; Settings has the field itself. */
function loginPrompt(overview) {
  const account = overview.account
  if (account?.loginSource !== 'generated' || state.prefs.tab === 'settings') return ''
  return '<div class="notice accent"><div class="title">' + t.loginPromptTitle + '</div><div class="small">' + esc(t.loginPromptBody(account.login)) + '</div>' +
    '<div class="actions"><button class="button primary" data-action="choose-login">' + t.chooseLogin + '</button></div></div>'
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

/** First, second and third from the left, each with their tier emblem. */
function podium(entries, me) {
  return '<div class="podium">' + [0, 1, 2].map((index) => {
    const entry = entries[index]
    const tier = tierFor(entry.login)
    return '<div class="pod' + (index === 0 ? ' first' : '') + (entry.login === me ? ' self' : '') + '"><span class="pos num">' + entry.rank + '</span>' +
      (tier === null ? '<span class="emblem-space"></span>' : emblem(tier, 46)) + '<div class="face">' + avatar(entry.login, 30, entry.avatarUrl) + '</div>' +
      '<strong>' + esc(entry.login) + loginFlag(entry.country) + '</strong><span class="amount num">' + amountOf(entry) + '</span>' +
      (tier === null ? '' : '<small style="color:' + tierColor(tier) + '">' + tierName(tier) + '</small>') + '</div>'
  }).join('') + '</div>'
}

function change(entry) {
  if (entry.previousRank === null) return '<span class="change new">' + t.newEntry + '</span>'
  const moved = entry.previousRank - entry.rank
  if (moved > 0) return '<span class="change up">▲' + moved + '</span>'
  if (moved < 0) return '<span class="change down">▼' + -moved + '</span>'
  return ''
}

/** One row of a ranking: place, person with tier and movement, the ranked amount and the estimated cost. */
function rankRow(entry, me, amount) {
  const movement = 'previousRank' in entry ? change(entry) : ''
  return '<div class="trow' + (entry.login === me ? ' self' : '') + '"><span class="pos num">' + (entry.rank ?? '–') + '</span>' +
    '<span class="who">' + avatar(entry.login, 28, entry.avatarUrl) + '<span class="who-text"><strong>' + esc(entry.login) + loginFlag(entry.country) +
    (entry.login === me ? '<span class="you">' + t.you + '</span>' : '') + '</strong>' +
    '<small>' + tierLabel(tierFor(entry.login)) + movement + '</small></span></span>' +
    '<span class="val num">' + amount + '</span><span class="val cost num">' + money(entry.cost) + '</span></div>'
}

function rankTable(entries, me) {
  return '<div class="rank-table"><div class="thead"><span>#</span><span>' + t.colPlayer + '</span><span>' + (state.prefs.metric === 'commits' ? t.commits : t.tokens) + '</span>' +
    '<span>' + t.cost + '</span></div>' + entries.map((entry) => rankRow(entry, me, amountOf(entry))).join('') + '</div>'
}


/** The AI a country uses most, with its share of the country's tokens as a whole percent. */
function leaderOf(entry) {
  const top = rankSplit(entry.families)[0]
  return top ? { family: top.family, label: familyLabel(top.family), share: Math.round(top.share * 100) } : null
}

/** The card under the map for the selected country, or for one the board does not list. */
function countryDetail(countryBoard, code) {
  const entry = countryBoard?.countries.find((item) => item.country === code)
  const place = countryBoard && rankedCountries(countryBoard).find((item) => item.country === code)?.rank
  const head = '<div class="detail-head"><span class="flag big" aria-hidden="true">' + flag(code) + '</span><div class="who"><div class="name">' + esc(countryName(code)) + '</div>' +
    (entry ? '<div class="muted small num">#' + place + ' · ' + t.members(count(entry.members)) + '</div>' : '') + '</div>' +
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
  const ranked = rankedCountries(countryBoard)
  const peak = ranked[0].tokens
  return '<div class="rows">' + ranked.map((entry) => {
    const leader = leaderOf(entry)
    const classes = 'row country' + (entry.country === mine ? ' mine' : '') + (entry.country === state.selectedCountry ? ' selected' : '')
    return '<div class="' + classes + '" data-action="country" data-value="' + entry.country + '"><span class="place num">' + entry.rank + '</span>' +
      '<span class="flag" aria-hidden="true">' + flag(entry.country) + '</span>' +
      '<div class="who"><div class="line"><span class="login">' + esc(countryName(entry.country)) +
      (entry.country === mine ? '<span class="you">' + t.yourCountry + '</span>' : '') + '</span>' +
      '<span class="amount num">' + tokens(entry.tokens) + entry.unit + '</span></div>' +
      '<div class="meter"><span style="width:' + (entry.tokens / peak) * 100 + '%;background:' + usageColor(usageStep(entry.tokens, peak)) + '"></span></div>' +
      '<div class="line muted small"><span>' + t.members(count(entry.members)) + (leader ? ' · ' + familyDot(leader.family) + t.mostUsed(leader.label, leader.share) : '') + '</span>' +
      '<span class="num">' + money(entry.cost) + entry.unit + '</span></div></div></div>'
  }).join('') + '</div>'
}

/**
 * The countries as ranked now: by their total, or by the average of their members, ranked again.
 * Per member, `tokens` and `cost` are each member's share and `unit` names that; the AI split stays as shares of the total.
 */
function rankedCountries(countryBoard) {
  if (state.prefs.countryMeasure !== 'perMember') return countryBoard.countries.map((entry) => ({ ...entry, unit: '' }))
  return countryBoard.countries
    .map((entry) => ({ ...entry, tokens: entry.tokens / entry.members, cost: entry.cost / entry.members, unit: t.perMemberUnit }))
    .sort((a, b) => b.tokens - a.tokens || a.country.localeCompare(b.country))
    .map((entry, index) => ({ ...entry, rank: index + 1 }))
}

function countriesView(overview) {
  const { countryBoard, prefs } = state
  const atCurrent = !countryBoard || countryBoard.periodTo >= todayUtc()
  const parts = ['<div class="controls bare"><div class="line">' +
    '<div class="period"><button class="icon-button" data-action="prev" aria-label="' + t.previous + '"' + (countryBoard ? '' : ' disabled') + '>' + icon('left', 15) + '</button>' +
    '<span class="label">' + (countryBoard ? periodLabel(countryBoard) : '…') + '</span>' +
    '<button class="icon-button" data-action="next" aria-label="' + t.next + '"' + (atCurrent ? ' disabled' : '') + '>' + icon('right', 15) + '</button></div>' +
    segmented('period', [['day', t.day], ['week', t.week], ['month', t.month]], prefs.period) + '</div>' +
    '<div class="line">' + segmented('country-measure', [['total', t.countryTotal], ['perMember', t.perMember]], prefs.countryMeasure) + '</div></div>']
  // The map shows even before totals arrive, in plain grey.
  parts.push('<div id="map-slot"></div>')
  if (state.selectedCountry) parts.push(countryDetail(countryBoard, state.selectedCountry))
  if (state.boardError) parts.push(notice(t.boardFailed, state.boardError, 'error'))
  if (countryBoard) parts.push('<section>' + countryRows(countryBoard, overview.account?.country) + '</section>', '<div class="muted small note">' + t.countriesRule(countryBoard.minMembers) + '</div>')
  return parts.join('')
}

function rankingTab(overview) {
  const scope = segmented('scope', [['people', t.people], ['countries', t.countries], ['leagues', t.leagues]], state.prefs.scope)
  if (state.prefs.scope === 'countries') return '<div class="scope">' + scope + '</div>' + countriesView(overview)
  if (state.prefs.scope === 'leagues') return '<div class="scope">' + scope + '</div>' + leaguesView(overview)
  const { board, prefs } = state
  const parts = ['<div class="scope">' + scope + '</div>']
  if (!overview.account) parts.push(signInCard(overview))
  else if (board) parts.push('<section>' + meCard(overview, board) + '</section>')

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
  parts.push(boardSection(board, familyDropdown() + dropdown('country', t.countryLabel, regions, prefs.country), countryNote))
  if (state.boardError) parts.push(notice(t.boardFailed, state.boardError, 'error'))
  return parts.join('')
}

function familyDropdown() {
  const byCommits = state.prefs.metric === 'commits'
  const families = [['all', t.allAis], ...FAMILY_IDS.map((family) => [family, familyLabel(family)])]
  return dropdown('family', 'AI', families, byCommits ? 'all' : state.prefs.family, byCommits)
}

/** A board with its filters, period and metric controls, podium and rows. */
function boardSection(board, filters, note) {
  const { prefs } = state
  const atCurrent = !board || board.periodTo >= todayUtc()
  const boardParts = ['<div class="controls"><div class="filters">' + filters + '</div>' +
    '<div class="line">' + segmented('period', [['day', t.day], ['week', t.week], ['month', t.month]], prefs.period) +
    segmented('metric', [['tokens', t.tokens], ['commits', t.commits]], prefs.metric) + '</div>' +
    '<div class="line"><div class="period"><button class="icon-button" data-action="prev" aria-label="' + t.previous + '"' + (board ? '' : ' disabled') + '>' + icon('left', 15) + '</button>' +
    '<span class="label">' + (board ? periodLabel(board) : '…') + '</span>' +
    '<button class="icon-button" data-action="next" aria-label="' + t.next + '"' + (atCurrent ? ' disabled' : '') + '>' + icon('right', 15) + '</button>' +
    (board ? '<span class="count num">' + t.ranked(count(board.participants)) + '</span>' : '') + '</div></div>' + note + '</div>']

  if (board) {
    const me = state.overview.account?.login
    if (board.entries.length === 0) boardParts.push('<div class="empty-text">' + t.emptyBoard + '</div>')
    else if (board.entries.length >= 3) boardParts.push(podium(board.entries, me), rankTable(board.entries, me))
    else boardParts.push(rankTable(board.entries, me))
  }
  return '<section class="board">' + boardParts.join('') + '</section>'
}

const currentLeague = () => state.leagues?.find((league) => league.id === state.prefs.league) ?? state.leagues?.[0] ?? null
const shownCode = (league) => league.inviteCode.slice(0, 4) + '-' + league.inviteCode.slice(4)

/** The leagues tab: an invitation to make or join one, or the chosen league with its invite and board. */
function leaguesView(overview) {
  if (!overview.account) return signInCard(overview)
  const error = state.boardError ? notice(t.boardFailed, state.boardError, 'error') : ''
  if (!state.leagues) return error || '<div class="empty-text">…</div>'
  const league = currentLeague()
  if (!league) {
    return '<section class="stack"><div class="title">' + t.leaguesTitle + '</div><div class="muted small">' + t.leaguesIntro + '</div>' +
      '<div class="avatar-buttons"><button class="button primary" data-action="league-dialog" data-value="create">' + t.leagueCreate + '</button>' +
      '<button class="button" data-action="league-dialog" data-value="join">' + t.leagueJoin + '</button></div></section>' + error
  }
  const choices = state.leagues.map((item) => [String(item.id), item.name + ' · ' + t.leagueMembers(count(item.members))])
  const iconButton = (action, value, name, label) =>
    '<button class="icon-button" data-action="' + action + '"' + (value ? ' data-value="' + value + '"' : '') + ' aria-label="' + label + '" title="' + label + '">' + icon(name, 16) + '</button>'
  const parts = ['<div class="league-head"><div class="league-pick">' + dropdown('league', t.leagues, choices, String(league.id)) +
    iconButton('league-copy', '', state.inviteCopied ? 'check' : 'link', t.leagueCopyLink) +
    iconButton('league-dialog', 'settings', 'settings', t.leagueSettings) +
    iconButton('league-dialog', 'create', 'plus', t.leagueAdd) + '</div>' +
    '<div class="muted small">' + (state.inviteCopied ? t.leagueCopied : t.leagueInvite + ' <span class="num">' + shownCode(league) + '</span>') + '</div></div>']
  const board = state.leagueBoard
  if (board) parts.push('<section>' + meCard(overview, board) + '</section>')
  parts.push(boardSection(board, familyDropdown(), ''))
  parts.push(error)
  return parts.join('')
}

/** The window over the Ranking tab for making a league, joining one with a code, or a league's settings. */
function leagueDialog() {
  if (state.leagueDialog === 'settings') return leagueSettings(currentLeague())
  const creating = state.leagueDialog === 'create'
  const hint = state.leagueError
    ? '<div class="small error-text">' + esc(state.leagueError) + '</div>'
    : '<div class="muted small">' + (creating ? t.leagueCreateHint : t.leagueJoinHint + ' ' + t.leagueVisibility) + '</div>'
  return '<div class="picker-backdrop"><form class="picker" data-form="league" role="dialog" aria-modal="true" aria-label="' + t.leaguesTitle + '">' +
    '<div class="picker-head">' + segmented('league-dialog', [['create', t.leagueCreate], ['join', t.leagueJoin]], state.leagueDialog) +
    '<button type="button" class="icon-button" data-action="overlay-close" aria-label="' + t.close + '">' + icon('close', 15) + '</button></div>' +
    '<input id="league-input" class="input" name="value" value="' + esc(state.leagueDraft) + '" maxlength="' + (creating ? 40 : 200) + '"' +
    ' placeholder="' + (creating ? t.leagueNamePlaceholder : t.leagueCodePlaceholder) + '" autocomplete="off" spellcheck="false" data-input="league">' +
    hint + '<button class="button primary" type="submit">' + (creating ? t.leagueCreate : t.leagueJoin) + '</button></form></div>'
}

/** A league's settings: its owner renames or deletes it, a member leaves it. */
function leagueSettings(league) {
  const leaveLabel = league.owner ? t.leagueDelete : t.leagueLeave
  const rename = league.owner
    ? '<label class="title small" for="league-input">' + t.leagueNamePlaceholder + '</label>' +
      '<div class="league-pick"><input id="league-input" class="input" name="value" value="' + esc(state.leagueDraft) + '" maxlength="40" autocomplete="off" spellcheck="false" data-input="league">' +
      '<button class="button" type="submit"' + (state.leagueDraft.trim() === league.name ? ' disabled' : '') + ' data-league-save>' + t.save + '</button></div>' +
      (state.leagueError ? '<div class="small error-text">' + esc(state.leagueError) + '</div>' : '')
    : '<div class="title">' + esc(league.name) + '</div>'
  const leave = state.confirmingLeave
    ? '<div class="small">' + (league.owner ? t.leagueDeleteConfirm : t.leagueLeaveConfirm)(esc(league.name)) + '</div>' +
      '<div class="danger-row"><button type="button" class="button ghost" data-action="league-leave-cancel">' + t.cancel + '</button>' +
      '<button type="button" class="button danger solid" data-action="league-leave-confirm">' + leaveLabel + '</button></div>'
    : '<div class="danger-row"><button type="button" class="button ghost danger" data-action="league-leave">' + leaveLabel + '</button></div>'
  return '<div class="picker-backdrop"><form class="picker" data-form="league" role="dialog" aria-modal="true" aria-label="' + t.leagueSettings + '">' +
    '<div class="picker-head">' + t.leagueSettings +
    '<button type="button" class="icon-button" data-action="overlay-close" aria-label="' + t.close + '">' + icon('close', 15) + '</button></div>' +
    rename + '<div class="muted small">' + t.leagueMembers(count(league.members)) + ' · ' + t.leagueInvite + ' <span class="num">' + shownCode(league) + '</span></div>' +
    '<div class="muted small">' + t.leagueVisibility + '</div>' +
    '<div class="picker-divider"></div>' + leave + '</form></div>'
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

function themeSetting() {
  return '<div class="setting"><div class="text"><div class="title">' + t.theme + '</div></div>' +
    segmented('theme', [['system', t.themeSystem], ['light', t.themeLight], ['dark', t.themeDark]], state.prefs.theme) + '</div>'
}

/** A chosen theme is set on the page; without one, the stylesheet follows the 'dark' class Orca or the app sets. */
function applyTheme() {
  if (state.prefs.theme === 'system') delete document.documentElement.dataset.theme
  else document.documentElement.dataset.theme = state.prefs.theme
}

/** The account with the picture others see, which can be swapped for the GitHub one, an upload, or the initial. */
function profileCard(overview) {
  const account = overview.account
  // The sign-in picture is GitHub's when a GitHub sign-in is linked, else Google's.
  const pictureFrom = account.identities.length === 0 || account.identities.some((identity) => identity.provider === 'github') ? 'github' : 'google'
  const choices = [['github', PROVIDER_NAMES[pictureFrom]], ['custom', t.avatarCustom, !account.hasCustomAvatar], ['initials', t.avatarInitials]]
  const draft = state.loginDraft ?? account.login
  return '<section class="stack"><div class="account">' +
    '<label class="avatar-drop" title="' + esc(t.avatarChoose + ' ' + t.avatarDrop) + '">' + avatar(account.login, 56, account.avatarUrl) +
    '<input type="file" accept="image/png,image/jpeg,image/webp" data-change="avatar-file" hidden></label>' +
    '<div><div class="login">' + esc(account.login) + '</div>' +
    '<div class="muted small">' + (overview.uploadedAt ? t.lastUpload(ago(overview.uploadedAt)) : t.notUploaded) + '</div></div></div>' +
    '<form class="login-form' + (account.loginSource === 'generated' ? ' needed' : '') + '" data-form="login">' +
    '<label class="title" for="login-input">' + t.loginTitle + '</label>' +
    '<div class="line"><input id="login-input" class="input" name="login" value="' + esc(draft) + '" maxlength="39" autocomplete="off" spellcheck="false" data-input="login">' +
    '<button class="button" type="submit"' + (draft === account.login ? ' disabled' : '') + '>' + t.save + '</button></div>' +
    '<div class="small ' + (state.loginError ? 'error-text' : 'muted') + '" data-login-hint>' + esc(state.loginError ?? t.loginHint) + '</div></form>' +
    '<div class="avatar-controls"><div class="title">' + t.avatarTitle + '</div>' +
    '<div class="line">' + segmented('avatar-choice', choices, account.avatarChoice) +
    '<div class="avatar-buttons"><button class="button" data-action="avatar-picker">' + t.avatarPick + '</button>' +
    '<label class="button">' + t.avatarChoose + '<input type="file" accept="image/png,image/jpeg,image/webp" data-change="avatar-file" hidden></label></div></div>' +
    '<div class="muted small">' + t.avatarHint + '</div></div></section>'
}

/** The ready-made pictures in a window over the panel; picking one or clicking outside closes it. */
function avatarPicker() {
  return '<div class="picker-backdrop"><div class="picker" role="dialog" aria-modal="true" aria-label="' + esc(t.avatarTemplates) + '">' +
    '<div class="picker-head">' + t.avatarTemplates +
    '<button class="icon-button" data-action="overlay-close" aria-label="' + t.close + '">' + icon('close', 15) + '</button></div>' +
    '<div class="avatar-templates">' + AVATAR_TEMPLATES.map((name) =>
      '<button data-action="avatar-template" data-value="' + name + '"><img src="avatars/' + name + '.jpg" alt=""></button>'
    ).join('') + '</div></div></div>'
}

/** The window open over the current tab, if any. */
function overlay() {
  if (state.avatarPicker && state.prefs.tab === 'settings') return avatarPicker()
  if (state.leagueDialog && state.prefs.tab === 'ranking') return leagueDialog()
  return ''
}

/** The sign-ins that open this account, with buttons to add the missing ones and remove extra ones. */
function connectionsCard(overview) {
  const { identities } = overview.account
  // Servers from before Google sign-in do not list them.
  if (identities.length === 0) return ''
  const rows = identities.map((identity) =>
    '<div class="identity">' + providerIcon(identity.provider, 18) +
    '<div class="text"><div class="title">' + PROVIDER_NAMES[identity.provider] + '</div><div class="detail">' + esc(identity.name ?? '') + '</div></div>' +
    (identities.length > 1
      ? '<button class="button ghost" data-action="remove-identity" data-value="' + identity.provider + '/' + esc(identity.subject) + '">' + t.disconnect + '</button>'
      : '') + '</div>').join('')
  const linked = new Set(identities.map((identity) => identity.provider))
  // While a code is shown, its card stands in for the buttons.
  const missing = overview.signIn ? [] : overview.signInProviders.filter((provider) => !linked.has(provider))
  const connect = missing.length === 0 ? '' : '<div class="buttons">' + missing.map((provider) =>
    '<button class="button" data-action="link" data-value="' + provider + '">' + providerIcon(provider) + t.connect(PROVIDER_NAMES[provider]) + '</button>').join('') + '</div>'
  const merge = overview.pendingMerge
    ? '<div class="notice accent"><div class="title">' + esc(t.mergeTitle(overview.pendingMerge.login)) + '</div><div class="small">' + esc(t.mergeBody(overview.pendingMerge.login)) + '</div>' +
      '<div class="actions"><button class="button primary" data-action="merge-confirm">' + t.mergeConfirm + '</button>' +
      '<button class="button ghost" data-action="merge-cancel">' + t.cancel + '</button></div></div>'
    : ''
  const code = overview.signIn?.link ? codeCard(overview.signIn) : ''
  return '<section class="stack"><div><div class="section-head"><span class="title">' + t.connections + '</span></div><div class="muted small">' + t.connectionsDetail + '</div></div>' +
    '<div class="identities">' + rows + '</div>' + connect + code + merge + '</section>'
}

/** The user's own row as others see it on the worldwide board this month; dimmed while hidden. */
function publicPreview(overview) {
  const account = overview.account
  const mine = state.seasons.all?.mine
  const entry = {
    rank: mine?.rank ?? null,
    login: account.login,
    avatarUrl: account.avatarUrl,
    country: account.showFlag && account.shareCountry ? account.country : null,
    cost: mine?.cost ?? overview.month.cost
  }
  return '<section class="preview' + (account.listed ? '' : ' off') + '"><small>' + t.previewTitle + '</small>' +
    rankRow(entry, account.login, tokens(mine?.tokens ?? overview.month.tokens)) +
    (account.listed ? '' : '<p>' + t.previewHidden + '</p>') + '</section>'
}

const groupTitle = (title) => '<h2 class="group-title">' + title + '</h2>'

function settingsTab(overview) {
  const account = overview.account
  const appGroup = groupTitle(t.groupApp) + '<section class="stack">' + setting('toggle-alerts', t.alerts, t.alertsDetail, overview.alerts) + themeSetting() + languageSetting() + '</section>'
  if (!account) return signInCard(overview) + appGroup + notice(t.privacyTitle, t.privacy)
  const deleteButtons = state.confirmingDelete
    ? '<button class="button danger solid" data-action="delete-confirm">' + t.confirmDelete + '</button><button class="button ghost" data-action="delete-cancel">' + t.cancel + '</button>'
    : '<button class="button danger" data-action="delete">' + t.deleteData + '</button>'
  return publicPreview(overview) +
    groupTitle(t.groupVisibility) + '<section class="stack">' +
    setting('toggle-listed', t.listed, t.listedDetail, account.listed) +
    setting('toggle-commits', t.shareCommits, t.shareCommitsDetail, account.shareCommits) +
    setting('toggle-country', t.shareCountry, t.shareCountryDetail(account.country ? flag(account.country) + ' ' + esc(countryName(account.country)) : t.unknownCountry), account.shareCountry) +
    setting('toggle-flag', t.showFlag, t.showFlagDetail, account.showFlag && account.shareCountry, !account.shareCountry) + '</section>' +
    appGroup +
    groupTitle(t.account) + profileCard(overview) + connectionsCard(overview) +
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
  const shown = state.countryBoard ? rankedCountries(state.countryBoard) : []
  worldMap.update(shown, state.overview.account?.country ?? null, state.selectedCountry)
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

function statusText(overview) {
  if (overview.scanning) return t.scanning
  if (overview.pendingFiles > 0) return t.pending(count(overview.pendingFiles))
  return overview.scannedAt ? t.updated(ago(overview.scannedAt)) : t.scanning
}

/**
 * A newer version: in the desktop app, one already downloaded, installed by restarting; in Orca, one its catalog
 * offers, updated from the plugin's page. Red when the server asks for it now.
 */
function updateBanner(overview) {
  const update = desktopApp ? state.appUpdate : overview.update
  if (!update) return ''
  const [title, action, label] = desktopApp
    ? [t.updateReady(update.version), 'app-restart', t.updateRestart]
    : [t.updateAvailable(update.version), 'plugin-update', t.updateOpen]
  const detail = [update.required ? t.updateRequired : '', desktopApp ? '' : t.updatePluginHint].filter(Boolean).join(' ')
  return '<div class="notice update-banner' + (update.required ? ' required' : '') + '"><div class="text"><div class="title">' + esc(title) + '</div>' +
    (detail ? '<div class="small">' + esc(detail) + '</div>' : '') + '</div>' +
    '<button class="button primary" data-action="' + action + '">' + label + '</button></div>'
}

function footer(overview) {
  return '<footer><span class="status">' + esc(statusText(overview)) + '</span>' +
    '<button class="icon-button' + (overview.scanning ? ' spin' : '') + '" data-action="refresh" aria-label="' + t.refresh + '" title="' + t.refresh + '"' + (overview.scanning ? ' disabled' : '') + '>' + icon('refresh', 15) + '</button></footer>'
}

function render() {
  const overview = state.overview
  const app = document.getElementById('app')
  if (!overview) {
    app.innerHTML = '<main><div class="empty-text">' + t.scanning + '</div></main>'
    return
  }
  wantedAvatars.clear()
  const tabs = [['usage', t.tabRecord], ['ranking', t.tabRanking], ['settings', t.tabSettings]]
  const body = { usage: recordTab, ranking: rankingTab, settings: settingsTab }[state.prefs.tab](overview)
  const errors = [overview.error, state.actionError].filter(Boolean).map((message) => notice(t.failed, message, 'error')).join('')
  // The record's profile has its own update button and status, so the footer would repeat them.
  const showFooter = !(state.prefs.tab === 'usage' && overview.account)
  // A redraw replaces every element; the field being typed in keeps its focus and caret.
  const focused = document.activeElement?.id ? document.activeElement : null
  const caret = focused && [focused.selectionStart, focused.selectionEnd]
  app.innerHTML =
    '<header><div class="brand"><img class="brand-logo" src="logo.png" alt="">League of Tokens' +
    (overview.weekRank ? '<span class="rank-pill num">' + t.weekRank(overview.weekRank) + '</span>' : '') + '</div>' +
    '<nav class="tabs" role="tablist">' + tabs.map(([id, label]) =>
      '<button class="tab" role="tab" data-action="tab" data-value="' + id + '" aria-selected="' + (state.prefs.tab === id) + '">' + label + '</button>'
    ).join('') + '</nav></header>' +
    '<main>' + updateBanner(overview) + errors + loginPrompt(overview) + body + '</main>' + (showFooter ? footer(overview) : '') + overlay()
  const refocus = focused && document.getElementById(focused.id)
  if (refocus) {
    refocus.focus()
    refocus.setSelectionRange?.(...caret)
  }
  placeMap()
  void fetchAvatars()
  loadMissing()
}

// ---- Talking to the worker ----

/** Asks the worker for pictures drawn in the last redraw that it has not fetched yet, then redraws with them. */
async function fetchAvatars() {
  const urls = [...wantedAvatars].filter((url) => !requestedAvatars.has(url))
  if (urls.length === 0) return
  for (const url of urls) requestedAvatars.add(url)
  const pictures = await orca.plugin.request('avatars.get', { urls }).catch(() => ({}))
  if (Object.keys(pictures).length === 0) return
  Object.assign(state.avatars, pictures)
  render()
}

/** Starts loading what the shown tab needs and does not have: leagues, the day boards and season board, past tiers. */
function loadMissing() {
  if (!state.overview.account) return
  if (state.leagues === null && !loading.has('leagues')) void loadLeagues()
  // The record needs its board's last days; tiers come from the worldwide board, so it is loaded whatever the tab shows.
  const key = state.prefs.tab === 'usage' ? recordKey() : null
  for (const needed of new Set(['all', key])) {
    if (needed && !(needed in state.history) && !loading.has(needed)) void loadHistory(needed)
  }
  if (state.prefs.tab === 'usage' && state.pastMonths === null && !loading.has('months')) void loadPastMonths()
}

async function loadLeagues() {
  loading.add('leagues')
  try {
    state.leagues = await orca.plugin.request('leagues.get')
    loading.delete('leagues')
    render()
  } catch {
    // Tried once; the Leagues view asks again and shows why it failed.
  }
}

/** The last HISTORY_DAYS day boards and this month's board of the worldwide board or a league. */
async function loadHistory(key) {
  loading.add(key)
  const season = { period: 'month', family: 'all', metric: 'tokens' }
  const history = { days: HISTORY_DAYS }
  // Orca refuses a request with an undefined field, so a league is only named when there is one.
  if (key !== 'all') {
    season.league = Number(key.slice('league:'.length))
    history.league = season.league
  }
  try {
    const [days, board] = await Promise.all([
      orca.plugin.request('history.get', history),
      orca.plugin.request('board.get', season)
    ])
    state.history[key] = days
    state.seasons[key] = board
    state.historyError = null
  } catch (failure) {
    // Null keeps it from being asked again on every redraw; a refresh or new upload clears it.
    state.history[key] = null
    state.historyError = failureText(failure)
  }
  loading.delete(key)
  render()
}

/** The user's worldwide place in each of the three months before this one, for the tiers under the name. */
async function loadPastMonths() {
  loading.add('months')
  const thisMonth = new Date(todayUtc().slice(0, 7) + '-01T00:00:00Z')
  const firsts = [1, 2, 3].map((back) =>
    new Date(Date.UTC(thisMonth.getUTCFullYear(), thisMonth.getUTCMonth() - back, 1)).toISOString().slice(0, 10))
  const boards = await Promise.all(firsts.map((date) =>
    orca.plugin.request('board.get', { period: 'month', family: 'all', metric: 'tokens', date }).catch(() => null)))
  state.pastMonths = firsts.map((from, index) => ({ from, rank: boards[index]?.mine?.rank ?? null, participants: boards[index]?.participants ?? 0 }))
  loading.delete('months')
  render()
}

/** Today's boards change with every upload; the worker keeps older days, so loading again is cheap. */
function forgetRecords() {
  state.history = {}
  state.seasons = {}
  state.historyError = null
}

/** Crops the middle square of an image file or loaded image to AVATAR_SIZE pixels and encodes it as WebP. */
async function squareImage(source) {
  const bitmap = await createImageBitmap(source)
  const side = Math.min(bitmap.width, bitmap.height)
  const canvas = document.createElement('canvas')
  canvas.width = AVATAR_SIZE
  canvas.height = AVATAR_SIZE
  canvas.getContext('2d').drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, AVATAR_SIZE, AVATAR_SIZE)
  const image = canvas.toDataURL('image/webp', 0.85)
  if ((image.length - image.indexOf(',') - 1) * 0.75 > AVATAR_MAX_BYTES) throw new Error('too large')
  return image
}

async function uploadAvatar(source) {
  if (!source) return
  let image
  try {
    image = await squareImage(source)
  } catch {
    state.actionError = t.avatarFailed
    render()
    return
  }
  await run('avatar.upload', { image })
}

async function uploadTemplate(name) {
  const image = new Image()
  image.src = 'avatars/' + name + '.jpg'
  await image.decode()
  await uploadAvatar(image)
}

async function saveLogin(login) {
  if (!LOGIN_PATTERN.test(login)) {
    state.loginError = t.loginInvalid
    render()
    return
  }
  try {
    state.overview = await orca.plugin.request('login.set', { login })
    state.loginDraft = null
    state.loginError = null
  } catch (failure) {
    const reason = failureText(failure)
    state.loginError = { login_taken: t.loginTaken, bad_login: t.loginInvalid }[reason.match(/login_taken|bad_login/)?.[0]] ?? reason
  }
  render()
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
  if (state.prefs.scope === 'leagues') return loadLeagueBoard()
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

/** Loads the user's leagues the first time, then the chosen league's board. */
async function loadLeagueBoard() {
  if (!state.overview?.account) return render()
  try {
    state.leagues ??= await orca.plugin.request('leagues.get')
    const league = currentLeague()
    if (league) {
      const { period, family, metric } = state.prefs
      const query = { period, family: metric === 'commits' ? 'all' : family, metric, league: league.id }
      if (state.boardDate) query.date = state.boardDate
      state.leagueBoard = await orca.plugin.request('board.get', query)
    }
    state.boardError = null
  } catch (failure) {
    state.boardError = failureText(failure)
  }
  render()
}

function openLeagueDialog(mode) {
  state.leagueDialog = mode
  state.leagueDraft = mode === 'settings' ? currentLeague().name : ''
  state.leagueError = null
  state.confirmingLeave = false
  render()
  document.getElementById('league-input')?.focus()
}

/** Makes, joins or renames a league from its window, then shows that league's board. */
async function submitLeague(value) {
  const mode = state.leagueDialog
  try {
    const requests = {
      create: () => orca.plugin.request('league.create', { name: value }),
      join: () => orca.plugin.request('league.join', { code: value }),
      settings: () => orca.plugin.request('league.rename', { id: currentLeague().id, name: value })
    }
    const league = await requests[mode]()
    state.leagueDialog = null
    state.leagueDraft = ''
    state.leagueError = null
    state.leagues = null
    chooseBoard({ scope: 'leagues', league: league.id })
  } catch (failure) {
    const reason = failureText(failure)
    const code = LEAGUE_ERRORS.find((name) => reason.includes(name))
    state.leagueError = code ? t.leagueErrors[code] : reason
    render()
  }
}

async function leaveLeague() {
  state.confirmingLeave = false
  state.leagueDialog = null
  try {
    await orca.plugin.request('league.leave', { id: currentLeague().id })
    state.leagues = null
    state.leagueBoard = null
    chooseBoard({ league: null })
  } catch (failure) {
    state.boardError = failureText(failure)
    render()
  }
}

/** Copies the invite link; where the clipboard is not offered, it is copied from a field made for that. */
async function copyInvite() {
  const link = INVITE_ORIGIN + shownCode(currentLeague())
  try {
    await navigator.clipboard.writeText(link)
  } catch {
    const field = document.createElement('textarea')
    field.value = link
    document.body.append(field)
    field.select()
    document.execCommand('copy')
    field.remove()
  }
  state.inviteCopied = true
  render()
  setTimeout(() => {
    state.inviteCopied = false
    render()
  }, 2000)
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

const shownBoard = () => ({ countries: state.countryBoard, leagues: state.leagueBoard })[state.prefs.scope] ?? state.board

const ACTIONS = {
  tab: (value) => choose({ tab: value }),
  theme: (value) => {
    state.prefs.theme = value
    applyTheme()
    choose({})
  },
  'record-scope': (value) => choose({ record: value }),
  expand: (day) => {
    if (state.expanded.has(day)) state.expanded.delete(day)
    else state.expanded.add(day)
    render()
  },
  period: (value) => chooseBoard({ period: value }),
  metric: (value) => chooseBoard({ metric: value }),
  scope: (value) => chooseBoard({ scope: value }),
  'country-measure': (value) => choose({ countryMeasure: value }),
  country: (value) => selectCountry(value, true),
  'country-ranking': (value) => chooseBoard({ scope: 'people', country: value }),
  prev: () => chooseBoard({}, shiftDay(shownBoard().periodFrom, -1)),
  next: () => chooseBoard({}, shiftDay(shownBoard().periodTo, 1)),
  refresh: async () => {
    await run('overview.refresh')
    forgetRecords()
    render()
  },
  signin: (provider) => run('auth.start', { provider }),
  link: (provider) => run('auth.start', { provider, link: true }),
  'cancel-signin': () => run('auth.cancel'),
  'open-signin': () => orca.shell?.openExternal(state.overview.signIn.url),
  'plugin-update': () => orca.shell?.openExternal(PLUGIN_PAGE),
  'app-restart': () => desktopApp.restart(),
  'merge-confirm': () => run('merge.confirm'),
  'merge-cancel': () => run('merge.cancel'),
  'remove-identity': (value) => {
    const slash = value.indexOf('/')
    return run('identity.remove', { provider: value.slice(0, slash), subject: value.slice(slash + 1) })
  },
  'choose-login': () => {
    choose({ tab: 'settings' })
    document.getElementById('login-input')?.focus()
  },
  'toggle-listed': () => run('account.set', { listed: !state.overview.account.listed }),
  'toggle-commits': () => run('account.set', { shareCommits: !state.overview.account.shareCommits }),
  'toggle-country': () => run('account.set', { shareCountry: !state.overview.account.shareCountry }),
  'toggle-alerts': () => run('alerts.set', { on: !state.overview.alerts }),
  'toggle-flag': () => run('account.set', { showFlag: !state.overview.account.showFlag }),
  'avatar-choice': (value) => run('avatar.set', { choice: value }),
  'avatar-picker': () => { state.avatarPicker = true; render() },
  'overlay-close': () => {
    state.avatarPicker = false
    state.leagueDialog = null
    render()
  },
  'avatar-template': (name) => {
    state.avatarPicker = false
    render()
    return uploadTemplate(name)
  },
  'league-dialog': (mode) => openLeagueDialog(mode),
  'league-copy': () => copyInvite(),
  'league-leave': () => { state.confirmingLeave = true; render() },
  'league-leave-cancel': () => { state.confirmingLeave = false; render() },
  'league-leave-confirm': () => leaveLeague(),
  signout: () => run('auth.signOut'),
  delete: () => { state.confirmingDelete = true; render() },
  'delete-cancel': () => { state.confirmingDelete = false; render() },
  'delete-confirm': () => { state.confirmingDelete = false; return run('account.delete') }
}

document.addEventListener('click', (event) => {
  // A click on the dimmed area around a window closes it.
  if (event.target.classList.contains('picker-backdrop')) return ACTIONS['overlay-close']()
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
  if (target.dataset.change === 'league') {
    state.confirmingLeave = false
    chooseBoard({ league: Number(target.value) })
  }
})

document.addEventListener('input', (event) => {
  if (event.target.dataset.input === 'league') {
    state.leagueDraft = event.target.value
    // In a league's settings, Save turns on once the name differs; a redraw here would be needless.
    const save = event.target.form.querySelector('[data-league-save]')
    if (save) save.disabled = event.target.value.trim() === currentLeague().name
    return
  }
  if (event.target.dataset.input !== 'login') return
  state.loginDraft = event.target.value
  state.loginError = null
  // Only the Save button and the hint change while typing; a full redraw here would be needless.
  const form = event.target.form
  form.querySelector('button').disabled = event.target.value === state.overview.account.login
  const hint = form.querySelector('[data-login-hint]')
  hint.className = 'small muted'
  hint.textContent = t.loginHint
})

document.addEventListener('submit', (event) => {
  if (event.target.dataset.form === 'league') {
    event.preventDefault()
    void submitLeague(new FormData(event.target).get('value').trim())
    return
  }
  if (event.target.dataset.form !== 'login') return
  event.preventDefault()
  void saveLogin(new FormData(event.target).get('login').trim().normalize('NFC'))
})

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && (state.avatarPicker || state.leagueDialog)) ACTIONS['overlay-close']()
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
  // Another account (or none) has other leagues and records.
  if (previous?.account?.login !== overview.account?.login) {
    state.leagues = null
    state.leagueBoard = null
    state.pastMonths = null
    loading.clear()
  }
  if (previous?.account?.login !== overview.account?.login || previous?.uploadedAt !== overview.uploadedAt) forgetRecords()
  render()
  if (previous?.account?.login !== overview.account?.login || previous?.uploadedAt !== overview.uploadedAt) void loadBoard()
})

const saved = await orca.storage.get(PREFS_KEY).catch(() => null)
if (saved && typeof saved === 'object') Object.assign(state.prefs, saved)
applyTheme()
applyLanguage()
render()
state.overview = await orca.plugin.request('overview.get')
if (desktopApp) {
  state.appUpdate = await desktopApp.update().catch(() => null)
  orca.plugin.on('app.update', (update) => {
    state.appUpdate = update
    render()
  })
}
render()
void loadBoard()
// Keeps "updated 3 minutes ago" current.
setInterval(render, 30_000)
















