/**
 * 会话面板（dsh-workspace-board）——纯逻辑层。
 *
 * 这里只做数据投影：把 Host 的会话列表 + 工作区注册表 + 状态表，
 * 投影成三种视图所需的行模型。不含 React、不含 DOM、不含 Host 调用。
 *
 * 视图三种：
 *   skeleton —— 每个工作区一组，组内「全部进行中/待回答 + 最近 1 条空闲」
 *   timeline —— 跨工作区的单条时间线，按最近活跃倒序
 *   filtered —— 单个工作区的全部会话（与 timeline 同构，只是过滤）
 *
 * 文案纪律：本层不写任何中文/英文文案，全部经调用方传入的字典函数 t 取。
 */

// ---------------------------------------------------------------------------
// 类型
// ---------------------------------------------------------------------------

/**
 * 一条会话的展示事实（与 Host 的 SessionSummary 对齐，只取本插件用到的字段）。
 * @typedef {object} SessionFact
 * @property {string} id - 会话标识
 * @property {string} title - 展示标题（空串表示未命名）
 * @property {number} updatedAt - 最后活跃时间（epoch ms）
 * @property {string} [cwd] - 会话工作目录
 * @property {boolean} blank - 是否是「新会话」占位
 * @property {string} [origin] - 来源；'subagent' 的会话不进入列表
 * @property {boolean} [running] - Host 会话摘要里的运行标记（状态表未 baseline 时的兜底）
 */

/**
 * 一个工作区的展示事实。
 * @typedef {object} WorkspaceFact
 * @property {string} id - 工作区标识
 * @property {string} title - 展示标题
 * @property {string} path - 主机目录路径
 * @property {readonly string[]} sessionIds - 归属会话（Host 顺序）
 */

/**
 * 一个会话的实时状态。
 * @typedef {object} StatusFact
 * @property {boolean} [running] - 是否在跑
 * @property {string} [pendingKind] - 待你处理的交互类型
 * @property {boolean} [completionUnread] - 是否有未读完成提醒
 */

/**
 * 字典函数：键 → 文案（语言由调用方决定）。
 * @typedef {(key: string, params?: object) => string} DictFn
 */

/** 「未分组」组的内部标识（不属于任何工作区的会话）。 */
export const UNGROUPED_ID = '__ungrouped__'

/** 三种状态的展示语义。 */
export const SESSION_STATE = {
  /** 空闲：不画任何标记。 */
  IDLE: 'idle',
  /** 进行中：同心环。 */
  RUNNING: 'running',
  /** 待回答：实心点 + 柔光。 */
  PENDING: 'pending',
}

/** 待你处理的交互类型白名单（与出厂 tree.ts 的 visiblePendingKind 一致）。 */
const PENDING_KINDS = new Set(['approval', 'plan-review', 'question'])

/** 时间范围筛选项。labelKey 是字典键的后半段（'range.' + labelKey）。 */
export const TIME_RANGES = {
  all: { id: 'all', labelKey: 'all' },
  today: { id: 'today', labelKey: 'today' },
  week: { id: 'week', labelKey: 'week' },
  month: { id: 'month', labelKey: 'month' },
  older: { id: 'older', labelKey: 'older' },
}

/** 时间范围的固定顺序（菜单里 3 列两行）。 */
export const TIME_RANGES_ORDER = ['all', 'today', 'week', 'month', 'older']

/**
 * 时间线分段标题的字典键。
 * 值形如 'bucket.today'（点号是键里的真实字符），由 deriveTimeline 经 t 翻译。
 */
export const TIMELINE_BUCKETS = {
  today: 'bucket.today',
  yesterday: 'bucket.yesterday',
  week: 'bucket.week',
  month: 'bucket.month',
  older: 'bucket.older',
}

// ---------------------------------------------------------------------------
// 纯函数：状态与时间
// ---------------------------------------------------------------------------

