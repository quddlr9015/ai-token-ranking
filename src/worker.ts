// The plugin's worker: scans the local Claude Code and Codex logs, prices them, uploads day totals
// to the Token Rank server once signed in, keeps the status bar item current and answers the panel.
// The status bar item makes Orca start this worker when the plugin is enabled and keep it running.
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import { ApiError, request } from './api'
import { costMicros, MAKERS, modelMaker, normalizeModel, totalTokens, type Maker, type PricingTable } from './pricing'
import type { Account, Board, BoardQuery, CountryBoard, DayUsage, Explorer, FamilySplit, FamilyUsage, ModelUsage, Overview, Period, Rival, Totals } from './protocol'
import { scan, type DayTotals, type ScanResult } from './scan'

const TOKEN_KEY = 'session-token'
// Renamed when the server's table gains makers, so a copy cached before is not used for a day.
const PRICING_KEY = 'pricing-makers'
/** day -> what was last uploaded for it, so unchanged older days are not sent again. */
const UPLOADED_KEY = 'uploaded-days'
const STATUS_ITEM = 'today'
/** The last week's rank and neighbours seen, to tell when someone passed or was passed. */
const RIVAL_KEY = 'rival-seen'
/** The month's AI makers already announced. */
const EXPLORER_KEY = 'explorer-seen'
const ALERTS_KEY = 'alerts'
/** Makers that count toward the explorer tally; "other" is not one AI. */
const NAMED_MAKERS = MAKERS.filter((maker) => maker !== 'other')
/** The last scan's day totals, shown right away after the worker restarts while a new scan runs. */
const LAST_SCAN_KEY = 'last-scan'
/** Set when the person signs out here, so the Herdr mod's session is no longer borrowed. */
const HERDR_SESSION_OFF_KEY = 'herdr-session-off'
// The Herdr mod signs in to the same server; its session works here too until this plugin has its own.
const HERDR_AUTH_FILE = join(homedir(), '.local', 'state', 'herdr-token-rank', 'auth.json')
const PRICING_MAX_AGE_MS = 24 * 60 * 60 * 1000
const AUTO_SYNC_MS = 10 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000
// The server keeps the last 40 UTC days; one fewer leaves room for a scan that ends at midnight.
const UPLOAD_DAYS = 39
const MAX_COMMITS_PER_UPLOAD = 5000

type StoredPricing = { fetchedAt: number; table: PricingTable }
type RivalSeen = { week: string; rank: number; above: string | null }
type ExplorerSeen = { month: string; used: string[] }
type DeviceFlow = { deviceCode: string; userCode: string; url: string; expiresAt: number; intervalMs: number }
type Standing = { rank: number | null; tokens: number; cost_usd: number; commits: number }

const utcDay = (ms: number) => new Date(ms).toISOString().slice(0, 10)
const emptyTotals = (): Totals => ({ tokens: 0, cost: 0, commits: 0 })
const message = (failure: unknown) => (failure instanceof Error ? failure.message : String(failure))
const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })
const korean = Intl.DateTimeFormat().resolvedOptions().locale.startsWith('ko')
const MAKER_LABELS: Record<Maker, string> = {
  claude: 'Claude', gpt: 'GPT', gemini: 'Gemini', grok: 'Grok', deepseek: 'DeepSeek', qwen: 'Qwen',
  kimi: 'Kimi', glm: 'GLM', mistral: 'Mistral', llama: 'Llama', other: 'Other'
}

/** Monday of the UTC week containing `day`. */
function weekStart(day: string): string {
  const date = new Date(day + 'T00:00:00Z')
  const sinceMonday = (date.getUTCDay() + 6) % 7
  return utcDay(date.getTime() - sinceMonday * DAY_MS)
}