/**
 * 判定一条会话的展示状态。待回答优先于进行中。
 *
 * runningFallback 是「状态表里没有 running 字段」时的兜底判定：
 * status 缺失、或 status.running 为 undefined 且 runningFallback === true → 进行中。
 * running 字段明确为 false 时永远不算进行中（兜底不再生效）。
 * 不传第二参数时与旧行为完全一致。
 *
 * @param {StatusFact | undefined | null} status - 实时状态
 * @param {boolean} [runningFallback] - status.running 缺失时是否按进行中处理
 * @returns {string} SESSION_STATE 之一
 */
export function sessionState(status, runningFallback) {
  const hasStatus = status !== undefined && status !== null
  if (hasStatus && typeof status.pendingKind === 'string' && PENDING_KINDS.has(status.pendingKind)) {
    return SESSION_STATE.PENDING
  }
  const running = hasStatus ? status.running : undefined
  if (running === true) return SESSION_STATE.RUNNING
  if (running === undefined && runningFallback === true) return SESSION_STATE.RUNNING
  return SESSION_STATE.IDLE
}

/**
 * 复用的 Date 实例：只为读本地年月日/时区偏移，避免逐条会话分配新对象。
 * 只做「读—算—放」，不跨调用保存引用；单线程下没有重入风险。
 */
const SCRATCH = new Date(0)

/**
 * 时间戳折算成「本地日历日序号」：把 at 的本地 y/m/d 当成 UTC 日期再除以一天毫秒。
 * 同一天恒等、相邻天恒差 1，与夏令时无关（不做任何 ± 86400000 的推算）。
 * @param {number} at - 参考时刻（epoch ms）
 * @returns {number} 日历日序号（整数）
 */
export function calendarDay(at) {
  SCRATCH.setTime(at)
  const date = Date.UTC(SCRATCH.getFullYear(), SCRATCH.getMonth(), SCRATCH.getDate())
  return date / 86400000
}

/**
 * 一次算好「本日/本周/本月」的日历边界，逐条会话下传复用。
 * 入口函数各算一次；内部循环不许再算一次 now 的边界。
 * @param {number} now - 当前时间
 * @returns {{ day: number, weekStart: number, weekEnd: number, monthStart: number, nextMonthStart: number }}
 */
function calendarBounds(now) {
  SCRATCH.setTime(now)
  const year = SCRATCH.getFullYear()
  const month = SCRATCH.getMonth()
  const day = Date.UTC(year, month, SCRATCH.getDate()) / 86400000
  // 1970-01-01 是周四：日号 +3 后对 7 取余即「周一为 0」的星期序。
  const weekday = ((day + 3) % 7 + 7) % 7
  const weekStart = day - weekday
  return {
    day: day,
    weekStart: weekStart,
    weekEnd: weekStart + 6,
    monthStart: Date.UTC(year, month, 1) / 86400000,
    nextMonthStart: Date.UTC(year, month + 1, 1) / 86400000,
  }
}

/**
 * 日历日序号是否落在某个时间范围内（快路径：边界已由 calendarBounds 算好）。
 * 口径：today 同日；week 同一日历周（周一首日，跨年正确）；month 同一日历月；
 * older 早于本月 1 日；其余（含 all）恒 true。
 * @param {number} day - 日历日序号
 * @param {string} range - TIME_RANGES 的键
 * @param {{ day: number, weekStart: number, weekEnd: number, monthStart: number, nextMonthStart: number }} bounds
 * @returns {boolean}
 */
function rangeMatches(day, range, bounds) {
  switch (range) {
    case 'today': return day === bounds.day
    case 'week': return day >= bounds.weekStart && day <= bounds.weekEnd
    case 'month': return day >= bounds.monthStart && day < bounds.nextMonthStart
    case 'older': return day < bounds.monthStart
    default: return true
  }
}

/**
 * 日历日序号落在哪个时间线分段（快路径）。
 * @param {number} day - 日历日序号
 * @param {object} bounds - calendarBounds 的结果
 * @returns {string} TIMELINE_BUCKETS 的键
 */
function bucketOf(day, bounds) {
  if (day === bounds.day) return 'today'
  if (bounds.day - day === 1) return 'yesterday'
  if (day >= bounds.weekStart && day <= bounds.weekEnd) return 'week'
  if (day >= bounds.monthStart && day < bounds.nextMonthStart) return 'month'
  return 'older'
}