export default function activate(orca: OrcaWorkerApi): void {
  let scanResult: ScanResult | null = null
  let scannedAt: number | null = null
  let scanning = false
  let error: string | null = null
  let pricing: PricingTable | null = null
  let account: Account | null = null
  let weekRank: number | null = null
  let weekTokens = 0
  let rival: Rival | null = null
  let alerts = true
  let uploadedAt: number | null = null
  let deviceFlow: DeviceFlow | null = null

  async function herdrToken(): Promise<string | null> {
    if ((await orca.storage.get(HERDR_SESSION_OFF_KEY)) === true) return null
    try {
      const auth = JSON.parse(await readFile(HERDR_AUTH_FILE, 'utf8')) as { token?: unknown }
      return typeof auth.token === 'string' ? auth.token : null
    } catch {
      return null
    }
  }

  async function token(): Promise<string | null> {
    return (await orca.secrets.get(TOKEN_KEY)) ?? (await herdrToken())
  }

  async function loadPricing(): Promise<PricingTable | null> {
    const stored = (await orca.storage.get(PRICING_KEY)) as StoredPricing | null
    if (stored && Date.now() - stored.fetchedAt < PRICING_MAX_AGE_MS) return stored.table
    try {
      const table = await request<PricingTable>('GET', '/v1/pricing')
      await orca.storage.set(PRICING_KEY, { fetchedAt: Date.now(), table } as never)
      return table
    } catch {
      return stored?.table ?? null
    }
  }

  async function loadAccount(sessionToken: string): Promise<void> {
    const me = await request<Standing & {
      user: { login: string; avatar_url: string | null; country?: string | null }
      settings: { listed: boolean; share_commits: boolean; share_country?: boolean; show_flag?: boolean }
    }>('GET', '/v1/me?period=week&metric=tokens', { token: sessionToken })
    account = {
      login: me.user.login,
      avatarUrl: me.user.avatar_url,
      listed: me.settings.listed,
      shareCommits: me.settings.share_commits,
      // Servers older than the country board answer neither field.
      shareCountry: me.settings.share_country ?? true,
      showFlag: me.settings.show_flag ?? false,
      country: me.user.country ?? null,
      viaHerdr: (await orca.secrets.get(TOKEN_KEY)) === null
    }
    weekRank = me.rank
    weekTokens = me.tokens
  }

  /** This week's neighbours, from the public board (its top 100). */
  async function loadRival(): Promise<void> {
    if (!weekRank) {
      rival = null
      return
    }
    const myRank = weekRank
    const board = await request<{ period: { key: string }; entries: { rank: number; login: string; tokens: number }[] }>(
      'GET', '/v1/leaderboard?period=week&metric=tokens'
    )
    const above = board.entries.find((entry) => entry.rank === myRank - 1)
    const below = board.entries.find((entry) => entry.rank === myRank + 1)
    rival = {
      rank: myRank,
      above: above ? { login: above.login, gap: Math.max(0, above.tokens - weekTokens) } : null,
      below: below ? { login: below.login, gap: Math.max(0, weekTokens - below.tokens) } : null
    }
    await announceRankChange(board.period.key, rival)
  }

  function notify(title: string, body: string): void {
    if (!alerts) return
    orca.log('notification: ' + title)
    void orca.host.call('notifications.show', { title, body }).catch((failure) => orca.log('notification: ' + message(failure)))
  }

  /** Compares with the rank last seen this week; the first look and a new week only remember. */
  async function announceRankChange(week: string, current: Rival): Promise<void> {
    const seen = (await orca.storage.get(RIVAL_KEY)) as RivalSeen | null
    await orca.storage.set(RIVAL_KEY, { week, rank: current.rank, above: current.above?.login ?? null })
    if (!seen || seen.week !== week || seen.rank === current.rank) return
    if (current.rank < seen.rank) {
      const passed = seen.above
      notify(
        korean ? '이번 주 ' + current.rank + '위로 올라섰어요' : 'Up to #' + current.rank + ' this week',
        korean ? (passed ? passed + '님을 추월했어요.' : '순위가 올랐어요.') : (passed ? 'You passed ' + passed + '.' : 'You moved up.')
      )
      return
    }
    const passer = current.above?.login ?? (korean ? '누군가' : 'Someone')
    const gap = compact.format(current.above?.gap ?? 0)
    notify(
      korean ? passer + '님이 나를 추월했어요' : passer + ' passed you',
      korean ? '지금 ' + current.rank + '위, ' + gap + ' 토큰 차이예요.' : 'You are #' + current.rank + ', ' + gap + ' tokens behind.'
    )
  }

  /** The named makers used this month, from the local scan. */
  function explorerOf(days: Record<string, { usage: { model: string }[] }>): Explorer {
    const month = utcDay(Date.now()).slice(0, 7)
    const used = new Set<Maker>()
    for (const [day, data] of Object.entries(days)) {
      if (!day.startsWith(month)) continue
      for (const row of data.usage) used.add(modelMaker(row.model))
    }
    return { used: NAMED_MAKERS.filter((maker) => used.has(maker)), total: NAMED_MAKERS.length }
  }

  /** Announces makers used for the first time this month; the first scan of a month only remembers. */
  async function announceNewMakers(explorer: Explorer): Promise<void> {
    const month = utcDay(Date.now()).slice(0, 7)
    const seen = (await orca.storage.get(EXPLORER_KEY)) as ExplorerSeen | null
    await orca.storage.set(EXPLORER_KEY, { month, used: explorer.used })
    if (!seen || seen.month !== month) return
    for (const maker of explorer.used.filter((item) => !seen.used.includes(item))) {
      const label = MAKER_LABELS[maker]
      notify(
        korean ? '새 AI 발견: ' + label : 'New AI: ' + label,
        korean ? '이번 달 ' + explorer.used.length + '번째로 써 본 AI예요.' : 'Your AI number ' + explorer.used.length + ' this month.'
      )
    }
  }

  async function forgetAccount(): Promise<void> {
    await orca.secrets.delete(TOKEN_KEY)
    await orca.storage.delete(UPLOADED_KEY)
    account = null
    weekRank = null
    rival = null
    uploadedAt = null
  }

  function overview(): Overview {
    const today = emptyTotals()
    const week = emptyTotals()
    const month = emptyTotals()
    const last30 = emptyTotals()
    const perDay = new Map<string, DayUsage>()
    const models = new Map<string, ModelUsage>()
    const now = Date.now()
    const todayDay = utcDay(now)
    const thisWeek = weekStart(todayDay)
    const thisMonth = todayDay.slice(0, 7)
    const since30 = utcDay(now - 29 * DAY_MS)
    const mix: Partial<Record<Maker, FamilyUsage>> = {}

    for (const [day, data] of Object.entries(scanResult?.days ?? {})) {
      const totals: Totals = { tokens: 0, cost: 0, commits: data.commits.length }
      const usage: DayUsage = { day, families: {} }
      for (const row of data.usage) {
        const tokens = totalTokens(row)
        const cost = pricing ? costMicros(pricing, row, day) / 1e6 : 0
        const family = modelMaker(row.model)
        totals.tokens += tokens
        totals.cost += cost
        const split = (usage.families[family] ??= { tokens: 0, cost: 0 })
        split.tokens += tokens
        split.cost += cost
        if (day >= since30) {
          const share = (mix[family] ??= { tokens: 0, cost: 0 })
          share.tokens += tokens
          share.cost += cost
          const model = normalizeModel(row.model)
          const known = models.get(model) ?? { model, family, tokens: 0, cost: 0 }
          known.tokens += tokens
          known.cost += cost
          models.set(model, known)
        }
      }
      perDay.set(day, usage)
      const ranges = [[today, day === todayDay], [week, day >= thisWeek], [month, day.startsWith(thisMonth)], [last30, day >= since30]] as const
      for (const [range, inRange] of ranges) {
        if (!inRange) continue
        range.tokens += totals.tokens
        range.cost += totals.cost
        range.commits += totals.commits
      }
    }

    return {
      scannedAt,
      scanning,
      pendingFiles: scanResult?.pendingFiles ?? 0,
      error,
      today,
      week,
      month,
      last30,
      recent: Array.from({ length: 30 }, (_, index) => {
        const day = utcDay(now - (29 - index) * DAY_MS)
        return perDay.get(day) ?? { day, families: {} }
      }),
      topModels: [...models.values()].sort((a, b) => b.tokens - a.tokens).slice(0, 5),
      mix: Object.entries(mix)
        .map(([family, usage]) => ({ family: family as Maker, ...usage }))
        .sort((a, b) => b.tokens - a.tokens),
      account,
      weekRank,
      rival,
      explorer: explorerOf(scanResult?.days ?? {}),
      alerts,
      uploadedAt,
      signIn: deviceFlow ? { userCode: deviceFlow.userCode, url: deviceFlow.url } : null
    }
  }

  async function updateStatusBar(current: Overview): Promise<void> {
    const parts = [compact.format(current.today.tokens), '$' + current.today.cost.toFixed(2)]
    if (current.weekRank) parts.push('#' + current.weekRank + (current.rival?.above ? ' ▲' + compact.format(current.rival.above.gap) : ''))
    const above = current.rival?.above
    const chase = above
      ? (korean ? ' · ' + above.login + '님까지 ' + compact.format(above.gap) : ' · ' + compact.format(above.gap) + ' to pass ' + above.login)
      : ''
    const tooltip = korean
      ? '오늘 ' + parts[0] + ' 토큰, 추정 ' + parts[1] + (current.weekRank ? ' · 이번 주 ' + current.weekRank + '위' : '') + chase + ' · 누르면 새로고침'
      : 'Today ' + parts[0] + ' tokens, ' + parts[1] + ' estimated' + (current.weekRank ? ' · #' + current.weekRank + ' this week' : '') + chase + ' · click to refresh'
    await orca.host
      .call('statusBar.update', {
        id: STATUS_ITEM,
        text: current.scannedAt === null ? '…' : parts.join(' · '),
        tone: current.error ? 'warning' : 'neutral',
        tooltip: current.error ? current.error.slice(0, 256) : tooltip
      })
      .catch((failure) => orca.log('status bar: ' + message(failure)))
  }

  const publish = (): Overview => {
    const current = overview()
    orca.panels.post('overview.changed', current as never)
    void updateStatusBar(current)
    return current
  }

  /** Today and yesterday always (they are still growing), older days only when they changed since their last upload. */
  /**
   * The tools the server accepts rows from. A server from before OpenCode and Gemini CLI support
   * answers no list and refuses their rows, so only Claude Code and Codex rows go to it.
   */
  async function serverProviders(): Promise<Set<string>> {
    const health = await request<{ providers?: string[] }>('GET', '/v1/health').catch(() => ({ providers: undefined }))
    return new Set(health.providers ?? ['claude', 'codex'])
  }

  async function upload(sessionToken: string, result: ScanResult): Promise<void> {
    const accepted = await serverProviders()
    const sent = ((await orca.storage.get(UPLOADED_KEY)) ?? {}) as Record<string, string>
    const growing = new Set([utcDay(Date.now()), utcDay(Date.now() - DAY_MS)])
    const oldest = utcDay(Date.now() - UPLOAD_DAYS * DAY_MS)
    const signatures: Record<string, string> = {}
    let commitRoom = MAX_COMMITS_PER_UPLOAD
    const days: (DayTotals & { day: string })[] = []
    for (const [day, everything] of Object.entries(result.days).sort(([a], [b]) => b.localeCompare(a))) {
      if (day < oldest) continue
      const data = { ...everything, usage: everything.usage.filter((row) => accepted.has(row.provider)) }
      // "makers:" changes whenever the server starts keeping something new per day, so every day goes up once more.
      const signature = 'makers:' + JSON.stringify(data)
      signatures[day] = signature
      if (!growing.has(day) && sent[day] === signature) continue
      const commits = data.commits.slice(0, commitRoom)
      commitRoom -= commits.length
      days.push({ day, usage: data.usage, commits })
    }
    if (days.length > 0) {
      await request('POST', '/v1/usage', { token: sessionToken, body: { device_id: result.deviceId, days } })
    }
    await orca.storage.set(UPLOADED_KEY, signatures)
    uploadedAt = Date.now()
  }

  async function sync(): Promise<Overview> {
    if (scanning) return overview()
    scanning = true
    error = null
    publish()
    try {
      pricing = await loadPricing()
      scanResult = await scan()
      scannedAt = Date.now()
      await announceNewMakers(explorerOf(scanResult.days))
      await orca.storage.set(LAST_SCAN_KEY, { scannedAt, result: scanResult } as never)
      const sessionToken = await token()
      if (sessionToken) {
        try {
          await upload(sessionToken, scanResult)
          await loadAccount(sessionToken)
          await loadRival().catch((failure) => orca.log('rival: ' + message(failure)))
        } catch (failure) {
          if (failure instanceof ApiError && failure.status === 401) await forgetAccount()
          else error = message(failure)
        }
      }
    } catch (failure) {
      error = message(failure)
    } finally {
      scanning = false
    }
    // A large first history is read in several runs; continue right away until it is done.
    if (!error && scanResult && scanResult.pendingFiles > 0) setTimeout(() => void sync(), 1000)
    return publish()
  }

  async function pollSignIn(flow: DeviceFlow): Promise<void> {
    let intervalMs = flow.intervalMs
    while (deviceFlow === flow && Date.now() < flow.expiresAt) {
      await new Promise((resolve) => setTimeout(resolve, intervalMs))
      if (deviceFlow !== flow) return
      try {
        const reply = await request<{ status: string; token?: string }>(
          'POST', '/v1/auth/token', { body: { device_code: flow.deviceCode } }
        )
        if (reply.status === 'slow_down') intervalMs += 5000
        if (reply.status === 'ok' && reply.token) {
          await orca.secrets.set(TOKEN_KEY, reply.token)
          await orca.storage.delete(HERDR_SESSION_OFF_KEY)
          deviceFlow = null
          await sync()
          return
        }
        if (reply.status === 'expired' || reply.status === 'denied') break
      } catch (failure) {
        error = message(failure)
        break
      }
    }
    if (deviceFlow === flow) deviceFlow = null
    publish()
  }

  async function signedIn(): Promise<string> {
    const sessionToken = await token()
    if (!sessionToken) throw new ApiError(401, 'unauthorized', 'Sign in with GitHub first.')
    return sessionToken
  }

  orca.commands.register('ai-token-ranking.refresh', async () => {
    await sync()
    return 'AI Token Ranking refreshed'
  })

  orca.panels.handle('overview.get', () => overview())

  orca.panels.handle('overview.refresh', () => sync())

  orca.panels.handle('board.get', async ({ period, family, metric, date }: BoardQuery) => {
    // Servers from before every maker had a board call GPT "codex"; newer ones accept that name too.
    const query = new URLSearchParams({ period, family: family === 'gpt' ? 'codex' : family, metric })
    if (date) query.set('date', date)
    const sessionToken = await token()
    type Entry = { rank: number; previous_rank: number | null; login: string; country?: string | null; tokens: number; cost_usd: number; commits: number }
    const [board, mine] = await Promise.all([
      request<{ period: { from: string; to: string }; participants: number; entries: Entry[] }>('GET', '/v1/leaderboard?' + query),
      sessionToken
        ? request<Standing>('GET', '/v1/me?' + query, { token: sessionToken }).catch(() => null)
        : Promise.resolve(null)
    ])
    const result: Board = {
      periodFrom: board.period.from,
      periodTo: board.period.to,
      participants: board.participants,
      entries: board.entries.map((entry) => ({
        rank: entry.rank,
        previousRank: entry.previous_rank,
        login: entry.login,
        country: entry.country ?? null,
        tokens: entry.tokens,
        cost: entry.cost_usd,
        commits: entry.commits
      })),
      mine: mine && { rank: mine.rank, tokens: mine.tokens, cost: mine.cost_usd, commits: mine.commits }
    }
    return result
  })

  orca.panels.handle('countries.get', async ({ period, date }: { period: Period; date?: string }) => {
    const query = new URLSearchParams({ period })
    if (date) query.set('date', date)
    type Side = { tokens: number; cost_usd: number }
    const reply = await request<{
      period: { from: string; to: string }
      min_members: number
      countries: { rank: number; country: string; members: number; tokens: number; cost_usd: number; families: Record<string, Side> }[]
    }>('GET', '/v1/countries?' + query)
    const result: CountryBoard = {
      periodFrom: reply.period.from,
      periodTo: reply.period.to,
      minMembers: reply.min_members,
      countries: reply.countries.map((entry) => ({
        rank: entry.rank,
        country: entry.country,
        members: entry.members,
        tokens: entry.tokens,
        cost: entry.cost_usd,
        families: Object.fromEntries(
          Object.entries(entry.families).map(([family, side]) => [family, { tokens: side.tokens, cost: side.cost_usd }])
        ) as FamilySplit
      }))
    }
    return result
  })

  orca.panels.handle('auth.start', async () => {
    const reply = await request<{
      device_code: string
      user_code: string
      verification_uri: string
      expires_in: number
      interval: number
    }>('POST', '/v1/auth/device')
    const flow: DeviceFlow = {
      deviceCode: reply.device_code,
      userCode: reply.user_code,
      url: reply.verification_uri,
      expiresAt: Date.now() + reply.expires_in * 1000,
      intervalMs: Math.max(reply.interval, 5) * 1000
    }
    deviceFlow = flow
    void pollSignIn(flow)
    return publish()
  })

  orca.panels.handle('auth.cancel', () => {
    deviceFlow = null
    return publish()
  })

  orca.panels.handle('auth.signOut', async () => {
    // Only this plugin's own session is ended on the server; a borrowed Herdr session keeps working in Herdr.
    const ownToken = await orca.secrets.get(TOKEN_KEY)
    if (ownToken) await request('POST', '/v1/auth/logout', { token: ownToken }).catch(() => undefined)
    await orca.storage.set(HERDR_SESSION_OFF_KEY, true)
    await forgetAccount()
    deviceFlow = null
    return publish()
  })

  orca.panels.handle('account.set', async ({ listed, shareCommits, shareCountry, showFlag }: { listed?: boolean; shareCommits?: boolean; shareCountry?: boolean; showFlag?: boolean }) => {
    const body: Record<string, boolean> = {}
    if (listed !== undefined) body.listed = listed
    if (shareCommits !== undefined) body.share_commits = shareCommits
    if (shareCountry !== undefined) body.share_country = shareCountry
    if (showFlag !== undefined) body.show_flag = showFlag
    await request('PATCH', '/v1/me', { token: await signedIn(), body })
    // The server forgets the country when sharing is turned off and records it again on the next upload.
    if (account) {
      account = {
        ...account,
        listed: listed ?? account.listed,
        shareCommits: shareCommits ?? account.shareCommits,
        shareCountry: shareCountry ?? account.shareCountry,
        showFlag: showFlag ?? account.showFlag,
        country: shareCountry === false ? null : account.country
      }
    }
    // Turning commit sharing back on has to send the commits again.
    if (shareCommits) await orca.storage.delete(UPLOADED_KEY)
    return publish()
  })

  orca.panels.handle('alerts.set', async ({ on }: { on: boolean }) => {
    alerts = on
    await orca.storage.set(ALERTS_KEY, on)
    return publish()
  })

  orca.panels.handle('account.delete', async () => {
    await request('DELETE', '/v1/me', { token: await signedIn() })
    await forgetAccount()
    return publish()
  })

  void (async () => {
    alerts = (await orca.storage.get(ALERTS_KEY)) !== false
    const last = (await orca.storage.get(LAST_SCAN_KEY)) as { scannedAt: number; result: ScanResult } | null
    if (last) {
      scanResult = last.result
      scannedAt = last.scannedAt
    }
    pricing = await loadPricing()
    publish()
    const sessionToken = await token()
    if (sessionToken) await loadAccount(sessionToken).catch(() => undefined)
    await sync()
  })()
  setInterval(() => void sync(), AUTO_SYNC_MS)
}