/**
 * 一天的开头（epoch ms）。本地时区。
 * 兼作老接口保留：跨天比较请用 calendarDay（与 DST 无关）。
 * @param {number} at - 参考时刻
 * @returns {number} 当天 00:00 的 epoch ms
 */
export function startOfDay(at) {
  SCRATCH.setTime(at)
  return new Date(SCRATCH.getFullYear(), SCRATCH.getMonth(), SCRATCH.getDate()).getTime()
}

/**
 * 判定一个时间戳落在哪个时间范围（日历口径，不用固定毫秒差）。
 * @param {number} at - 时间戳
 * @param {string} range - TIME_RANGES 的键
 * @param {number} now - 当前时间
 * @returns {boolean} 是否落在范围内
 */
export function inTimeRange(at, range, now) {
  if (range !== 'today' && range !== 'week' && range !== 'month' && range !== 'older') return true
  return rangeMatches(calendarDay(at), range, calendarBounds(now))
}

/**
 * 判定时间戳属于哪个时间线分段。
 * @param {number} at - 时间戳
 * @param {number} now - 当前时间
 * @returns {string} TIMELINE_BUCKETS 的键
 */
export function timelineBucket(at, now) {
  return bucketOf(calendarDay(at), calendarBounds(now))
}

/**
 * 取「带数量」的字典文案并填充 {n} 占位。
 * @param {DictFn} t - 字典函数
 * @param {string} key - 字典键
 * @param {number} n - 数量
 * @returns {string} 填充后的文案
 */
function countText(t, key, n) {
  const text = t(key)
  return typeof text === 'string' ? text.replace('{n}', String(n)) : String(n)
}

/**
 * 相对时间文案（与 DSH 出厂 relativeTime 的分档一致：现在/分钟/小时/天/月/年）。
 * 文案全部走字典：time.justNow / time.minutes / time.hours / time.days /
 * time.months / time.years，带数量的键由本函数填充 {n}。
 * @param {number} at - 时间戳
 * @param {number} now - 当前时间
 * @param {DictFn} t - 字典函数（必填）
 * @returns {string} 相对时间文案
 */
export function relativeTimeText(at, now, t) {
  const MIN = 60000
  const HOUR = 3600000
  const DAY = 86400000
  const diff = Math.max(0, now - at)
  if (diff < MIN) return t('time.justNow')
  if (diff < HOUR) return countText(t, 'time.minutes', Math.floor(diff / MIN))
  if (diff < DAY) return countText(t, 'time.hours', Math.floor(diff / HOUR))
  if (diff < 30 * DAY) return countText(t, 'time.days', Math.floor(diff / DAY))
  if (diff < 365 * DAY) return countText(t, 'time.months', Math.floor(diff / (30 * DAY)))
  return countText(t, 'time.years', Math.floor(diff / (365 * DAY)))
}

// ---------------------------------------------------------------------------
// 纯函数：投影
// ---------------------------------------------------------------------------

/**
 * 行排序比较器：时间倒序，同一时刻按 id 升序。
 * 两个键都相等时必须返回 0（Array.sort 的契约，返回 1 会破坏排序稳定性）。
 * @param {object} a - 行
 * @param {object} b - 行
 * @returns {number}
 */
function compareRows(a, b) {
  if (b.updatedAt !== a.updatedAt) return b.updatedAt - a.updatedAt
  if (a.id === b.id) return 0
  return a.id < b.id ? -1 : 1
}

/**
 * 把会话列表 + 工作区 + 状态表摊平成一份带工作区归属的行集合。
 * @param {object} input - 输入
 * @param {readonly SessionFact[]} input.sessions - 全部会话事实
 * @param {readonly WorkspaceFact[]} input.workspaces - 全部工作区事实
 * @param {Record<string, StatusFact>} input.statuses - 会话状态表
 * @param {readonly string[]} input.archivedIds - 已归档会话标识
 * @param {string} input.timeRange - 选中的时间范围
 * @param {number} input.now - 当前时间
 * @param {DictFn} input.t - 字典函数（必填）：行内相对时间文案
 * @returns {{ rows: object[], byWorkspace: Map<string, object[]>, ungrouped: object[] }}
 */
export function projectRows(input) {
  const { sessions, workspaces, statuses = {}, archivedIds = [], timeRange = 'all', now, t } = input
  const archived = new Set(archivedIds)
  const owner = new Map()
  for (const ws of workspaces) {
    for (const id of ws.sessionIds) owner.set(id, ws)
  }
  // 日历边界只算一次，逐条会话复用；循环里不再算 now 的边界。
  const bounds = calendarBounds(now)
  const rows = []
  const byWorkspace = new Map()
  const ungrouped = []
  for (const ws of workspaces) byWorkspace.set(ws.id, [])
  for (const session of sessions) {
    if (session.origin === 'subagent') continue
    if (archived.has(session.id)) continue
    const updatedAt = session.updatedAt
    const day = calendarDay(updatedAt)
    if (!rangeMatches(day, timeRange, bounds)) continue
    const ws = owner.get(session.id)
    const row = {
      id: session.id,
      title: session.title ?? '',
      updatedAt: updatedAt,
      // 状态表可能还没 baseline（running 为 undefined），此时用会话摘要的 running 兜底，
      // 否则会把运行中的会话显示成空闲，与搜索结果行的口径不一致。
      state: sessionState(statuses[session.id], session.running),
      // 未归属工作区的会话，workspaceId 记为 UNGROUPED_ID 而非 undefined，
      // 这样点「未分组」组头切到单组视图时，筛选用同一个标识能匹配上。
      workspaceId: ws === undefined ? UNGROUPED_ID : ws.id,
      workspaceTitle: ws === undefined ? '' : ws.title,
      time: relativeTimeText(updatedAt, now, t),
      bucket: bucketOf(day, bounds),
    }
    rows.push(row)
    if (ws === undefined) ungrouped.push(row)
    else byWorkspace.get(ws.id).push(row)
  }
  rows.sort(compareRows)
  // 组内也按时间倒序 —— 骨架视图要取「组内最近的空闲会话」，
  // 若组内数组保持插入顺序，取到的就不是最近的那条。
  for (const list of byWorkspace.values()) {
    list.sort(compareRows)
  }
  ungrouped.sort(compareRows)
  return { rows, byWorkspace, ungrouped }
}

/**
 * 查某个会话归属的工作区。
 * 给搜索结果用：搜索结果不在时间范围过滤里，
 * 不能靠 projectRows 的 rows（那批已按 timeRange 裁过），
 * 直接从 workspaces 的 sessionIds 建映射。
 * @param {Array} workspaces - 工作区列表（每项含 id/title/sessionIds）
 * @param {string} sessionId - 会话 id
 * @returns {{id: string, title: string}} - 归属的工作区；未归属时 id 为 UNGROUPED_ID
 */
export function resolveWorkspace(workspaces, sessionId) {
  for (const ws of workspaces) {
    if (ws.sessionIds.indexOf(sessionId) !== -1) {
      return { id: ws.id, title: ws.title }
    }
  }
  return { id: UNGROUPED_ID, title: '' }
}

/**
 * 本地元数据搜索：按「会话标题 / 所属工作区名」做大小写不敏感的子串匹配。
 *
 * 这是 DSH 出厂侧栏搜索的本地那一路（rows/WorkspaceBrowser.tsx 的
 * deriveSearchResults 的本地部分）：服务端内容搜索被禁用（部署默认
 * openAt: never，返回 SESSION_QUERY_SEARCH_DISABLED）或超时时，仍要能出结果。
 * 纯函数：不碰 DOM、不读时钟、不调 Host。
 *
 * 排除口径与本插件列表一致：已归档会话、subagent 会话。
 * 排序：updatedAt 倒序（同刻按 sessionId 升序，与 compareRows 的口径一致），
 * 截断到 limit 条。
 *
 * @param {object} input - 输入
 * @param {readonly SessionFact[]} input.sessions - 全部会话事实
 * @param {readonly WorkspaceFact[]} input.workspaces - 全部工作区事实
 * @param {readonly string[]} [input.archivedIds] - 已归档会话标识
 * @param {string} input.query - 查询串（先 trim；空串返回空数组）
 * @param {number} [input.limit] - 最多返回几条（缺省 50）
 * @returns {Array<{ sessionId: string, matchedBy: 'title' | 'workspace' }>} 命中项
 */
export function searchLocal(input) {
  const { sessions = [], workspaces = [], archivedIds = [], query, limit = 50 } = input
  const q = typeof query === 'string' ? query.trim().toLowerCase() : ''
  if (q === '') return []
  const archived = new Set(archivedIds)
  // 会话 → 工作区标题：取第一个声称归属它的工作区（与 resolveWorkspace 一致）。
  const workspaceTitle = new Map()
  for (const ws of workspaces) {
    const title = ws.title ?? ''
    for (const id of ws.sessionIds) {
      if (!workspaceTitle.has(id)) workspaceTitle.set(id, title)
    }
  }
  const hits = []
  for (const session of sessions) {
    if (session.origin === 'subagent') continue
    if (archived.has(session.id)) continue
    const title = session.title ?? ''
    let matchedBy = null
    if (title.toLowerCase().includes(q)) {
      matchedBy = 'title'
    } else {
      const wsTitle = workspaceTitle.get(session.id)
      if (wsTitle !== undefined && wsTitle.toLowerCase().includes(q)) matchedBy = 'workspace'
    }
    if (matchedBy === null) continue
    hits.push({ sessionId: session.id, matchedBy: matchedBy, updatedAt: session.updatedAt ?? 0 })
  }
  hits.sort(compareRowsWithKey)
  // limit 缺省 50；非数字/负数按缺省处理，0 表示不要结果。
  const max = typeof limit === 'number' && limit >= 0 ? limit : 50
  return hits.slice(0, max).map(function (hit) {
    return { sessionId: hit.sessionId, matchedBy: hit.matchedBy }
  })
}

/**
 * searchLocal 的排序比较器：updatedAt 倒序，同刻按 sessionId 升序。
 * 不复用 compareRows —— 那批行的键是 id，这里的键是 sessionId。
 * @param {{ sessionId: string, updatedAt: number }} a - 命中项
 * @param {{ sessionId: string, updatedAt: number }} b - 命中项
 * @returns {number}
 */
function compareRowsWithKey(a, b) {
  if (b.updatedAt !== a.updatedAt) return b.updatedAt - a.updatedAt
  if (a.sessionId === b.sessionId) return 0
  return a.sessionId < b.sessionId ? -1 : 1
}

/**
 * 把 0.4.0 `SessionSearchItem` 映射成本插件搜索结果行所需的最小字段。
 *
 * 上游字段：`{ sessionId, title?, field, snippet, highlights }`（扁平结构，
 * 没有嵌套的 session 对象）。本插件只按 sessionId 从本地 SessionSummary
 * 补标题/时间/工作区/状态，snippet 与 highlights 不渲染，因此显式丢弃，
 * 不把上游对象原样透传进状态机。
 * @param {any} item - 上游 SessionSearchItem
 * @returns {{ sessionId: string } | null} 映射后的项；非法项返回 null
 */
export function mapSearchStreamItem(item) {
  if (item === null || typeof item !== 'object') return null
  if (typeof item.sessionId !== 'string' || item.sessionId === '') return null
  return { sessionId: item.sessionId }
}

/**
 * 批量映射上游搜索结果项，跳过非法项。
 * @param {readonly any[] | undefined | null} items - 上游 items 批次
 * @returns {Array<{ sessionId: string }>} 映射后的项
 */
export function mapSearchStreamItems(items) {
  const out = []
  if (!Array.isArray(items)) return out
  for (const item of items) {
    const mapped = mapSearchStreamItem(item)
    if (mapped !== null) out.push(mapped)
  }
  return out
}

/**
 * 把累积的远端命中与 `done` 帧归约成远端状态机的终态。
 *
 * 0.4.0 `done.available === false` 表示部署没有全文索引、未发任何 matches，
 * 不是错误：对齐 0.3.0 服务端禁用索引的语义，置为 `disabled`（本地匹配仍会
 * 展示，不会误报「搜索失败」）。
 * @param {Array<{ sessionId: string }>} items - 已累积的映射后命中项
 * @param {object | null | undefined} done - 0.4.0 done 帧（可能缺失）
 * @returns {{ status: string, items: Array<{ sessionId: string }>, hasMore: boolean }} 远端状态
 */
export function searchStreamOutcome(items, done) {
  if (done !== null && typeof done === 'object' && done.available === false) {
    return { status: 'disabled', items: [], hasMore: false }
  }
  const hasMore = done !== null && typeof done === 'object' && done.hasMore === true
  return { status: 'ready', items: items.slice(), hasMore: hasMore }
}

/**
 * 消费 0.4.0 `sessions.searchStream` 的异步迭代器，累积所有 `matches` 批次，
 * 在流结束后返回远端终态（见 searchStreamOutcome）。
 *
 * 只做数据归约：不读写 DOM、不持引用。abort/网络错误会从迭代中抛出，
 * 由调用方按 signal.aborted 决定是否吞掉或置失败态。
 * @param {AsyncIterable<any> | null | undefined} stream - searchStream 的返回值
 * @returns {Promise<{ status: string, items: Array<{ sessionId: string }>, hasMore: boolean }>} 远端终态
 */
export async function consumeSearchStream(stream) {
  let items = []
  let done = null
  if (stream !== null && stream !== undefined && typeof stream[Symbol.asyncIterator] === 'function') {
    for await (const frame of stream) {
      if (frame === null || typeof frame !== 'object') continue
      if (frame.type === 'matches') {
        const mapped = mapSearchStreamItems(frame.items)
        for (const item of mapped) items.push(item)
      } else if (frame.type === 'done') {
        done = frame
      }
    }
  }
  return searchStreamOutcome(items, done)
}

/**
 * 骨架视图：每个工作区一组，组内「全部进行中/待回答 + 最近 1 条空闲」。
 * 有进行中的组排在前面，其余按组内最新活跃时间倒序。
 *
 * 当前打开的会话（currentId）必显：它是「你现在在看的」，与「组内最近」
 * 是两种语义。打开一个旧会话时，它若被「空闲只留 1 条」的规则筛掉，
 * 侧栏里就既找不到它、也没有高亮 —— 所以额外插一行（2026-11-19 Leo 拍板 A）。
 *
 * @param {readonly WorkspaceFact[]} workspaces - 全部工作区事实
 * @param {Map<string, object[]>} byWorkspace - 按工作区分好的行
 * @param {string} [currentId] - 当前打开的会话标识
 * @returns {object[]} 组模型数组
 */
export function deriveSkeleton(workspaces, byWorkspace, currentId, ungroupedRows, idleKeep = 1) {
  const groups = []
  // 「未分组」组：不属于任何工作区的会话（出厂 WorkspaceBrowser 也单列一组）。
  // 没有它，这些会话在骨架视图里完全不可见 —— 实测 84/258 条（33%）。
  const wsList = workspaces.map(ws => ({
    id: ws.id,
    title: ws.title,
    path: ws.path,
    rows: byWorkspace.get(ws.id) ?? [],
  }))
  if (ungroupedRows !== undefined && ungroupedRows.length > 0) {
    wsList.push({ id: UNGROUPED_ID, title: '', path: '', rows: ungroupedRows })
  }
  for (const ws of wsList) {
    const rows = ws.rows
    if (rows.length === 0) continue
    const active = rows.filter(r => r.state !== SESSION_STATE.IDLE)
    // idleKeep：每组除活跃会话外还保留几条不活跃会话（设置项，0 = 只显示活跃的）
    const idle = rows.filter(r => r.state === SESSION_STATE.IDLE).slice(0, Math.max(0, idleKeep))
    const shown = [...active, ...idle]
    // 当前会话必显：不在已选行里就补进来（它自己就是空闲态时也补）。
    if (currentId !== undefined) {
      const present = shown.some(r => r.id === currentId)
      if (!present) {
        const current = rows.find(r => r.id === currentId)
        if (current !== undefined) shown.push(current)
      }
    }
    groups.push({
      id: ws.id,
      title: ws.title,
      path: ws.path,
      ungrouped: ws.id === UNGROUPED_ID,
      count: rows.length,
      activeCount: active.length,
      rows: shown.sort((a, b) => {
        const rank = r => (r.state === SESSION_STATE.PENDING ? 0 : r.state === SESSION_STATE.RUNNING ? 1 : 2)
        return rank(a) - rank(b) || b.updatedAt - a.updatedAt
      }),
    })
  }
  groups.sort((a, b) => {
    const ra = a.activeCount > 0 ? 1 : 0
    const rb = b.activeCount > 0 ? 1 : 0
    if (ra !== rb) return rb - ra
    const ta = a.rows[0]?.updatedAt ?? 0
    const tb = b.rows[0]?.updatedAt ?? 0
    return tb - ta
  })
  return groups
}

/**
 * 时间线视图：跨工作区的单条列表，按分段标题切段。
 * @param {readonly object[]} rows - 已按时间倒序的行
 * @param {DictFn} t - 字典函数（必填）：分段标题
 * @returns {Array<{ bucket: string, title: string, rows: object[] }>}
 */
export function deriveTimeline(rows, t) {
  const segments = []
  let current = null
  for (const row of rows) {
    if (current === null || current.bucket !== row.bucket) {
      const key = TIMELINE_BUCKETS[row.bucket]
      current = { bucket: row.bucket, title: key === undefined ? '' : t(key), rows: [] }
      segments.push(current)
    }
    current.rows.push(row)
  }
  return segments
}

/**
 * 统计各时间范围内的会话条数（菜单里显示）。
 * @param {readonly SessionFact[]} sessions - 全部会话事实
 * @param {readonly string[]} archivedIds - 已归档会话标识
 * @param {number} now - 当前时间
 * @returns {Record<string, number>} 范围键 → 条数
 */
export function countByRange(sessions, archivedIds, now) {
  const archived = new Set(archivedIds)
  const bounds = calendarBounds(now)
  const counts = { all: 0, today: 0, week: 0, month: 0, older: 0 }
  for (const session of sessions) {
    if (session.origin === 'subagent') continue
    if (archived.has(session.id)) continue
    const day = calendarDay(session.updatedAt)
    counts.all += 1
    if (rangeMatches(day, 'today', bounds)) counts.today += 1
    if (rangeMatches(day, 'week', bounds)) counts.week += 1
    if (rangeMatches(day, 'month', bounds)) counts.month += 1
    if (rangeMatches(day, 'older', bounds)) counts.older += 1
  }
  return counts
}

/**
 * 统计每个工作区的会话条数（菜单里显示，随时间范围变化）。
 * @param {readonly SessionFact[]} sessions - 全部会话事实
 * @param {readonly WorkspaceFact[]} workspaces - 全部工作区事实
 * @param {readonly string[]} archivedIds - 已归档会话标识
 * @param {string} timeRange - 选中的时间范围
 * @param {number} now - 当前时间
 * @returns {Map<string, number>} 工作区 id → 条数
 */
export function countByWorkspace(sessions, workspaces, archivedIds, timeRange, now) {
  const archived = new Set(archivedIds)
  const owner = new Map()
  for (const ws of workspaces) {
    for (const id of ws.sessionIds) owner.set(id, ws.id)
  }
  // 全都是 all 时不必算日历边界（也不算每条会话的日历日）。
  const bounds = timeRange === 'all' ? null : calendarBounds(now)
  const counts = new Map(workspaces.map(ws => [ws.id, 0]))
  for (const session of sessions) {
    if (session.origin === 'subagent') continue
    if (archived.has(session.id)) continue
    if (bounds !== null && !rangeMatches(calendarDay(session.updatedAt), timeRange, bounds)) continue
    const wsId = owner.get(session.id)
    if (wsId !== undefined) counts.set(wsId, (counts.get(wsId) ?? 0) + 1)
  }
  return counts
}
