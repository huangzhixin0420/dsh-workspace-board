// 由 build.mjs 自动生成 —— 源文件在 client.src.js 与 lib/，改源码后重新构建。
// 会话面板（dsh-workspace-board）——Web GUI 客户端半身。
//
// 手写 ModuleLoader 客户端，与 dsh-main-model-pool / dsh-auto-vision-bridge 同范式：
// dsh.client.platform = "web" + exports.apply / exports.inject。
//
// 本插件接管侧栏的 `sidebar.workspaces` 区段（single slot），用 priority = -1
// 压过出厂 ui-workspace 的 WorkspaceBrowser（出厂未传 priority，缺省 0；
// slot 的 priority 升序、数值最小者渲染，见 ui-slots/src/index.ts:1275/1356
// 与 ui-renderer/src/client/scoped-slots.tsx:1439）。
//
// 接管后的取舍（重要）：
//   · 本条目**不声明** children —— 出厂条目已声明那 5 个子槽，重复声明会让
//     ui-workspace 的 register 抛错并拖垮整个 boot（ui-slots/src/index.ts:1318）。
//     代价是拿不到 renderSlot('sidebar.workspaces.session.row.action') 等子槽，
//     出厂注册的置顶/归档悬停按钮会变成不渲染的孤儿条目。本插件自己实现行内按钮。
//   · 右键菜单**不受影响**：出厂的贡献端注册在 ctx.contextMenus 上（插件级），
//     本插件在行上调用 getTriggerProps 即可复用置顶/重命名/分叉/归档/复制 ID。
//   · 服务级能力（打开会话、新建会话、归档/置顶、快捷键）全部走 ctx.get('uiWorkspace')，
//     不重写。
(function () {
  var NS = 'workspaceBoard'

  window.__ModuleLoader__.load({
    id: 'dsh-workspace-board',
    factory: function (require) {
      var module = { exports: {} }
      var exports = module.exports
      Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })
      var jsxRuntime = require('react/jsx-runtime')
      var react = require('react')
      var primitives = require('@deepseek-ai/dsh-client-ui-primitives')
      var jsx = jsxRuntime.jsx
      var jsxs = jsxRuntime.jsxs
      var useState = react.useState
      var useMemo = react.useMemo
      var useCallback = react.useCallback
      var useEffect = react.useEffect
      var useRef = react.useRef

      var IconFolderOpenRegular = primitives.IconFolderOpenRegular
      var IconSearchOutlineRegular = primitives.IconSearchOutlineRegular
      var IconPlusOutlineRegular = primitives.IconPlusOutlineRegular
      var IconChevronDownOutlineRegular = primitives.IconChevronDownOutlineRegular
      var IconSettingsOutlineRegular = primitives.IconSettingsOutlineRegular
      // 「添加工作区」图标：与出厂 ui-workspace 的添加入口同款。
      var IconProjectAddOutlineRegular = primitives.IconProjectAddOutlineRegular
      // 「新建会话」图标：出厂 ui-workspace 的工作区行用它，语义与本插件一致。
      // 注意：侧栏顶部那个「⊕ 新会话」按钮用的是品牌 Logo，不是图标 —— 别从那儿克隆。
      var IconNewChatOutlineRegular = primitives.IconNewChatOutlineRegular

      // 纯逻辑层：由 build.mjs 从 lib/ 内联（客户端 require 不支持相对路径）。
  var model = (function () {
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
const UNGROUPED_ID = '__ungrouped__'

/** 三种状态的展示语义。 */
const SESSION_STATE = {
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
const TIME_RANGES = {
  all: { id: 'all', labelKey: 'all' },
  today: { id: 'today', labelKey: 'today' },
  week: { id: 'week', labelKey: 'week' },
  month: { id: 'month', labelKey: 'month' },
  older: { id: 'older', labelKey: 'older' },
}

/** 时间范围的固定顺序（菜单里 3 列两行）。 */
const TIME_RANGES_ORDER = ['all', 'today', 'week', 'month', 'older']

/**
 * 时间线分段标题的字典键。
 * 值形如 'bucket.today'（点号是键里的真实字符），由 deriveTimeline 经 t 翻译。
 */
const TIMELINE_BUCKETS = {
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
function sessionState(status, runningFallback) {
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
function calendarDay(at) {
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
function startOfDay(at) {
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
function inTimeRange(at, range, now) {
  if (range !== 'today' && range !== 'week' && range !== 'month' && range !== 'older') return true
  return rangeMatches(calendarDay(at), range, calendarBounds(now))
}

/**
 * 判定时间戳属于哪个时间线分段。
 * @param {number} at - 时间戳
 * @param {number} now - 当前时间
 * @returns {string} TIMELINE_BUCKETS 的键
 */
function timelineBucket(at, now) {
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
function relativeTimeText(at, now, t) {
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
function projectRows(input) {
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
function resolveWorkspace(workspaces, sessionId) {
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
function searchLocal(input) {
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
function mapSearchStreamItem(item) {
  if (item === null || typeof item !== 'object') return null
  if (typeof item.sessionId !== 'string' || item.sessionId === '') return null
  return { sessionId: item.sessionId }
}

/**
 * 批量映射上游搜索结果项，跳过非法项。
 * @param {readonly any[] | undefined | null} items - 上游 items 批次
 * @returns {Array<{ sessionId: string }>} 映射后的项
 */
function mapSearchStreamItems(items) {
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
function searchStreamOutcome(items, done) {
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
async function consumeSearchStream(stream) {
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
function deriveSkeleton(workspaces, byWorkspace, currentId, ungroupedRows, idleKeep = 1) {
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
function deriveTimeline(rows, t) {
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
function countByRange(sessions, archivedIds, now) {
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
function countByWorkspace(sessions, workspaces, archivedIds, timeRange, now) {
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

    return { sessionState, calendarDay, startOfDay, inTimeRange, timelineBucket, relativeTimeText, projectRows, resolveWorkspace, searchLocal, mapSearchStreamItem, mapSearchStreamItems, searchStreamOutcome, consumeSearchStream, deriveSkeleton, deriveTimeline, countByRange, countByWorkspace, UNGROUPED_ID, SESSION_STATE, TIME_RANGES, TIME_RANGES_ORDER, TIMELINE_BUCKETS }
  })()

  var locales = (function () {
/**
 * 客户端字典。类型化注册强制 zh 与 en 两门基线语（LOCALE_IDS = ['zh','en']）。
 * 键集以 zh 为真源。
 */

/** 简体中文词典（键集真源）。 */
const zh = {
  'section.sessions': '会话',
  'scope.all': '全部工作区',
  'scope.count': '{n} 个会话',
  'menu.range': '时间范围',
  'menu.workspaces': '工作区',
  'menu.all': '全部工作区',
  'range.all': '全部',
  'range.today': '今天',
  'range.week': '本周',
  'range.month': '本月',
  'range.older': '更早',
  'group.count': '{n}',
  'group.ungrouped': '未分组',
  'action.newSession': '在该工作区新建会话',
  'action.newSessionIn': '在 {name} 新建会话',
  'action.newSessionTitle': '新建会话',
  'action.openMenu': '工作区与时间范围',
  'action.settings': '设置',
  'action.addWorkspace': '添加工作区',
  'menu.addWorkspace': '添加工作区…',
  'addWorkspace.title': '添加工作区',
  'addWorkspace.loading': '正在加载…',
  'addWorkspace.empty': '这个文件夹里没有子目录',
  'addWorkspace.truncated': '目录过多，只显示了一部分',
  'addWorkspace.newFolderPlaceholder': '新建文件夹',
  'addWorkspace.create': '新建',
  'addWorkspace.showHidden': '显示隐藏文件夹',
  'addWorkspace.cancel': '取消',
  'addWorkspace.open': '打开',
  'addWorkspace.close': '关闭',
  'addWorkspace.failed': '添加失败：{message}',
  'settings.keep': '每组保留',
  'settings.keepHint': '不活跃会话',
  'settings.defaultRange': '默认范围',
  'settings.defaultScope': '默认工作区',
  'settings.remember': '记住上次选择',
  'action.search': '搜索会话',
  'action.closeSearch': '关闭搜索',
  'empty.title': '还没有会话',
  'empty.hint': '在工作区里开一个，会立刻出现在这条时间线上',
  'empty.button': '新建会话',
  'loading': '正在读取会话…',
  'search.empty': '没有匹配的会话',
  'bucket.today': '今天',
  'bucket.yesterday': '昨天',
  'bucket.week': '本周',
  'bucket.month': '本月',
  'bucket.older': '更早',
  'time.justNow': '刚刚',
  'time.minutes': '{n} 分钟',
  'time.hours': '{n} 小时',
  'time.days': '{n} 天',
  'time.months': '{n} 个月',
  'time.years': '{n} 年',
  'search.failed': '搜索失败，请重试',
  'state.running': '进行中',
  'state.pending': '等你处理',
  'state.idle': '空闲',
}

/** 英文词典。 */
const en = {
  'section.sessions': 'Sessions',
  'scope.all': 'All workspaces',
  'scope.count': '{n} sessions',
  'menu.range': 'Time range',
  'menu.workspaces': 'Workspaces',
  'menu.all': 'All workspaces',
  'range.all': 'All',
  'range.today': 'Today',
  'range.week': 'Week',
  'range.month': 'Month',
  'range.older': 'Older',
  'group.count': '{n}',
  'group.ungrouped': 'Ungrouped',
'action.newSession': 'New session in this workspace',
  'action.newSessionIn': 'New session in {name}',
  'action.newSessionTitle': 'New session',
  'action.openMenu': 'Workspaces and time range',
'action.settings': 'Settings',
  'action.addWorkspace': 'Add workspace',
  'menu.addWorkspace': 'Add workspace…',
  'addWorkspace.title': 'Add workspace',
  'addWorkspace.loading': 'Loading…',
  'addWorkspace.empty': 'No subfolders here',
  'addWorkspace.truncated': 'Too many folders, showing a subset',
  'addWorkspace.newFolderPlaceholder': 'New folder',
  'addWorkspace.create': 'Create',
  'addWorkspace.showHidden': 'Show hidden',
  'addWorkspace.cancel': 'Cancel',
  'addWorkspace.open': 'Open',
  'addWorkspace.close': 'Close',
  'addWorkspace.failed': 'Could not add: {message}',
'settings.keep': 'Keep per group',
'settings.keepHint': 'inactive sessions',
'settings.defaultRange': 'Default range',
'settings.defaultScope': 'Default workspace',
'settings.remember': 'Remember last selection',
  'action.search': 'Search sessions',
  'action.closeSearch': 'Close search',
  'empty.title': 'No sessions yet',
  'empty.hint': 'Start one in a workspace and it lands on this timeline',
  'empty.button': 'New session',
  'loading': 'Loading sessions…',
  'search.empty': 'No matching session',
  'bucket.today': 'Today',
  'bucket.yesterday': 'Yesterday',
  'bucket.week': 'This week',
  'bucket.month': 'This month',
  'bucket.older': 'Earlier',
  'time.justNow': 'just now',
  'time.minutes': '{n} min',
  'time.hours': '{n} h',
  'time.days': '{n} d',
  'time.months': '{n} mo',
  'time.years': '{n} yr',
  'search.failed': 'Search failed. Try again.',
  'state.running': 'Running',
  'state.pending': 'Needs you',
  'state.idle': 'Idle',
}

/** 字典命名空间。 */
const NS = 'workspaceBoard'

    return { zh, en, NS }
  })()

  var styles = (function () {
/**
 * 客户端样式表（一次注入 document.head）。
 *
 * 尺寸全部照 DSH 出厂基线：侧栏 280px、会话行 32px、标题 14/20、
 * 时间 10/16、行圆角 12px、左右内距 12/8。
 */

/** 样式文本。 */
const CSS = `
.wsb-root {
  --wsb-row-height: 32px;
  --wsb-row-radius: var(--dsw-radius-md);
  position: relative;
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  color: var(--dsw-alias-label-primary);
}
.wsb-root:not(.wsb-rail) { flex: none; max-height: 100cqh; }

/* ---- 区段头：会话 N · 全部工作区 ▾ ---- */
.wsb-head {
  flex: none;
  display: flex;
  align-items: center;
  gap: 4px;
  height: 36px;
  padding-left: var(--dsh-sidebar-row-padding);
  box-sizing: border-box;
}
.wsb-head-label {
  flex: none;
  font-size: 14px;
  line-height: 20px;
  font-weight: 600;
}
.wsb-head-count {
  flex: none;
  font-size: 11px;
  line-height: 16px;
  color: var(--dsw-alias-label-tertiary);
  font-variant-numeric: tabular-nums;
  cursor: pointer;
  border: 0;
  background: none;
  padding: 1px 4px;
  margin-left: -2px;
  border-radius: 4px;
  font-family: inherit;
}
.wsb-head-count:hover {
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 7%, transparent);
  color: var(--dsw-alias-label-secondary);
}
.wsb-scope {
  flex: none;
  min-width: 0;
  max-width: 120px;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 22px;
  padding: 0 6px 0 7px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-tertiary);
  font: 500 11.5px/1 inherit;
  font-family: inherit;
  cursor: pointer;
}
.wsb-scope:hover {
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 7%, transparent);
  color: var(--dsw-alias-label-primary);
}
.wsb-scope-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wsb-scope svg { flex: none; transition: transform 120ms var(--ds-ease-in-out); }
.wsb-scope[aria-expanded="true"] svg { transform: rotate(180deg); }
.wsb-head-spacer { flex: 1; }
.wsb-icon-btn {
  flex: none;
  width: 28px;
  height: 28px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 0;
  border-radius: var(--dsw-radius-sm);
  background: transparent;
  color: var(--dsw-alias-label-tertiary);
  cursor: pointer;
}
.wsb-icon-btn:hover {
  background: var(--dsw-alias-interactive-bg-hover);
  color: var(--dsw-alias-label-primary);
}

/* ---- 列表区 ---- */
.wsb-list {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: visible;
}
.wsb-root:not(.wsb-rail) .wsb-list {
  display: block;
  overflow-y: auto;
  padding-bottom: 12px;
  /* 隐藏滚动条：滚动能力保留（鼠标滚轮/触控板照常），只是不画那条 5px 的轨道。
     macOS 默认滚动条本就自动隐藏，Windows 上常驻一条轨道会挤掉右侧空间。 */
  scrollbar-width: none;
  -ms-overflow-style: none;
}
.wsb-root:not(.wsb-rail) .wsb-list::-webkit-scrollbar {
  width: 0;
  height: 0;
}

/* ---- 工作区分组（骨架视图） ---- */
.wsb-group { padding-top: 12px; }
.wsb-group:first-child { padding-top: 4px; }
.wsb-group-head {
  display: flex;
  align-items: center;
  gap: var(--dsh-sidebar-label-gap);
  height: 30px;
  padding: 0 8px;
  padding-inline-start: var(--dsh-sidebar-row-padding);
  border-radius: var(--wsb-row-radius);
  cursor: pointer;
  /* 分组头比会话行更醒目（2026-11-19 Leo 拍板 A）：
     650 字重是组头的识别符；颜色降到三级色，把「最亮」留给当前会话，
     避免组头和当前会话同为全侧栏最亮、互相抢焦点。 */
  color: var(--dsw-alias-label-tertiary);
}
/* 分组头不做 hover 底色（2026-11-26 Leo 拍板）：
   常显的「+」已经让分组头比会话行更有存在感，再叠一层行底色变化只会更吵。 */
.wsb-group-folder { flex: none; display: inline-flex; align-items: center; }
.wsb-group-name {
  flex: none;
  max-width: 55%;
  font-size: 12px;
  line-height: 18px;
  font-weight: 650;
  /* 回到 secondary（#cfd3d6）：组头是结构性导航，压暗它等于让分组结构消失
     （半粗+暗灰读起来像禁用态）。组头靠「加粗 + 文件夹图标 + 计数」维持
     结构感，不需要靠亮度跟当前会话抢 —— 当前会话有底块，两者已经分得开。 */
  color: var(--dsw-alias-label-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.wsb-group-count {
  flex: none;
  font-size: 10px;
  line-height: 16px;
  color: var(--dsw-alias-label-tertiary);
  font-variant-numeric: tabular-nums;
}
.wsb-group-spacer { flex: 1; }
/* 分组头的「+」：常显，无 hover 效果。
   原先是 hover-only（组头悬停才 opacity:1），触屏用户根本看不到这个入口
   （2026-11-26 手机端报障）。现在任何时候都在，且按钮自身不再有悬停反馈 ——
   十行分组各挂一个灰「+」已经够密，再叠一层底色变化只会更吵。
   （2026-11-26 Leo 拍板：去掉 hover 效果） */
.wsb-group-add {
  flex: none;
  width: 20px;
  height: 20px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: var(--dsw-alias-label-tertiary);
  cursor: pointer;
  opacity: 1;
}

/* ---- 新建会话图标按钮（单工作区区段头 + 主界面标题栏） ---- */
.wsb-icon-new {
  flex: none;
  width: 28px;
  height: 28px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 0;
  border-radius: var(--dsw-radius-sm);
  background: transparent;
  color: var(--dsw-alias-label-tertiary);
  cursor: pointer;
  box-sizing: border-box;
  padding: 0;
}
/* 新建会话按钮不做 hover 反馈（2026-11-26 Leo 拍板）：
   与分组头的「+」保持一致 —— 一排新建入口若各有各的悬停反应，视觉很碎。 */
.wsb-icon-new svg { width: 16px; height: 16px; }
/* 主界面标题栏：web 端的侧栏开关绝对定位在 left:12px、宽 28（x=12..40），
   而 conversation.header.leading 槽位从 x=20 起 —— 不让位就会压住开关。
   留 28px 让开，实测新按钮落在 x=48..76，与开关间隙 8px。 */
.wsb-title-new { margin-left: 28px; }

/* ---- 会话行 ---- */
.wsb-row {
  position: relative;
  display: flex;
  align-items: center;
  gap: 0;
  height: var(--wsb-row-height);
  padding: 0 8px;
  padding-inline-start: calc(var(--dsh-sidebar-row-padding) - var(--dsh-sidebar-paint-inset) + var(--ds-workspace-indent, 0px));
  margin-inline: 4px;
  border-radius: var(--wsb-row-radius);
  box-sizing: border-box;
  cursor: pointer;
  -webkit-user-select: none;
  user-select: none;
}
@media (hover: hover) {
  /* hover 降到白 6%：出厂的 interactive-bg-hover 是白 8%，与当前会话的 12% 太近，
     「卡住的 hover」和「当前会话」分不开。选中态是持久状态，必须明显强于 hover。 */
  .wsb-row:hover { background: color-mix(in srgb, var(--dsw-alias-label-primary) 6%, transparent); }
}
/* 骨架视图的会话行整体缩进（2026-11-19 Leo 拍板 B）：
   分组感靠几何缩进表达。会话文字起点比组名右移 9px，
   状态圆点列则与组头的名称列对齐（圆点中心落在组名起点上）。
   时间线视图（.wsb-2l）跨工作区、没有父分组，不缩进。 */
.wsb-row:not(.wsb-2l) {
  padding-inline-start: calc(var(--dsh-sidebar-row-padding) - var(--dsh-sidebar-paint-inset) + 8px);
}
/* 状态槽 20px 宽、圆点居中 → 槽左边界比圆点中心左 10px。
   组名起点在 40（侧栏行内距 12 + 文件夹 14 + 间隙 6），
   要让圆点中心落在 40，槽左边界取 30。 */
.wsb-row:not(.wsb-2l) .wsb-status {
  margin-left: 1px;
}
/* 当前会话：卡片化高亮。
   设计原则 —— 用「结构差异」而不是「强度差异」表达选中：
   强度差异（底色深一点、字重加一点）在深色底上很难被眼睛捕捉；
   结构差异（实心块 + 内描边 + 圆头竖条）是一眼可辨的「另一个东西」。

   1) 左缘 3px 圆头竖条（中性白）：品牌蓝已专属「进行中」状态图标，
      两个语义用同一颜色会互相稀释。
   2) 底色白 16% + 内描边 rgba(255,255,255,0.10)：形成卡片边界，
      和 hover（白 8%、无描边）拉开一个量级。
   3) 竖条用 border-left 实现（inset box-shadow 的直边是方的、贴死边缘），
      配合行本身的 12px 圆角会切掉左角，所以单独画一个绝对定位的伪元素。 */
/* 当前会话：一层底色 + 一根细竖条，两个信号，不再叠第三个。
   上一版是「白 26% 底块 + 1px 描边 + 3px 纯白竖条」三重装饰，问题：
   - 描边是 border 的肌肉记忆，零信息量，删掉无损
   - 26% 底色接近「新会话」CTA 按钮的亮度，两块灰板互相抢
   - 3px 纯白竖条是全侧栏最亮的元素，比 logo 还亮，层级颠倒
   - 直竖条撞 12px 圆角药丸，内缩后留一条说不清用途的缝
   现在：白 12% 底（参考 VS Code 10% / ChatGPT 12–15%，且低于 CTA）+
   2px 竖条白 65%、上下各缩进 6px 不顶圆角。 */
/* 当前会话：只留一层底色，单信号。
   整行底块是选中态最成熟的惯例（VS Code / Linear / ChatGPT 都是），
   不需要再加竖条 —— 竖条+底块是双信号冗余，每个在稀释另一个。
   白 9%：单看很淡，但配合「标题纯白 + 时间戳提亮」已是三重视觉信号。 */
.wsb-row.wsb-current {
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 9%, transparent);
}
.wsb-row.wsb-current::before { display: none; }
.wsb-row.wsb-2l { height: 42px; align-items: center; }
.wsb-status {
  flex: none;
  width: 20px;
  height: 20px;
  display: grid;
  place-items: center;
  position: relative;
  color: var(--dsw-alias-label-tertiary);
}
/* 空闲态：6px 实心点，透明度 70%。原 5px/58% 在深色主题上几乎不可见
   （视觉核验实测：整列状态图标看不见），这里保证「有标记但很弱」。 */
.wsb-status:not(.wsb-status-running):not(.wsb-status-pending)::before {
  content: '';
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
  opacity: 0.7;
}
.wsb-status-running::before {
  content: '';
  width: 11px;
  height: 11px;
  border-radius: 50%;
  border: 1.2px solid var(--dsw-alias-brand-primary-new-colorprimary-new-color);
  box-sizing: border-box;
  opacity: 0.38;
  animation: wsb-breathe 1.8s ease-in-out infinite;
}
.wsb-status-running::after {
  content: '';
  position: absolute;
  width: 4.5px;
  height: 4.5px;
  border-radius: 50%;
  background: var(--dsw-alias-brand-primary-new-colorprimary-new-color);
}
.wsb-status-pending::before {
  content: '';
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--dsw-static-amber-500);
  /* 静态柔光（橙 55%）：观感基线不变，但不再参与动画。
     原实现在 keyframes 里动 box-shadow —— 每帧都要 paint 一小块区域，
     是侧栏里唯一的高频重绘源。 */
  box-shadow: 0 0 4px 1px color-mix(in srgb, var(--dsw-static-amber-500) 55%, transparent);
}
/* 呼吸光晕：独立伪元素，只动 opacity / transform（合成器即可完成，不触发 paint）。
   视觉上仍是被压暗的橙色柔光在 0.28→0.62 之间脉动，与原 45%→60% 的观感等效。 */
.wsb-status-pending::after {
  content: '';
  position: absolute;
  inset: 0;
  margin: auto;
  width: 11px;
  height: 11px;
  border-radius: 50%;
  background: color-mix(in srgb, var(--dsw-static-amber-500) 55%, transparent);
  opacity: 0.4;
  transform: scale(0.9);
  animation: wsb-pulse 2.2s ease-in-out infinite;
  pointer-events: none;
}
@keyframes wsb-breathe {
  0%, 100% { opacity: 0.28; }
  50% { opacity: 0.55; }
}
@keyframes wsb-pulse {
  0%, 100% { opacity: 0.28; transform: scale(0.85); }
  50% { opacity: 0.62; transform: scale(1.3); }
}
@media (prefers-reduced-motion: reduce) {
  .wsb-status-running::before,
  .wsb-status-pending::after { animation: none; }
  .wsb-status-pending::after { opacity: 0.5; transform: none; }
}
.wsb-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.wsb-title {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 14px;
  line-height: 20px;
  /* 骨架视图的会话标题降到二级色，让分组头（secondary/650）跳出来。
     时间线视图没有组头，标题保持 primary。 */
  color: var(--dsw-alias-label-secondary);
}
.wsb-row.wsb-2l .wsb-title { color: var(--dsw-alias-label-primary); }
.wsb-row.wsb-2l .wsb-title { font-size: 13.5px; line-height: 17px; }
.wsb-row.wsb-current .wsb-title {
  /* 「粗」这一档留给组头（650）独占 —— 组头是结构性元素，当前会话是状态元素。
     当前会话靠「纯白 + 卡片化底色 + 竖条」三个信号表达选中，
     不靠字重，避免和组头撞成同一档（会话名与组名同名时尤其明显）。 */
  font-weight: 500;
  color: var(--dsw-alias-label-primary);
}
/* 当前会话的时间戳也从 tertiary 提到 secondary —— 时间戳是判断
   「这条有多旧」的关键信息，激活行里它不该是列表里最弱的元素。 */
.wsb-row.wsb-current .wsb-time { color: var(--dsw-alias-label-secondary); }
.wsb-row.wsb-current .wsb-sub { color: var(--dsw-alias-label-secondary); }
.wsb-sub {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 10px;
  line-height: 13px;
  color: var(--dsw-alias-label-tertiary);
}
.wsb-sub-ws {
  max-width: 88px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.wsb-sub-time { margin-left: auto; font-variant-numeric: tabular-nums; }
.wsb-time {
  flex: none;
  margin-left: auto;
  padding-left: 8px;
  min-width: 42px;
  text-align: right;
  font-size: 10px;
  line-height: 16px;
  color: var(--dsw-alias-label-tertiary);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

/* ---- 时间线分段标题 ---- */
.wsb-divider {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 26px;
  padding: 0 8px;
  padding-inline-start: var(--dsh-sidebar-row-padding);
}
.wsb-divider-label {
  flex: none;
  font-size: 10.5px;
  line-height: 16px;
  font-weight: 600;
  color: var(--dsw-alias-label-secondary);
}
.wsb-divider-line { flex: 1; height: 1px; background: var(--dsw-alias-border-l2); }

/* ---- 空态 ---- */
.wsb-empty { padding: 56px 28px; text-align: center; }
.wsb-empty-title {
  font-size: 12.5px;
  line-height: 20px;
  color: var(--dsw-alias-label-secondary);
}
.wsb-empty-hint {
  margin-top: 2px;
  font-size: 11px;
  line-height: 17px;
  color: var(--dsw-alias-label-tertiary);
}
.wsb-empty-btn {
  margin-top: 12px;
  height: 26px;
  padding: 0 12px;
  border: 0;
  border-radius: var(--dsw-radius-sm);
  background: color-mix(in srgb, var(--dsw-alias-brand-primary-new-colorprimary-new-color) 20%, var(--dsw-menu-surface-fill));
  color: var(--dsw-alias-label-on-color);
  font: 500 11.5px/1 inherit;
  font-family: inherit;
  cursor: pointer;
}

/* ---- 搜索框 ---- */
.wsb-search {
  flex: none;
  display: flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  margin: 0 8px 4px;
  padding: 0 8px;
  border-radius: var(--dsw-radius-sm);
  background: var(--dsw-alias-interactive-bg-default);
  color: var(--dsw-alias-label-tertiary);
}
.wsb-search-input {
  flex: 1;
  min-width: 0;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font: 400 12.5px/1 inherit;
  font-family: inherit;
}
.wsb-search-input::placeholder { color: var(--dsw-alias-label-tertiary); }

/* ---- 下拉菜单 ---- */
.wsb-menu {
  position: absolute;
  top: 36px;
  left: 8px;
  right: 8px;
  z-index: 20;
  padding: 4px;
  border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-bg-layer-2);
  box-shadow: var(--dsw-elevation-panel);
}
.wsb-menu-label {
  padding: 4px 6px 5px;
  font-size: 10.5px;
  line-height: 15px;
  font-weight: 600;
  color: var(--dsw-alias-label-tertiary);
}
.wsb-ranges {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 4px;
  padding: 0 0 4px;
}
.wsb-range {
  height: 22px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 3px;
  border: 0;
  border-radius: 6px;
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 5%, transparent);
  color: var(--dsw-alias-label-secondary);
  font: 500 10.5px/1 inherit;
  font-family: inherit;
  cursor: pointer;
  white-space: nowrap;
}
.wsb-range:hover { background: color-mix(in srgb, var(--dsw-alias-label-primary) 9%, transparent); }
/* 选中态：深色菜单底混入 20% 品牌蓝 + 白字。
   - 不能用 --dsw-alias-brand-primary：它随主题翻转，深色主题下解析成 #f9fafb
     （纯白），配上白字就完全看不见文字。
   - 也不直接用纯品牌蓝底 + 白字：那是 3.37:1，10.5px 小字达不到 AA 的 4.5:1。
     混入 20% 蓝后是 11.66:1，既清楚又不像纯蓝块那样抢眼。 */
.wsb-range.is-on {
  background: color-mix(in srgb, var(--dsw-alias-brand-primary-new-colorprimary-new-color) 20%, var(--dsw-menu-surface-fill));
  color: var(--dsw-alias-label-primary);
}
.wsb-range-n { font-style: normal; font-size: 9.5px; opacity: 0.6; font-variant-numeric: tabular-nums; }
.wsb-menu-sep { height: 1px; margin: 4px; background: var(--dsw-alias-border-l2); }
.wsb-menu-item {
  display: flex;
  align-items: center;
  gap: 7px;
  height: 30px;
  padding: 0 6px 0 8px;
  border-radius: 6px;
  cursor: pointer;
}
.wsb-menu-item:hover { background: color-mix(in srgb, var(--dsw-alias-label-primary) 6%, transparent); }
.wsb-menu-item.is-on { background: color-mix(in srgb, var(--dsw-alias-label-primary) 9%, transparent); }
.wsb-menu-ico { flex: none; width: 16px; height: 16px; display: inline-flex; align-items: center; color: var(--dsw-alias-label-tertiary); }
.wsb-menu-name {
  flex: 1;
  min-width: 0;
  font-size: 12px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.wsb-menu-n {
  flex: none;
  font-size: 10px;
  color: var(--dsw-alias-label-tertiary);
  font-variant-numeric: tabular-nums;
}
.wsb-menu-add {
  flex: none;
  width: 20px;
  height: 20px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: var(--dsw-alias-label-tertiary);
  cursor: pointer;
}
/* 菜单里的「+」同样不带 hover 反馈（与分组头一致，2026-11-26 Leo 拍板） */

/* ---- 设置面板 ---- */
.wsb-panel {
  position: absolute;
  top: 38px;
  right: 8px;
  z-index: 30;
  width: 232px;
  padding: 8px;
  border-radius: var(--dsw-radius-lg, 8px);
  /* --dsw-menu-surface-fill / --dsw-elevation-panel / --dsw-alias-border-l1
     这三个 token 在 DSH 的深浅两套调色板里都有定义且值会自动翻转。
     之前用的 --dsw-alias-surface-raised / --dsw-alias-surface-default /
     --dsw-alias-border-subtle 根本不存在，fallback 写死了深灰，
     于是亮色模式下弹窗仍是深色。 */
  /* --dsw-menu-surface-fill 亮色下只有 70% 不透明，底下的会话列表会透出来，
     文字和控件叠在一起看不清。
     C14：12px 模糊每帧要采样大片区域，降到 6px；损失的通透用更高一档的底色
     补偿（与 bg-layer-2 混合后约 80% 不透明），观感更实、开销更低。 */
  background: color-mix(in srgb, var(--dsw-menu-surface-fill) 65%, var(--dsw-alias-bg-layer-2));
  backdrop-filter: blur(6px) saturate(1.4);
  -webkit-backdrop-filter: blur(6px) saturate(1.4);
  box-shadow: var(--dsw-elevation-panel);
  border: 1px solid var(--dsw-alias-border-l1);
}
.wsb-panel-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 26px;
  padding: 2px 2px;
}
.wsb-panel-label {
  flex: none;
  font-size: 11.5px;
  line-height: 18px;
  color: var(--dsw-alias-label-secondary);
  white-space: nowrap;
}
.wsb-panel-seg {
  display: flex;
  gap: 2px;
  flex: none;
}
.wsb-panel-seg-btn {
  min-width: 22px;
  height: 20px;
  padding: 0 5px;
  border: none;
  border-radius: 4px;
  background: transparent;
  /* 用 secondary 而不是 tertiary：亮色主题下 tertiary 是 #81858c，在近白面板上
     只有 3.64:1，低于 AA 的 4.5:1（实测）。secondary 是 #61666b → 5.69:1。
     两套主题都由 token 自动翻转。 */
  color: var(--dsw-alias-label-secondary);
  font-size: 11px;
  line-height: 20px;
  text-align: center;
  cursor: pointer;
  font-family: inherit;
}
.wsb-panel-seg-btn:hover { background: var(--dsw-alias-interactive-bg-hover); }
.wsb-panel-seg-btn.is-on {
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 14%, transparent);
  color: var(--dsw-alias-label-primary);
}
.wsb-panel-select {
  flex: none;
  max-width: 116px;
  height: 22px;
  padding: 0 4px;
  border-radius: 4px;
  border: 1px solid var(--dsw-alias-border-l2);
  background: color-mix(in srgb, var(--dsw-menu-surface-fill) 65%, var(--dsw-alias-bg-layer-2));
  backdrop-filter: blur(6px) saturate(1.4);
  -webkit-backdrop-filter: blur(6px) saturate(1.4);
  color: var(--dsw-alias-label-primary);
  font-size: 11px;
  font-family: inherit;
  cursor: pointer;
}
.wsb-switch {
  flex: none;
  position: relative;
  width: 30px;
  height: 17px;
  padding: 0;
  /* off 态轨道要有边界：亮色主题下 interactive-bg-hover 是 #2631480f（几乎透明），
     白滑块在浅底上看不出开关状态。用 border-l2 描边，两套主题都会翻转。 */
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 9px;
  /* off 态用 border-l2 做底色（在两套主题里都会翻成可见的中性灰），
     比 interactive-bg-hover 稳 —— 后者亮色主题下几乎透明。 */
  background: var(--dsw-alias-border-l2);
  cursor: pointer;
}
.wsb-switch.is-on {
  background: var(--dsw-alias-brand-primary-new-colorprimary-new-color);
  border-color: transparent;
}
.wsb-switch-knob {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 13px;
  height: 13px;
  border-radius: 50%;
  /* 开关滑块叠在品牌蓝底上，两套主题都应是白色 —— 这里不能用
     label-primary（亮色主题下它是深色，蓝底上会看不见）。 */
  background: #fff;
  /* 一点投影把滑块从轨道上「抬」起来：亮色主题下白滑块压在近白的
     浅灰轨道上，不加阴影会糊成一片、看不出开关状态。 */
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.28);
  transition: transform 0.14s ease;
}
.wsb-switch.is-on .wsb-switch-knob { transform: translateX(13px); }
@media (prefers-reduced-motion: reduce) {
  .wsb-switch-knob { transition: none; }
}
.wsb-icon-btn.is-on { color: var(--dsw-alias-label-primary); }

/* ---- 添加工作区对话框 ----
   用原生 <dialog> + showModal 放进 top layer：侧栏的 .scrollRegion 带
   container-type: size（布局包含），普通 position: fixed 会被它当成包含块、
   再被侧栏宽度裁掉，420px 的对话框必须走 top layer 才能真居中。
   紧凑密度：行高 28px、字号 12.5px；颜色全部走现有 --dsw-* token。 */
.wsb-add {
  position: fixed;
  inset: 0;
  margin: auto;
  z-index: 40;
  width: 420px;
  max-width: calc(100vw - 32px);
  height: fit-content;
  max-height: 70vh;
  box-sizing: border-box;
  padding: 8px;
  border-radius: var(--dsw-radius-lg, 8px);
  border: 1px solid var(--dsw-alias-border-l1);
  /* 底色比设置面板更实：420px 的浮层横跨主区域，80% 不透明会让后面的
     输入框和消息文字透上来（实测截图里目录行被后方内容糊掉）。
     menu-surface-fill 亮色本身只有 70% alpha，与不透明的 bg-layer-2 按
     20:80 混合后约 94% 不透明（实测 0.87 时仍能看到后方输入框文字）。 */
  background: color-mix(in srgb, var(--dsw-menu-surface-fill) 20%, var(--dsw-alias-bg-layer-2));
  backdrop-filter: blur(8px) saturate(1.2);
  -webkit-backdrop-filter: blur(8px) saturate(1.2);
  box-shadow: var(--dsw-elevation-panel);
  color: var(--dsw-alias-label-primary);
  font-size: 12.5px;
  line-height: 1.4;
}
/* 只有 open（含 showModal）时才 flex；否则交给 UA 的 dialog:not([open]) 隐藏，
   避免挂载到 showModal 之间闪一帧内联对话框。 */
.wsb-add[open] {
  display: flex;
  flex-direction: column;
}
.wsb-add::backdrop { background: rgba(0, 0, 0, 0.62); }
.wsb-add-head {
  flex: none;
  display: flex;
  align-items: center;
  gap: 6px;
  height: 28px;
}
.wsb-add-title {
  flex: 1;
  min-width: 0;
  font-size: 13px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.wsb-add-close {
  flex: none;
  width: 24px;
  height: 24px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 0;
  border-radius: var(--dsw-radius-sm);
  background: transparent;
  color: var(--dsw-alias-label-tertiary);
  font: 400 15px/1 inherit;
  font-family: inherit;
  cursor: pointer;
}
.wsb-add-close:hover {
  background: var(--dsw-alias-interactive-bg-hover);
  color: var(--dsw-alias-label-primary);
}
.wsb-add-crumbs {
  flex: none;
  display: flex;
  align-items: center;
  gap: 2px;
  height: 28px;
  min-width: 0;
  overflow: hidden;
}
.wsb-add-crumb {
  flex: 0 1 auto;
  min-width: 0;
  max-width: 140px;
  height: 22px;
  padding: 0 6px;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: var(--dsw-alias-label-tertiary);
  font: 500 11.5px/1 inherit;
  font-family: inherit;
  cursor: pointer;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.wsb-add-crumb:hover:not(:disabled) {
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 7%, transparent);
  color: var(--dsw-alias-label-primary);
}
.wsb-add-crumb.is-current {
  color: var(--dsw-alias-label-secondary);
  cursor: default;
  font-weight: 600;
}
.wsb-add-crumb-sep {
  flex: none;
  color: var(--dsw-alias-label-tertiary);
  font-size: 10px;
}
.wsb-add-new {
  flex: none;
  display: flex;
  align-items: center;
  gap: 6px;
  height: 28px;
}
.wsb-add-input {
  flex: 1;
  min-width: 0;
  height: 24px;
  padding: 0 7px;
  box-sizing: border-box;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-sm);
  background: var(--dsw-alias-interactive-bg-default);
  color: var(--dsw-alias-label-primary);
  font: 400 12.5px/1 inherit;
  font-family: inherit;
  outline: none;
}
.wsb-add-input::placeholder { color: var(--dsw-alias-label-tertiary); }
.wsb-add-create {
  flex: none;
  height: 24px;
  padding: 0 9px;
  border: 0;
  border-radius: var(--dsw-radius-sm);
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 8%, transparent);
  color: var(--dsw-alias-label-secondary);
  font: 500 11.5px/1 inherit;
  font-family: inherit;
  cursor: pointer;
}
.wsb-add-create:hover { background: color-mix(in srgb, var(--dsw-alias-label-primary) 13%, transparent); }
.wsb-add-list {
  flex: 1 1 auto;
  min-height: 0;
  max-height: 44vh;
  overflow-y: auto;
  margin: 4px 0;
  padding: 2px 0;
  border-top: 1px solid var(--dsw-alias-border-l2);
  border-bottom: 1px solid var(--dsw-alias-border-l2);
  scrollbar-width: none;
  -ms-overflow-style: none;
}
/* 侧栏列表隐藏滚动条是既有风格；对话框里反过来要露出细滚动条 ——
   420px 的目录列表能滚但没有任何提示，用户不知道下面还有内容。 */
.wsb-add-list { scrollbar-width: thin; }
.wsb-add-list::-webkit-scrollbar { width: 6px; height: 6px; }
.wsb-add-list::-webkit-scrollbar-thumb {
  border-radius: 3px;
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 22%, transparent);
}
.wsb-add-row {
  display: flex;
  align-items: center;
  gap: 7px;
  width: 100%;
  height: 28px;
  padding: 0 7px;
  box-sizing: border-box;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font: 400 12.5px/1 inherit;
  font-family: inherit;
  text-align: left;
  cursor: pointer;
}
.wsb-add-row:hover {
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 6%, transparent);
  color: var(--dsw-alias-label-primary);
}
.wsb-add-row-ico {
  flex: none;
  display: inline-flex;
  align-items: center;
  color: var(--dsw-alias-label-tertiary);
}
.wsb-add-row-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.wsb-add-note {
  padding: 4px 7px;
  color: var(--dsw-alias-label-tertiary);
  font-size: 11.5px;
  line-height: 18px;
}
.wsb-add-foot {
  flex: none;
  display: flex;
  align-items: center;
  gap: 6px;
  height: 28px;
}
.wsb-add-error {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--dsw-alias-label-tertiary);
  font-size: 11.5px;
  line-height: 18px;
}
.wsb-add-error.is-on { color: var(--dsw-alias-label-primary); }
.wsb-add-toggle {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 22px;
  padding: 0 6px;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: var(--dsw-alias-label-tertiary);
  font: 400 11.5px/1 inherit;
  font-family: inherit;
  cursor: pointer;
}
.wsb-add-toggle:hover { background: color-mix(in srgb, var(--dsw-alias-label-primary) 7%, transparent); }
.wsb-add-check {
  flex: none;
  width: 12px;
  height: 12px;
  box-sizing: border-box;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 3px;
}
.wsb-add-toggle.is-on { color: var(--dsw-alias-label-secondary); }
.wsb-add-toggle.is-on .wsb-add-check {
  background: var(--dsw-alias-brand-primary-new-colorprimary-new-color);
  border-color: transparent;
}
.wsb-add-btn {
  flex: none;
  height: 24px;
  padding: 0 10px;
  border: 0;
  border-radius: var(--dsw-radius-sm);
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 8%, transparent);
  color: var(--dsw-alias-label-secondary);
  font: 500 11.5px/1 inherit;
  font-family: inherit;
  cursor: pointer;
}
.wsb-add-btn:hover { background: color-mix(in srgb, var(--dsw-alias-label-primary) 13%, transparent); }
.wsb-add-btn.is-primary {
  background: color-mix(in srgb, var(--dsw-alias-brand-primary-new-colorprimary-new-color) 20%, var(--dsw-menu-surface-fill));
  color: var(--dsw-alias-label-on-color);
}
.wsb-add-btn:disabled {
  opacity: 0.5;
  cursor: default;
}
`


/**
 * 把样式表注入文档（幂等）。
 * @param {Document} doc - 目标文档
 */
function installStyles(doc) {
  const id = 'dsh-workspace-board-styles'
  const existing = doc.getElementById(id)
  if (existing !== null) {
    // 插件升级 / HMR 重载时，旧样式表还挂在 head 里。只「存在就跳过」会让新加的类名
    // 全部裸奔 —— v1.4.0 的对话框就这样退化成 UA 默认样式的多列按钮、铺满整个视口
    // （iPad 上实测复现）。内容没变就不写 DOM，变了就地替换。
    if (existing.textContent !== CSS) existing.textContent = CSS
    return
  }
  const style = doc.createElement('style')
  style.id = id
  style.textContent = CSS
  doc.head.appendChild(style)
}

    return { installStyles, CSS }
  })()

  var settings = (function () {
/**
 * 设置与持久化：纯逻辑层，不碰 DOM。
 *
 * 持久化载体是浏览器 localStorage（键 dsh.workspace-board.settings.v1）。
 * DSH 客户端没有公开的持久化 store API（出厂的 defineStore({persist})
 * 在 ui-workspace 内部模块里，插件拿不到），所以插件自建一份。
 *
 * 设置项：
 * - idleKeep：全局保留多少条「不活跃会话」（骨架视图里每组除活跃会话外还留几条）
 * - defaultRange：首次打开侧栏的默认时间范围
 * - defaultScope：首次打开侧栏的默认工作区（null = 全部工作区）
 * - remember：是否记住上一次选择（范围 + 工作区）
 * - lastRange / lastScope：记住的上次选择
 */
/**
 * 合法的��间范围键。
 * 不能从 model.js import —— build.mjs 把每个 lib 模块内联成独立 IIFE，
 * 跨模块的 import 会被转成裸标识符，引用不到另一个 IIFE 内的变量。
 * 这里独立维护一份，与 model.TIME_RANGES_ORDER 保持一致。
 */
const TIME_RANGES_ORDER = ['all', 'today', 'week', 'month', 'older']

/** localStorage 键。 */
const STORAGE_KEY = 'dsh.workspace-board.settings.v1'

/** 保留条数的允许范围。0 = 不保留任何不活跃会话（只显示活跃的）。 */
const IDLE_KEEP_MIN = 0
const IDLE_KEEP_MAX = 20

/** 工作区 ID（scope）允许的最大长度。 */
const SCOPE_MAX_LENGTH = 200

/**
 * 校验并规范化工作区 ID：只接受 null，或 trim 后非空且长度不超过 200 的字符串。
 * 语义非法的值一律丢弃，回落 null（即「全部工作区」）。
 * @param {unknown} value - 原始值
 * @returns {string|null} 合法的工作区 ID 或 null
 */
function sanitizeScope(value) {
  if (value === null) return null
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (trimmed === '' || trimmed.length > SCOPE_MAX_LENGTH) return null
  return trimmed
}

/** 默认设置。 */
const DEFAULT_SETTINGS = {
  idleKeep: 1,
  defaultRange: 'all',
  defaultScope: null,
  remember: true,
  lastRange: null,
  lastScope: null,
}

/**
 * 校验并清洗设置对象，非法值回退到默认。
 * @param {unknown} raw - 原始对象
 * @returns {object} 合法的设置对象
 */
function sanitize(raw) {
  const d = DEFAULT_SETTINGS
  const out = { ...d }
  if (raw === null || typeof raw !== 'object') return out

  if (typeof raw.idleKeep === 'number' && Number.isFinite(raw.idleKeep)) {
    out.idleKeep = Math.min(IDLE_KEEP_MAX, Math.max(IDLE_KEEP_MIN, Math.round(raw.idleKeep)))
  }
  if (typeof raw.defaultRange === 'string' && TIME_RANGES_ORDER.includes(raw.defaultRange)) {
    out.defaultRange = raw.defaultRange
  }
  if (raw.defaultScope === null || typeof raw.defaultScope === 'string') {
    out.defaultScope = sanitizeScope(raw.defaultScope)
  }
  if (typeof raw.remember === 'boolean') out.remember = raw.remember
  if (raw.lastRange === null || (typeof raw.lastRange === 'string' && TIME_RANGES_ORDER.includes(raw.lastRange))) {
    out.lastRange = raw.lastRange
  }
  if (raw.lastScope === null || typeof raw.lastScope === 'string') {
    // 与 defaultScope 同一条口径：空白串、超长串一律回落 null（全部工作区）。
    out.lastScope = sanitizeScope(raw.lastScope)
  }
  return out
}

/**
 * 从存储读设置；读不到或解析失败时返回默认设置。
 * @param {Storage|null} storage - 存储载体（浏览器 localStorage）
 * @returns {object} 设置对象
 */
function readSettings(storage) {
  if (!storage) return { ...DEFAULT_SETTINGS }
  try {
    const raw = storage.getItem(STORAGE_KEY)
    if (raw === null || raw === undefined) return { ...DEFAULT_SETTINGS }
    return sanitize(JSON.parse(raw))
  } catch {
    // 存储不可用（隐私模式、配额满）或内容损坏：退回默认值，不抛错。
    return { ...DEFAULT_SETTINGS }
  }
}

/**
 * 写设置；失败不抛错（存储不可用时功能降级为不持久化）。
 * @param {Storage|null} storage - 存储载体
 * @param {object} settings - 设置对象
 * @returns {boolean} 是否写入成功
 */
function writeSettings(storage, settings) {
  if (!storage) return false
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(sanitize(settings)))
    return true
  } catch {
    return false
  }
}

/**
 * 计算侧栏初次打开时的范围与工作区。
 * 记住开启且有上次记录 → 用上次；否则用默认值。
 * @param {object} settings - 设置对象
 * @returns {{ range: string, scopeId: string|null }} 初始范围与工作区
 */
function initialScope(settings) {
  const s = sanitize(settings)
  if (s.remember && s.lastRange !== null) {
    return { range: s.lastRange, scopeId: s.lastScope }
  }
  return { range: s.defaultRange, scopeId: s.defaultScope }
}

/**
 * 记录一次范围/工作区选择（供下次打开时还原）。
 * @param {object} settings - 设置对象
 * @param {string} range - 选中的时间范围
 * @param {string|null} scopeId - 选中的工作区（null = 全部）
 * @returns {object} 更新后的设置对象
 */
function rememberSelection(settings, range, scopeId) {
  const s = sanitize(settings)
  s.lastRange = range
  // 记住的选择同样要过 scope 语义校验，非法值回落「全部工作区」。
  s.lastScope = sanitizeScope(scopeId)
  return s
}

    return { sanitize, readSettings, writeSettings, initialScope, rememberSelection, STORAGE_KEY, IDLE_KEEP_MIN, IDLE_KEEP_MAX, DEFAULT_SETTINGS }
  })()

      var SESSION_STATE = model.SESSION_STATE

      /**
       * 折叠态点搜索的一次性意图标记。
       * rail 阶段内层 WorkspaceBoardWide 已卸载，拿不到它的 setSearchToggle；
       * 外层又被性能要求约束成无 hooks，于是把「展开后把搜索框打开」的意图
       * 寄存在这个模块级变量里，由随后挂载的内层在 mount effect 中消费。
       * @type {boolean}
       */
      var railSearchPending = false

      /**
       * 搜索结果远端状态机的清空态。每次返回新对象 —— 它只会作为 setState 的值，
       * 不为「复用同一份」而共享可变对象。
       * @returns {{ status: string, items: any[], hasMore: boolean }} 清空态
       */
      function idleRemote() {
        return { status: 'idle', items: [], hasMore: false }
      }

      /**
       * 把一次搜索失败归类成两种远端状态。
       *
       * DSH 默认部署把会话全文索引配成 openAt: never（base 的 session-query-sqlite），
       * 这时 search 返回 SESSION_QUERY_SEARCH_DISABLED —— 它不是故障，而是「这份部署
       * 没开内容搜索」，本地标题匹配仍可用。UI 上必须和真正的失败（网络/服务端错误）
       * 区分开，否则用户每次搜不到都会看到「搜索失败，请重试」。
       * @param {object} error - RPC 错误对象
       * @returns {string} 'disabled' 或 'failed'
       */
      function remoteFailureStatus(error) {
        var code = error !== null && typeof error === 'object' && typeof error.code === 'string' ? error.code : ''
        var message = error !== null && typeof error === 'object' && typeof error.message === 'string' ? error.message : ''
        if (code.toUpperCase().indexOf('DISABLED') !== -1) return 'disabled'
        if (message.toLowerCase().indexOf('disabled') !== -1) return 'disabled'
        return 'failed'
      }

      /**
       * 折叠态（rail）只渲染一个搜索按钮：56px 宽塞不下列表。
       *
       * C1：原实现调出厂的请求搜索注入 props，但那是 WorkspaceBrowserInjected
       * 的注入 props —— 本插件注册 slot 时没有 inject 它，点一下必抛 TypeError。
       * 现在只依赖 side bar shell 的 owner props：expandSidebar 展开侧栏，
       * 再登记「打开搜索」意图给宽屏内层。
       * @param {object} props - 组件 props
       * @returns {object} React 节点
       */
      function RailView(props) {
        return jsxs('div', {
          className: 'wsb-root wsb-rail',
          children: [
            jsx('div', { className: 'wsb-head', children: null }),
            jsx('button', {
              className: 'wsb-icon-btn',
              'aria-label': props.t('action.search'),
              onClick: function () {
                if (typeof props.expandSidebar !== 'function') return
                props.expandSidebar()
                props.requestOpenSearch()
              },
              children: jsx(IconSearchOutlineRegular, { size: 18 }),
            }),
          ],
        })
      }

      /**
       * 新建会话图标按钮（28×28）。
       * 用于单工作区区段头与主界面标题栏 —— 这两处此前都没有任何显式的新建入口，
       * 手机端进入具体工作区后等于无路可走（2026-11-26 报障）。
       * @param {object} props - 组件 props
       * @returns {object} React 节点
       */
      function NewSessionButton(props) {
        return jsx('button', {
          type: 'button',
          className: 'wsb-icon-new' + (props.className !== undefined ? ' ' + props.className : ''),
          'aria-label': props.label,
          title: props.label,
          onClick: function (event) {
            if (event !== undefined && typeof event.stopPropagation === 'function') event.stopPropagation()
            props.onClick()
          },
          children: jsx(IconNewChatOutlineRegular, { size: 16 }),
        })
      }

      /**
       * 状态槽：进行中 / 待回答 / 空闲。
       * @param {string} state - SESSION_STATE 之一
       * @param {string} title - 无障碍标签
       * @returns {object} React 节点
       */
      // 注意：这是 React 组件，React 调用时传的是单个 props 对象。
      // 早先写成 (state, title) 两个位置参数，React 实际只传 props，
      // 于是 state 永远是那个对象，状态图标全部退化成空闲态。
      function StatusSlot(props) {
        var state = props.state
        var title = props.title
        if (state === SESSION_STATE.RUNNING) {
          return jsx('span', { className: 'wsb-status wsb-status-running', title: title, 'aria-hidden': 'true' })
        }
        if (state === SESSION_STATE.PENDING) {
          return jsx('span', { className: 'wsb-status wsb-status-pending', title: title, 'aria-hidden': 'true' })
        }
        return jsx('span', { className: 'wsb-status', title: title, 'aria-hidden': 'true' })
      }

      /**
       * 一条会话行。骨架视图单行，时间线双行（标题 + 工作区/时间副行）。
       * @param {object} props - 行 props
       * @returns {object} React 节点
       */
      // C15：先只做浅比较。骨架/时间线行的 row 对象来自 useMemo 投影，
      // 引用稳定，所以菜单开关、搜索输入等父级重渲染可跳过行渲染；
      // 搜索结果行是内联字面量、每次都是新引用，memo 对它们无效（数量小，可接受）。
      // getTriggerProps 的结构不动，浅比较只按 props 引用判断。
      var SessionRowImpl = function SessionRow(props) {
        var row = props.row
        var twoLine = props.twoLine === true
        // 副行要不要显示工作区名：
        // - 单工作区/未分组视图：全是同一组，工作区名是冗余噪音 → 不显示
        // - 全部工作区视图：跨组列表，工作区名有用 → 显示
        var showWorkspace = props.showWorkspace !== false
        var stateTitle = row.state === SESSION_STATE.RUNNING
          ? props.t('state.running')
          : row.state === SESSION_STATE.PENDING ? props.t('state.pending') : props.t('state.idle')
        var trigger = props.getTriggerProps({
          kind: 'session',
          value: { sessionId: row.id, displayTitle: row.title },
        })
        var inner = twoLine
          ? jsxs('div', { className: 'wsb-main', children: [
              jsx('span', { className: 'wsb-title', title: row.title, children: row.title }),
              jsxs('span', { className: 'wsb-sub', children: [
                showWorkspace
                  ? jsx('span', { className: 'wsb-sub-ws', children: row.workspaceId === model.UNGROUPED_ID
                    ? props.t('group.ungrouped')
                    : row.workspaceTitle })
                  : null,
                jsx('span', { className: 'wsb-sub-time', children: row.time }),
              ] }),
            ] })
          : jsxs(react.Fragment, { children: [
              jsx('span', { className: 'wsb-title', title: row.title, children: row.title }),
              jsx('span', { className: 'wsb-time', children: row.time }),
            ] })
        return jsx('div', {
          className: 'wsb-row' + (twoLine ? ' wsb-2l' : '') + (props.current ? ' wsb-current' : ''),
          'data-row-key': 'session:' + row.id,
          onClick: function (event) { props.open(row.id, event) },
          onKeyDown: function (event) {
            if (event.key !== 'Enter' && event.key !== ' ') return
            event.preventDefault()
            props.open(row.id, event)
          },
          tabIndex: 0,
          role: 'button',
          ref: trigger.ref,
          onContextMenu: trigger.onContextMenu,
          onPointerDown: trigger.onPointerDown,
          children: [
            jsx(StatusSlot, { state: row.state, title: stateTitle }),
            inner,
          ],
        })
      }
      // 真实 React 一定有 memo；这里保留普通组件兜底，避免只有假 react 的
      // 离线挂载测试因为一个性能优化整片失败。
      var SessionRow = typeof react.memo === 'function' ? react.memo(SessionRowImpl) : SessionRowImpl

      /**
       * 工作区分组头：文件夹 + 名称 + 计数 + 新建按钮。
       * @param {object} props - 组 props
       * @returns {object} React 节点
       */
      /**
       * 设置面板：保留条数、默认时间范围、默认工作区、是否记住上次选择。
       * 作为浮层挂在区段头齿轮按钮下。
       */
      function SettingsPanel(props) {
        var cfg = props.cfg
        var t = props.t
        var onChange = props.onChange
        var keepOptions = [0, 1, 2, 3, 5, 8]
        return jsxs('div', { ref: props.panelRef, className: 'wsb-panel', role: 'dialog', children: [
          jsxs('div', { key: 'k1', className: 'wsb-panel-row', children: [
            jsxs('span', { key: 'l', className: 'wsb-panel-label', children: t('settings.keep') }),
            jsxs('div', { key: 'r', className: 'wsb-panel-seg', children: keepOptions.map(function (n) {
              return jsx('button', {
                key: 'k' + n,
                className: 'wsb-panel-seg-btn' + (cfg.idleKeep === n ? ' is-on' : ''),
                onClick: function () { onChange({ idleKeep: n }) },
                children: String(n),
              })
            }) }),
          ] }),
          jsxs('div', { key: 'k2', className: 'wsb-panel-row', children: [
            jsxs('span', { key: 'l', className: 'wsb-panel-label', children: t('settings.defaultRange') }),
            jsxs('div', { key: 'r', className: 'wsb-panel-seg', children: model.TIME_RANGES_ORDER.map(function (key) {
              var def = model.TIME_RANGES[key]
              return jsx('button', {
                key: key,
                className: 'wsb-panel-seg-btn' + (cfg.defaultRange === key ? ' is-on' : ''),
                onClick: function () { onChange({ defaultRange: key }) },
                children: t('range.' + def.labelKey),
              })
            }) }),
          ] }),
          jsxs('div', { key: 'k3', className: 'wsb-panel-row', children: [
            jsxs('span', { key: 'l', className: 'wsb-panel-label', children: t('settings.defaultScope') }),
            jsxs('select', {
              key: 'r',
              className: 'wsb-panel-select',
              value: cfg.defaultScope === null ? '' : cfg.defaultScope,
              onChange: function (event) {
                onChange({ defaultScope: event.target.value === '' ? null : event.target.value })
              },
              children: [
                jsx('option', { key: 'all', value: '', children: t('scope.all') }),
              ].concat(props.workspaces.map(function (ws) {
                return jsx('option', { key: ws.id, value: ws.id, children: ws.title })
              })),
            }),
          ] }),
          jsxs('div', { key: 'k4', className: 'wsb-panel-row', children: [
            jsxs('span', { key: 'l', className: 'wsb-panel-label', children: t('settings.remember') }),
            jsx('button', {
              key: 'r',
              className: 'wsb-switch' + (cfg.remember ? ' is-on' : ''),
              role: 'switch',
              'aria-checked': cfg.remember,
              onClick: function () { onChange({ remember: !cfg.remember }) },
              children: jsx('span', { className: 'wsb-switch-knob' }),
            }),
          ] }),
        ] })
      }

      function GroupHead(props) {
        var group = props.group
        // 计数只显示该工作区的会话总数。
        // 曾经用过「活跃数 · 总数」两段式，但活跃数已由「有进行中的组排前面」
        // 和行内的状态图标表达，组头再挂一个数字是冗余，
        // 而且只在部分组出现会让格式参差（2026-11-19 Leo 拍板）。
        var countText = props.t('group.count', { n: group.count })
        return jsxs('div', {
          className: 'wsb-group-head',
          'data-row-key': 'workspace:' + group.id,
          onClick: function () { props.onOpen(group.id) },
          children: [
            jsx('span', { className: 'wsb-group-folder', children: jsx(IconFolderOpenRegular, { size: 14 }) }),
            jsx('span', { className: 'wsb-group-name', children: group.ungrouped ? props.t('group.ungrouped') : group.title }),
            jsx('span', { className: 'wsb-group-count', children: countText }),
            jsx('span', { className: 'wsb-group-spacer' }),
            // 「未分组」没有工作区实体，无法在其中新建会话 ——
            // 出厂 UngroupedProjectRow 同样只提供 reorder:false、没有 create。
            group.ungrouped ? null : jsx('button', {
              className: 'wsb-group-add',
              title: props.t('action.newSession'),
              'aria-label': props.t('action.newSession'),
              onClick: function (event) { event.stopPropagation(); props.onNewSession(group.id) },
              children: jsx(IconPlusOutlineRegular, { size: 12 }),
            }),
          ],
        })
      }

      /**
       * 取错误对象的可显示文案。
       * WorkspaceCreateError / DirectoryBrowseError 的 message 由 Host 给出，可直接展示；
       * 非 Error 兜底 String()，避免错误行显示 undefined。
       * @param {any} error - 抛出的错误
       * @returns {string} 文案
       */
      function messageOf(error) {
        if (error !== null && typeof error === 'object' && typeof error.message === 'string' && error.message !== '') {
          return error.message
        }
        return String(error)
      }

      /**
       * 「添加工作区」对话框：自绘目录浏览（不用 navigation.pickDirectory ——
       * 它要 Host 的 native chooser 能力，web 端不保证可用）。
       *
       * 挂在 WorkspaceBoard 的返回树里（与设置面板同级），但用原生 <dialog> +
       * showModal 放进 top layer：侧栏的 .scrollRegion 带 container-type: size
       * （布局包含），普通 position: fixed 会被它当成包含块、再被侧栏宽度裁掉，
       * 420px 的对话框只有走 top layer 才能真居中且不被裁剪。
       *
       * 状态：listing（当前目录）/ loading / error / showHidden / newName / busy。
       * 竞态：listSeq 自增序号，慢返回的旧 listDirectory 结果直接丢弃（同搜索的 abort 思路）。
       * @param {object} props - t / navigation / workspaces / onClose
       * @returns {object} React 节点
       */
      function AddWorkspaceDialog(props) {
        var t = props.t
        var navigation = props.navigation
        var workspaces = props.workspaces
        var dialogRef = useRef(null)
        var listingState = useState(null)
        var listing = listingState[0]
        var setListing = listingState[1]
        var loadingState = useState(true)
        var loading = loadingState[0]
        var setLoading = loadingState[1]
        var errorState = useState('')
        var error = errorState[0]
        var setError = errorState[1]
        var hiddenState = useState(false)
        var showHidden = hiddenState[0]
        var setShowHidden = hiddenState[1]
        var nameState = useState('')
        var newName = nameState[0]
        var setNewName = nameState[1]
        var busyState = useState(false)
        var busy = busyState[0]
        var setBusy = busyState[1]
        var listSeq = useRef(0)

        /**
         * 拉取一个目录。path 缺省 = Host 家目录（listDirectory() 无参语义）。
         * @param {string} [path] - 目标目录
         */
        function load(path) {
          listSeq.current += 1
          var seq = listSeq.current
          setLoading(true)
          setError('')
          var request = path === undefined ? navigation.listDirectory() : navigation.listDirectory(path)
          request.then(function (result) {
            if (seq !== listSeq.current) return
            setListing(result)
            setLoading(false)
          }).catch(function (reason) {
            if (seq !== listSeq.current) return
            setLoading(false)
            setError(t('addWorkspace.failed', { message: messageOf(reason) }))
          })
        }

        // 每次打开都从 Host 家目录重新读，不复用上次的目录缓存。
        useEffect(function () {
          load()
        }, [])

        // 原生 dialog 进 top layer（绕开侧栏容器的包含块与裁剪）。
        // 不支持 showModal 的环境（含离线挂载测试的假节点）保持普通渲染。
        useEffect(function () {
          var node = dialogRef.current
          if (node === null || node === undefined || typeof node.showModal !== 'function') return undefined
          try {
            if (!node.open) node.showModal()
          } catch (reason) {
            // 已被移出文档等场景：不阻断对话框本身
          }
          return function () {
            try {
              if (typeof node.close === 'function' && node.open) node.close()
            } catch (reason) {
              // 已关闭
            }
          }
        }, [])

        /** 新建子目录：空名不提交；成功后重读当前目录并清空输入。 */
        function createFolder() {
          var name = newName.trim()
          if (name === '' || listing === null || busy) return
          var path = listing.path
          setBusy(true)
          setError('')
          navigation.createDirectory(path, name).then(function () {
            setBusy(false)
            setNewName('')
            load(path)
          }).catch(function (reason) {
            setBusy(false)
            setError(t('addWorkspace.failed', { message: messageOf(reason) }))
          })
        }

        /** 把当前目录注册成工作区；成功后关闭（侧栏列表由 root hook 自行刷新）。 */
        function confirmOpen() {
          if (listing === null || busy) return
          var path = listing.path
          setBusy(true)
          setError('')
          workspaces.create({ path: path }).then(function () {
            setBusy(false)
            props.onClose()
          }).catch(function (reason) {
            setBusy(false)
            setError(t('addWorkspace.failed', { message: messageOf(reason) }))
          })
        }

        /**
         * 一级面包屑按钮。当前级不可点（disabled）。
         * @param {object} crumb - DirectoryEntry
         * @param {boolean} isCurrent - 是否当前目录
         * @param {string} key - React key
         * @returns {object} React 节点
         */
        function crumbNode(crumb, isCurrent, key) {
          return jsx('button', {
            key: key,
            type: 'button',
            className: 'wsb-add-crumb' + (isCurrent ? ' is-current' : ''),
            disabled: isCurrent,
            title: crumb.path,
            onClick: function () { load(crumb.path) },
            children: crumb.name,
          })
        }

        /**
         * 一行子目录按钮。
         * @param {object} entry - DirectoryEntry
         * @param {string} key - React key
         * @returns {object} React 节点
         */
        function entryNode(entry, key) {
          return jsxs('button', {
            key: key,
            type: 'button',
            className: 'wsb-add-row',
            title: entry.path,
            onClick: function () { load(entry.path) },
            children: [
              jsx('span', { key: 'ico', className: 'wsb-add-row-ico', children: jsx(IconFolderOpenRegular, { size: 14 }) }),
              jsx('span', { key: 'name', className: 'wsb-add-row-name', children: entry.name }),
            ],
          })
        }

        var crumbs = listing === null ? [] : listing.crumbs
        var crumbNodes = []
        for (var c = 0; c < crumbs.length; c += 1) {
          // 根面包屑的 name 本身就是 '/'，再用 '/' 当分隔符会显示成 "/ / Users"；
          // 分隔符换成 › 之后层级一眼分得开。
          if (c > 0) crumbNodes.push(jsx('span', { key: 'sep' + c, className: 'wsb-add-crumb-sep', children: '›' }))
          crumbNodes.push(crumbNode(crumbs[c], c === crumbs.length - 1, 'crumb' + c))
        }

        // hidden 是 Host 平台的 dot 文件约定，显示与否由客户端决定（默认不显示）。
        var visible = listing === null ? [] : listing.entries.filter(function (entry) {
          return showHidden || !entry.hidden
        })
        var listChildren = []
        if (loading) {
          listChildren.push(jsx('div', { key: 'loading', className: 'wsb-add-note', children: t('addWorkspace.loading') }))
        }
        // 换目录时保留上一级列表，避免点一下就整片闪白（旧结果由 listSeq 兜底丢弃）。
        if (listing !== null) {
          if (visible.length === 0 && !loading) {
            listChildren.push(jsx('div', { key: 'empty', className: 'wsb-add-note', children: t('addWorkspace.empty') }))
          }
          for (var e = 0; e < visible.length; e += 1) {
            listChildren.push(entryNode(visible[e], 'entry' + e))
          }
          if (listing.truncated) {
            listChildren.push(jsx('div', { key: 'truncated', className: 'wsb-add-note', children: t('addWorkspace.truncated') }))
          }
        }

        return jsx('dialog', {
          ref: dialogRef,
          className: 'wsb-add',
          role: 'dialog',
          'aria-modal': 'true',
          'aria-label': t('addWorkspace.title'),
          // 原生 dialog 的 Esc 走 cancel；preventDefault 后由组件状态统一关闭。
          onCancel: function (event) {
            if (event !== undefined && typeof event.preventDefault === 'function') event.preventDefault()
            props.onClose()
          },
          onKeyDown: function (event) {
            if (event.key !== 'Escape') return
            if (typeof event.stopPropagation === 'function') event.stopPropagation()
            props.onClose()
          },
          children: [
            jsxs('div', { key: 'head', className: 'wsb-add-head', children: [
              jsx('span', { key: 'title', className: 'wsb-add-title', children: t('addWorkspace.title') }),
              jsx('button', {
                key: 'close',
                type: 'button',
                className: 'wsb-add-close',
                'aria-label': t('addWorkspace.close'),
                title: t('addWorkspace.close'),
                onClick: props.onClose,
                children: '×',
              }),
            ] }),
            jsx('div', { key: 'crumbs', className: 'wsb-add-crumbs', children: crumbNodes }),
            jsxs('div', { key: 'new', className: 'wsb-add-new', children: [
              jsx('input', {
                key: 'input',
                className: 'wsb-add-input',
                type: 'text',
                maxLength: 128,
                placeholder: t('addWorkspace.newFolderPlaceholder'),
                value: newName,
                onChange: function (event) { setNewName(event.target.value) },
                onKeyDown: function (event) {
                  if (event.key !== 'Enter') return
                  if (typeof event.stopPropagation === 'function') event.stopPropagation()
                  createFolder()
                },
              }),
              jsx('button', {
                key: 'create',
                type: 'button',
                className: 'wsb-add-create',
                disabled: busy || listing === null,
                onClick: createFolder,
                children: t('addWorkspace.create'),
              }),
            ] }),
            jsx('div', { key: 'list', className: 'wsb-add-list', children: listChildren }),
            jsxs('div', { key: 'foot', className: 'wsb-add-foot', children: [
              jsx('span', {
                key: 'error',
                className: 'wsb-add-error' + (error === '' ? '' : ' is-on'),
                title: error,
                children: error,
              }),
              jsxs('button', {
                key: 'hidden',
                type: 'button',
                className: 'wsb-add-toggle' + (showHidden ? ' is-on' : ''),
                role: 'switch',
                'aria-checked': showHidden,
                onClick: function () { setShowHidden(function (v) { return !v }) },
                children: [
                  jsx('span', { key: 'box', className: 'wsb-add-check' }),
                  jsx('span', { key: 'label', children: t('addWorkspace.showHidden') }),
                ],
              }),
              jsx('button', {
                key: 'cancel',
                type: 'button',
                className: 'wsb-add-btn',
                onClick: props.onClose,
                children: t('addWorkspace.cancel'),
              }),
              jsx('button', {
                key: 'open',
                type: 'button',
                className: 'wsb-add-btn is-primary',
                disabled: busy || listing === null,
                onClick: confirmOpen,
                children: t('addWorkspace.open'),
              }),
            ] }),
          ],
        })
      }

      /**
       * 主视图组件（slot 注册用）：只按 props.wide 分流，不持任何 hooks。
       *
       * C10：折叠态此前也照样执行全部 4 个 useMemo（投影/分组/时间线/计数），
       * 算完丢掉纯浪费。这里拆成无 hooks 的外层 + 承载全部逻辑的宽屏内层，
       * rail 阶段只渲染一个搜索按钮，投影计算彻底不跑。
       * @param {object} props - slot 组合 props
       * @returns {object} React 节点
       */
      function WorkspaceBoard(props) {
        styles.installStyles(document)
        if (!props.wide) {
          return jsx(RailView, {
            t: props.t,
            expandSidebar: props.expandSidebar,
            requestOpenSearch: function () { railSearchPending = true },
          })
        }
        return jsx(WorkspaceBoardWide, props)
      }

      /**
       * 宽屏（展开态）主视图：全部 hooks / memo / 渲染都在这里。
       * @param {object} props - slot 组合 props
       * @returns {object} React 节点
       */
      function WorkspaceBoardWide(props) {
        var t = props.t

        // 设置：读 localStorage（读不到就是默认值）。
        var settingsState = useState(function () {
          return settings.readSettings(typeof localStorage !== 'undefined' ? localStorage : null)
        })
        var cfg = settingsState[0]
        var setCfg = settingsState[1]
        // 同步镜像：让回调在不依赖闭包里的旧 cfg 的情况下读到最新值。
        var cfgRef = useRef(cfg)
        cfgRef.current = cfg

        // 首次打开时的范围与工作区：记住开启就用上次，否则用默认值。
        // C12：initialScope 内部会 sanitize 一遍，原先每渲染都跑一次；
        // 移进 useState 初始化器后只在挂载时算一次。
        var viewState = useState('skeleton')
        var view = viewState[0]
        var setView = viewState[1]
        var rangeState = useState(function () { return settings.initialScope(cfg).range })
        var timeRange = rangeState[0]
        var setTimeRange = rangeState[1]
        var scopeState = useState(function () { return settings.initialScope(cfg).scopeId })
        var scopeId = scopeState[0]
        var setScopeId = scopeState[1]
        var menuState = useState(false)
        var menuOpen = menuState[0]
        var setMenuOpen = menuState[1]
        var menuRef = useRef(null)
        // C2：搜索开关只有这一个状态。此前另有一个 searchOpen 永不置 true，
        // Esc / × 关的是它，于是真正控制搜索栏的 searchToggle 一直开着，
        // 表现为「搜索栏关不掉」。现在打开/关闭都只走 searchToggle。
        var searchState = useState(false)
        var searchToggle = searchState[0]
        var setSearchToggle = searchState[1]
        var queryState = useState('')
        var query = queryState[0]
        var setQuery = queryState[1]
        // v1.3.1：搜索结果拆成两路 —— 本地匹配（标题/工作区名）由 model.searchLocal
        // 随 query 立即算出；服务端只负责内容搜索那一路，它的状态收进这一个状态机。
        // status：idle（没在搜）/ loading（防抖等待或请求在途）/ ready（远端已回，
        // 即便 0 条）/ failed（禁用、报错、超时）。
        var remoteState = useState(idleRemote)
        var remote = remoteState[0]
        var setRemote = remoteState[1]
        var searchInputRef = useRef(null)
        var searchAbortRef = useRef(null)
        var closeAdd = useCallback(function () { setAddOpen(false) }, [])
        var openAdd = useCallback(function () { setAddOpen(true) }, [])
        // C1：折叠态点搜索的「展开后开搜索」意图在模块级变量里，内层挂载时消费。
        useEffect(function () {
          if (!railSearchPending) return
          railSearchPending = false
          setSearchToggle(true)
        }, [])
        // 设置面板
        var panelState = useState(false)
        var panelOpen = panelState[0]
        var setPanelOpen = panelState[1]
        var panelRef = useRef(null)
        // 「添加工作区」对话框开关（自绘目录浏览，不用 Host 原生选择器）。
        var addState = useState(false)
        var addOpen = addState[0]
        var setAddOpen = addState[1]

        /**
         * 更新设置并立刻持久化。
         * 持久化不放在 setState 的 updater 里 —— updater 可能被 React 批处理延迟执行、
         * 严格模式下还会被调用两次，副作用放里面不可靠。
         */
        var updateCfg = useCallback(function (patch) {
          var next = settings.sanitize(Object.assign({}, cfgRef.current, patch))
          cfgRef.current = next
          settings.writeSettings(typeof localStorage !== 'undefined' ? localStorage : null, next)
          setCfg(next)
        }, [])

        /** 记下本次的范围与工作区选择（记住开关开着才写）。 */
        var persistSelection = useCallback(function (range, scope) {
          var prev = cfgRef.current
          if (!prev.remember) return
          var next = settings.rememberSelection(prev, range, scope)
          cfgRef.current = next
          settings.writeSettings(typeof localStorage !== 'undefined' ? localStorage : null, next)
          setCfg(next)
        }, [])

        /**
         * C7：切换工作区作用域并记忆。菜单「全部工作区」、菜单工作区项、
         * 分组头 onOpen 原先各自 setScopeId/setView 且漏了 persistSelection，
         * 导致「记住上次选择」对 scope 永远不生效。统一走这里。
         */
        var selectScope = useCallback(function (nextScope, nextView) {
          setScopeId(nextScope)
          setView(nextView)
          persistSelection(timeRange, nextScope)
        }, [timeRange, persistSelection])

        /**
         * C2：关闭搜索的唯一出口。关闭 = 收起搜索栏 + 清查询 + 清结果；
         * C5：同时终止在途请求，避免迟到的旧结果把已关闭的搜索又顶回来。
         */
        var closeSearch = useCallback(function () {
          if (searchAbortRef.current !== null) {
            searchAbortRef.current.abort()
            searchAbortRef.current = null
          }
          setSearchToggle(false)
          setQuery('')
          setRemote(function (prev) { return prev.status === 'idle' && prev.items.length === 0 ? prev : idleRemote() })
        }, [])

        // useContextMenu 是 hook：必须在组件顶层调用一次，把 getTriggerProps 传下去。
        var getTriggerProps = props.useContextMenu().getTriggerProps
        var list = props.useSessions(function (state) { return state })
        var statuses = props.useSessionStatus(function (state) { return state })
        var workspaceSnapshot = props.useWorkspaces(function (state) { return state })
        var panelInfo = props.usePanelInfo(function (info) { return info })

        // C9：now 按分钟粒度入 state。此前渲染期直接读当前时间，每次渲染都是
        // 新值，projected / rangeCounts / workspaceCounts 等 useMemo 全部落空。
        // 初始化对齐到整分钟，之后用 setTimeout 链对齐下一分钟边界推进，
        // 分钟内的重渲染 now 保持同一数值，memo 才能命中。
        var nowState = useState(function () { return Math.floor(Date.now() / 60000) * 60000 })
        var now = nowState[0]
        var setNow = nowState[1]
        useEffect(function () {
          var timer = null
          function schedule() {
            var delay = 60000 - (Date.now() % 60000)
            timer = setTimeout(function () {
              setNow(Math.floor(Date.now() / 60000) * 60000)
              schedule()
            }, delay)
          }
          schedule()
          return function () {
            if (timer !== null) clearTimeout(timer)
          }
        }, [])

        var sessions = useMemo(function () {
          var out = []
          for (var id in list.byId) {
            var row = list.byId[id]
            out.push({
              id: row.id,
              title: row.title !== undefined && row.title !== '' ? row.title : row.displayTitle,
              updatedAt: row.updatedAt,
              origin: row.origin,
              blank: row.blank,
              // 透传 Host 摘要里的运行标记：状态表未 baseline 时模型层用它兜底。
              running: row.running,
            })
          }
          return out
        }, [list])

        var workspaces = useMemo(function () {
          return workspaceSnapshot.items.map(function (ws) {
            return {
              id: ws.workspaceId,
              title: ws.title,
              path: ws.path,
              sessionIds: ws.sessionIds,
            }
          })
        }, [workspaceSnapshot])

        // 出厂给一个查询的合并行上限（Host 层的 SESSION_SEARCH_RESULT_LIMIT）。
        // 本插件没 inject 出厂的 WorkspaceBrowserInjected，拿不到就按 50 兜底。
        var searchResultLimit = props.searchResultLimit ?? 50

        // 本地匹配：标题 / 所属工作区名，大小写不敏感。纯客户端、无网络，
        // 所以输入即出结果 —— 服务端内容搜索被禁用时这是唯一一路结果。
        var localMatches = useMemo(function () {
          return model.searchLocal({
            sessions: sessions,
            workspaces: workspaces,
            archivedIds: workspaceSnapshot.archivedSessionIds,
            query: query,
            limit: searchResultLimit,
          })
        }, [sessions, workspaces, workspaceSnapshot.archivedSessionIds, query, searchResultLimit])

        var statusFacts = useMemo(function () {
          var out = {}
          statuses.forEach(function (status, id) {
            out[id] = {
              running: status.running,
              pendingKind: status.pendingInteraction === undefined ? undefined : status.pendingInteraction.kind,
              completionUnread: status.completionUnread,
            }
          })
          return out
        }, [statuses])

        var projected = useMemo(function () {
          return model.projectRows({
            sessions: sessions,
            workspaces: workspaces,
            statuses: statusFacts,
            archivedIds: workspaceSnapshot.archivedSessionIds,
            timeRange: timeRange,
            now: now,
            t: t,
          })
        }, [sessions, workspaces, statusFacts, workspaceSnapshot.archivedSessionIds, timeRange, now, t])

        // C13（消费侧）：持久化下来的 scopeId 可能指向已删除/改名的工作区。
        // 等 workspace 列表 ready 后校验：既非 null、非「未分组」、又不在列表里
        // → 回退「全部工作区」，并把持久化里的非法值一并清掉，避免下次再踩。
        useEffect(function () {
          if (workspaceSnapshot.phase !== 'ready') return
          if (scopeId === null || scopeId === model.UNGROUPED_ID) return
          var exists = workspaces.some(function (ws) { return ws.id === scopeId })
          if (exists) return
          setScopeId(null)
          var current = cfgRef.current
          var patch = {}
          if (current.lastScope === scopeId) patch.lastScope = null
          if (current.defaultScope === scopeId) patch.defaultScope = null
          if (Object.keys(patch).length > 0) updateCfg(patch)
        }, [workspaceSnapshot.phase, workspaces, scopeId, updateCfg])

        // 当前打开的会话：主视图保留的那个。必须先于 groups 求值，
        // 因为骨架视图要靠它把当前会话补进列表。
        var currentId = useMemo(function () {
          if (panelInfo.activePanelId !== null) return undefined
          for (var id in list.byId) {
            if ((list.byId[id].retainedBy.mainView ?? 0) > 0) return id
          }
          return undefined
        }, [list, panelInfo])

        // C11：搜索激活时列表体由搜索结果替换，分组/时间线算完就丢。
        // 用 searchActive 在 memo 内部短路，避免每次输入都白跑一轮投影派生。
        // v1.3.1：判据改成「搜索栏开着 + query 非空」—— 本地匹配不依赖服务端，
        // 不能等远端结果落地才算激活（原来 results !== null，服务端一禁用就白屏）。
        var searchActive = searchToggle && query.trim() !== ''

        // 合并：本地命中优先保留，远端按 sessionId 去重补进来，再统一按
        // SessionSummary.updatedAt 倒序（本地和远端都不带一致的时间排序保证）。
        var merged = useMemo(function () {
          if (!searchActive) return []
          var seen = new Set()
          var items = []
          var i
          for (i = 0; i < localMatches.length; i += 1) {
            var local = localMatches[i]
            seen.add(local.sessionId)
            items.push({ sessionId: local.sessionId, matchedBy: local.matchedBy })
          }
          for (i = 0; i < remote.items.length; i += 1) {
            var item = remote.items[i]
            if (seen.has(item.sessionId)) continue
            seen.add(item.sessionId)
            items.push({ sessionId: item.sessionId, matchedBy: 'content' })
          }
          items.sort(function (a, b) {
            var ma = list.byId[a.sessionId]
            var mb = list.byId[b.sessionId]
            var ta = ma !== undefined ? ma.updatedAt : 0
            var tb = mb !== undefined ? mb.updatedAt : 0
            if (tb !== ta) return tb - ta
            if (a.sessionId === b.sessionId) return 0
            return a.sessionId < b.sessionId ? -1 : 1
          })
          return items.slice(0, searchResultLimit)
        }, [searchActive, localMatches, remote.items, list, searchResultLimit])

        var groups = useMemo(function () {
          if (searchActive) return []
          return model.deriveSkeleton(workspaces, projected.byWorkspace, currentId, projected.ungrouped, cfg.idleKeep)
        }, [workspaces, projected, currentId, cfg.idleKeep, searchActive])

        var segments = useMemo(function () {
          if (searchActive) return []
          var rows = scopeId === null
            ? projected.rows
            : projected.rows.filter(function (r) { return r.workspaceId === scopeId })
          return model.deriveTimeline(rows, t)
        }, [projected, scopeId, t, searchActive])

        var rangeCounts = useMemo(function () {
          return model.countByRange(sessions, workspaceSnapshot.archivedSessionIds, now)
        }, [sessions, workspaceSnapshot.archivedSessionIds, now])

        var workspaceCounts = useMemo(function () {
          return model.countByWorkspace(
            sessions, workspaces, workspaceSnapshot.archivedSessionIds, timeRange, now,
          )
        }, [sessions, workspaces, workspaceSnapshot.archivedSessionIds, timeRange, now])

        var navigation = props.navigation
        var open = useCallback(function (sessionId) {
          navigation.openSession(sessionId)
        }, [navigation])
        var startSession = useCallback(function (workspaceId) {
          navigation.startSession(workspaceId)
        }, [navigation])

        // 搜索：250ms 防抖，后一次查询取代前一次。
        // C5：清空 query 与依赖变化/卸载时都必须 abort 在途请求，
        // 否则慢请求的旧结果会盖掉新输入（或已关闭的搜索）。
        // v1.3.1：防抖只作用于远端请求 —— 本地匹配在 useMemo 里随 query 立即出结果；
        // 远端进入 loading 也在这里立刻置位（不等防抖），避免空结果闪一下「没有匹配」。
        useEffect(function () {
          if (!searchToggle) return undefined
          var trimmed = query.trim()
          if (trimmed === '') {
            if (searchAbortRef.current !== null) {
              searchAbortRef.current.abort()
              searchAbortRef.current = null
            }
            // 已经是清空态就别再 setState：打开搜索栏时多一次重渲染会把输入框挪掉。
            setRemote(function (prev) { return prev.status === 'idle' && prev.items.length === 0 ? prev : idleRemote() })
            return undefined
          }
          setRemote(function (prev) {
            if (prev.status === 'loading' && prev.items.length === 0) return prev
            return { status: 'loading', items: [], hasMore: false }
          })
          var timer = setTimeout(function () {
            if (searchAbortRef.current !== null) searchAbortRef.current.abort()
            var abort = new AbortController()
            searchAbortRef.current = abort
            var remoteSessions = props.sessions
            // 0.4.0-rc.1 删除了 search(trimmed, signal)，改为 searchStream(request, signal)
            // 异步迭代器。双版本并存：有 searchStream 用新接口，否则走 0.3.0 的旧 search。
            if (typeof remoteSessions.searchStream === 'function') {
              Promise.resolve().then(function () {
                return model.consumeSearchStream(remoteSessions.searchStream({ query: trimmed }, abort.signal))
              }).then(function (outcome) {
                if (abort.signal.aborted) return
                setRemote(outcome)
              }).catch(function () {
                if (abort.signal.aborted) return
                setRemote({ status: 'failed', items: [], hasMore: false })
              })
              return
            }
            remoteSessions.search(trimmed, abort.signal).then(function (result) {
              if (abort.signal.aborted) return
              if (!result.ok) { setRemote({ status: remoteFailureStatus(result.error), items: [], hasMore: false }); return }
              setRemote({ status: 'ready', items: result.value.items, hasMore: result.value.hasMore })
            }).catch(function () {
              if (abort.signal.aborted) return
              setRemote({ status: 'failed', items: [], hasMore: false })
            })
          }, 250)
          return function () {
            clearTimeout(timer)
            if (searchAbortRef.current !== null) {
              searchAbortRef.current.abort()
              searchAbortRef.current = null
            }
          }
        }, [query, searchToggle, props.sessions])

        // 打开搜索时聚焦输入框
        useEffect(function () {
          if (!searchToggle) return
          if (searchInputRef.current !== null) searchInputRef.current.focus()
        }, [searchToggle])

        // 点外面关菜单
        useEffect(function () {
          if (!menuOpen) return undefined
          var onDown = function (event) {
            if (menuRef.current !== null && menuRef.current.contains(event.target)) return
            setMenuOpen(false)
          }
          document.addEventListener('pointerdown', onDown, true)
          return function () { document.removeEventListener('pointerdown', onDown, true) }
        }, [menuOpen])

        // 点外面关设置面板；打开菜单时互斥。
        useEffect(function () {
          if (!panelOpen) return undefined
          var onDown = function (event) {
            if (panelRef.current !== null && panelRef.current.contains(event.target)) return
            if (menuRef.current !== null && menuRef.current.contains(event.target)) return
            setPanelOpen(false)
          }
          document.addEventListener('pointerdown', onDown, true)
          return function () { document.removeEventListener('pointerdown', onDown, true) }
        }, [panelOpen])

        // 菜单与设置面板互斥打开。
        useEffect(function () {
          if (menuOpen) setPanelOpen(false)
        }, [menuOpen])
        useEffect(function () {
          if (panelOpen) setMenuOpen(false)
        }, [panelOpen])
        // 添加工作区对话框打开时收起菜单与设置面板（浮层互斥）。
        useEffect(function () {
          if (!addOpen) return
          setMenuOpen(false)
          setPanelOpen(false)
        }, [addOpen])

        var scopeName = scopeId === null
          ? t('scope.all')
          : scopeId === model.UNGROUPED_ID
            ? t('group.ungrouped')
            : (workspaces.find(function (ws) { return ws.id === scopeId }) || { title: t('scope.all') }).title

        // 区段头的计数 = 当前「时间范围 + 工作区作用域」下的会话总数。
        // 骨架视图显示每组 1 条空闲会话，所以行数远小于计数，这里计的是会话总数。
        var ungroupedCount = useMemo(function () {
          return projected.ungrouped.length
        }, [projected])
        var visibleCount = scopeId === null
          ? (rangeCounts[timeRange] ?? 0)
          : scopeId === model.UNGROUPED_ID
            ? ungroupedCount
            : (workspaceCounts.get(scopeId) ?? 0)

        var menu = null
        if (menuOpen) {
          var rangeItems = model.TIME_RANGES_ORDER.map(function (key) {
            var def = model.TIME_RANGES[key]
            return jsx('button', {
              key: key,
              className: 'wsb-range' + (timeRange === key ? ' is-on' : ''),
              onClick: function () { setTimeRange(key); persistSelection(key, scopeId) },
              children: [
                jsx('span', { key: 'label', children: t('range.' + def.labelKey) }),
                jsx('span', { key: 'n', className: 'wsb-range-n', children: String(rangeCounts[key] ?? 0) }),
              ],
            })
          })
          var wsItems = workspaces.map(function (ws) {
            var n = workspaceCounts.get(ws.id) ?? 0
            return jsxs('div', {
              key: ws.id,
              className: 'wsb-menu-item' + (scopeId === ws.id ? ' is-on' : ''),
              onClick: function () { selectScope(ws.id, 'timeline'); setMenuOpen(false) },
              children: [
                jsx('span', { key: 'ico', className: 'wsb-menu-ico', children: jsx(IconFolderOpenRegular, { size: 14 }) }),
                jsx('span', { key: 'name', className: 'wsb-menu-name', children: ws.title }),
                jsx('span', { key: 'n', className: 'wsb-menu-n', children: String(n) }),
                jsx('button', {
                  key: 'add',
                  className: 'wsb-menu-add',
                  title: t('action.newSession'),
                  'aria-label': t('action.newSession'),
                  onClick: function (event) { event.stopPropagation(); startSession(ws.id); setMenuOpen(false) },
                  children: jsx(IconPlusOutlineRegular, { size: 12 }),
                }),
              ],
            })
          })
          menu = jsxs('div', {
            ref: menuRef,
            className: 'wsb-menu',
            role: 'menu',
            children: [
              jsx('div', { key: 'label', className: 'wsb-menu-label', children: t('menu.range') }),
              jsxs('div', { key: 'ranges', className: 'wsb-ranges', children: rangeItems }),
              jsx('div', { key: 'sep1', className: 'wsb-menu-sep' }),
              jsx('div', { key: 'label2', className: 'wsb-menu-label', children: t('menu.workspaces') }),
              jsxs('div', {
                key: 'all',
                className: 'wsb-menu-item' + (scopeId === null ? ' is-on' : ''),
                onClick: function () { selectScope(null, 'skeleton'); setMenuOpen(false) },
                children: [
                  jsx('span', { key: 'ico', className: 'wsb-menu-ico' }),
                  jsx('span', { key: 'name', className: 'wsb-menu-name', children: t('menu.all') }),
                  jsx('span', { key: 'n', className: 'wsb-menu-n', children: String(rangeCounts.all) }),
                ],
              }),
              wsItems,
              // 「工作区」组列表末尾：添加工作区入口（出厂侧栏的等价入口）。
              jsxs('div', {
                key: 'add',
                className: 'wsb-menu-item',
                onClick: function () { setMenuOpen(false); openAdd() },
                children: [
                  jsx('span', { key: 'ico', className: 'wsb-menu-ico', children: jsx(IconProjectAddOutlineRegular, { size: 14 }) }),
                  jsx('span', { key: 'name', className: 'wsb-menu-name', children: t('menu.addWorkspace') }),
                ],
              }),
            ],
          })
        }

        // C11：搜索激活时不再构造列表体，groups/segments 也已在 memo 里短路。
        var body = []
        if (!searchActive) {
          if (view === 'skeleton' && scopeId === null) {
            body = groups.map(function (group) {
              return jsxs('div', { key: group.id, className: 'wsb-group', children: [
                jsx(GroupHead, {
                  key: 'head',
                  group: group,
                  t: t,
                  onOpen: function (id) { selectScope(id, 'timeline') },
                  onNewSession: startSession,
                }),
                group.rows.map(function (row) {
                  return jsx(SessionRow, {
                    key: row.id,
                    row: row,
                    twoLine: false,
                    current: row.id === currentId,
                    open: open,
                    getTriggerProps: getTriggerProps,
                    t: t,
                  })
                }),
              ] })
            })
          } else {
            body = segments.map(function (segment) {
              return jsxs(react.Fragment, { key: segment.bucket, children: [
                jsxs('div', { key: 'd', className: 'wsb-divider', children: [
                  jsx('span', { key: 'l', className: 'wsb-divider-label', children: segment.title }),
                  jsx('i', { key: 'r', className: 'wsb-divider-line' }),
                ] }),
                segment.rows.map(function (row) {
                  return jsx(SessionRow, {
                    key: row.id,
                    row: row,
                    // 双行只在「跨工作区时间线」用 —— 那里副行带工作区名，是真信息。
                    // 单工作区视图全是同一个组，副行只剩时间戳，双行既浪费空间，
                    // 又让时间戳孤零零落在第二行右下（与骨架视图割裂）。
                    // → 单工作区走单行，样式与骨架视图完全一致（2026-11-26 Leo 拍板方案 B）。
                    twoLine: scopeId === null,
                    showWorkspace: scopeId === null,
                    current: row.id === currentId,
                    open: open,
                    getTriggerProps: getTriggerProps,
                    t: t,
                  })
                }),
              ] })
            })
          }
        }

        // 空态：「新建会话」只在有工作区时渲染 —— 没有工作区时点了也无处可去，
        // 静默无操作比不渲染更糟（C8）。
        var emptyState = jsxs('div', { className: 'wsb-empty', children: [
          jsx('div', { key: 't', className: 'wsb-empty-title', children: t('empty.title') }),
          jsx('div', { key: 'h', className: 'wsb-empty-hint', children: t('empty.hint') }),
          workspaces.length === 0 ? null : jsx('button', {
            key: 'b',
            className: 'wsb-empty-btn',
            onClick: function () {
              var first = workspaces[0]
              if (first !== undefined) startSession(first.id)
            },
            children: t('empty.button'),
          }),
        ] })

        var searchBar = null
        if (searchToggle) {
          searchBar = jsxs('div', { className: 'wsb-search', children: [
            jsx('input', {
              key: 'input',
              ref: searchInputRef,
              className: 'wsb-search-input',
              type: 'text',
              placeholder: t('action.search'),
              maxLength: 500,
              value: query,
              onChange: function (event) { setQuery(event.target.value) },
              onKeyDown: function (event) {
                if (event.key !== 'Escape') return
                // Esc 与右侧关闭按钮、区段头放大镜共用同一个关闭出口（C2）。
                event.stopPropagation()
                closeSearch()
              },
            }),
            jsx('button', {
              key: 'close',
              className: 'wsb-icon-btn',
              'aria-label': t('action.closeSearch'),
              onClick: closeSearch,
              children: jsx(IconSearchOutlineRegular, { size: 11 }),
            }),
          ] })
        }

        // 搜索结果体：C3 三处修复（时间/标题回退/真实状态）保留；
        // v1.3.1：本地结果优先渲染 —— 只要有本地命中就出结果，与远端成败无关。
        // 空结果才看远端状态机：loading 出载入中，failed 才报错，ready 才是「没有匹配」。
        var searchResults = null
        if (searchActive) {
          if (merged.length > 0) {
            searchResults = merged.map(function (item) {
              var meta = list.byId[item.sessionId]
              // SessionSummary 没有相对时间字段：必须由 updatedAt 现算。
              // 标题回退顺序按出厂口径：displayTitle → title → sessionId。
              var title = item.sessionId
              if (meta !== undefined) {
                if (meta.displayTitle !== undefined && meta.displayTitle !== '') title = meta.displayTitle
                else if (meta.title !== undefined && meta.title !== '') title = meta.title
              }
              // 搜索结果不在时间范围过滤里，不能从 projected.rows 反查工作区
              // （那批已按 timeRange 裁过）。直接用 workspaces 的 sessionIds 映射。
              var owner = model.resolveWorkspace(workspaces, item.sessionId)
              // 状态也不能写死 IDLE：走与列表行同一个 sessionState，
              // 兜底用 SessionSummary.running（状态表里没有 running 字段时生效）。
              var rowState = model.sessionState(
                statusFacts[item.sessionId],
                meta !== undefined ? meta.running : undefined,
              )
              return jsx(SessionRow, {
                key: item.sessionId,
                row: {
                  id: item.sessionId,
                  title: title,
                  updatedAt: meta !== undefined ? meta.updatedAt : now,
                  state: rowState,
                  workspaceId: owner.id,
                  workspaceTitle: owner.title,
                  time: meta !== undefined ? model.relativeTimeText(meta.updatedAt, now, t) : '',
                },
                twoLine: true,
                showWorkspace: true,
                current: false,
                open: open,
                getTriggerProps: getTriggerProps,
                t: t,
              })
            })
          } else if (remote.status === 'failed') {
            // 只有「本地也空 + 远端真失败」才报错：服务端禁用索引时本地照样出结果。
            searchResults = jsx('div', { className: 'wsb-empty', children: jsx('div', { className: 'wsb-empty-title', children: t('search.failed') }) })
          } else if (remote.status === 'disabled' || remote.status === 'ready') {
            // 部署没开内容搜索（openAt: never）时，本地标题已查过 —— 就是没匹配，
            // 不能显示「搜索失败」误导人。
            searchResults = jsx('div', { className: 'wsb-empty', children: jsx('div', { className: 'wsb-empty-title', children: t('search.empty') }) })
          } else {
            // loading / idle（防抖窗口期）：按载入中渲染，不能闪「没有匹配」。
            searchResults = jsx('div', { className: 'wsb-empty', children: jsx('div', { className: 'wsb-empty-title', children: t('loading') }) })
          }
        }

        // C4：出厂口径 ready = 会话列表 ready && 工作区 ready。
        // 首帧未就绪时显示 loading 占位，不能把「还没读到」误判成「没有会话」。
        var listReady = list.phase === 'ready' && workspaceSnapshot.phase === 'ready'
        var listContent
        if (!listReady) {
          listContent = jsx('div', { className: 'wsb-empty', children: jsx('div', { className: 'wsb-empty-title', children: t('loading') }) })
        } else if (searchActive) {
          listContent = searchResults
        } else if (body.length === 0) {
          listContent = emptyState
        } else {
          listContent = body
        }

        return jsxs('div', { className: 'wsb-root', children: [
          jsxs('div', { className: 'wsb-head', children: [
            jsx('span', { key: 'label', className: 'wsb-head-label', children: t('section.sessions') }),
            jsx('button', {
              key: 'count',
              className: 'wsb-head-count',
              title: t('scope.count', { n: visibleCount }),
              onClick: function () { selectScope(null, 'timeline') },
              children: String(visibleCount),
            }),
            jsx('button', {
              key: 'scope',
              className: 'wsb-scope',
              'aria-haspopup': 'menu',
              'aria-expanded': menuOpen,
              onClick: function () { setMenuOpen(function (v) { return !v }) },
              children: [
                jsx('span', { key: 't', className: 'wsb-scope-text', children: scopeName }),
                jsx(IconChevronDownOutlineRegular, { key: 'i', size: 11 }),
              ],
            }),
            jsx('span', { key: 'spacer', className: 'wsb-head-spacer' }),
            // 单工作区视图：在该工作区新建会话。
            // 骨架视图（scopeId === null）不放 —— 那里每个分组头自己带「+」，
            // 再加一个反而不知道该落到哪个工作区。
            scopeId === null || scopeId === model.UNGROUPED_ID ? null : jsx(NewSessionButton, {
              key: 'new',
              label: t('action.newSessionIn', { name: scopeName }),
              onClick: function () { startSession(scopeId) },
            }),
            // 添加工作区：出厂侧栏的入口随 WorkspaceBrowser 一起消失了，这里补上。
            jsx('button', {
              key: 'add',
              className: 'wsb-icon-btn',
              'aria-label': t('action.addWorkspace'),
              title: t('action.addWorkspace'),
              'aria-haspopup': 'dialog',
              'aria-expanded': addOpen,
              onClick: openAdd,
              children: jsx(IconProjectAddOutlineRegular, { size: 14 }),
            }),
            jsx('button', {
              key: 'settings',
              className: 'wsb-icon-btn' + (panelOpen ? ' is-on' : ''),
              'aria-label': t('action.settings'),
              title: t('action.settings'),
              'aria-haspopup': 'dialog',
              'aria-expanded': panelOpen,
              onClick: function () { setPanelOpen(function (v) { return !v }) },
              children: jsx(IconSettingsOutlineRegular, { size: 14 }),
            }),
            jsx('button', {
              key: 'search',
              className: 'wsb-icon-btn',
              'aria-label': t('action.search'),
              onClick: function () {
                // 再点一次 = 关闭，走与 Esc / 关闭按钮相同的 closeSearch（C2）。
                if (searchToggle) closeSearch()
                else setSearchToggle(true)
              },
              children: jsx(IconSearchOutlineRegular, { size: 14 }),
            }),
          ] }),
          searchBar,
          jsxs('div', { className: 'wsb-list', children: listContent }),
          menu,
          panelOpen ? jsx(SettingsPanel, {
            key: 'panel',
            panelRef: panelRef,
            cfg: cfg,
            t: t,
            workspaces: workspaces,
            onChange: updateCfg,
          }) : null,
          addOpen ? jsx(AddWorkspaceDialog, {
            key: 'add',
            t: t,
            navigation: navigation,
            workspaces: props.workspaces,
            onClose: closeAdd,
          }) : null,
        ] })
      }

      /**
       * 插件入口：注册 slot 条目。
       * @param {object} ctx - 客户端根 Context
       */
      /**
       * 主界面标题栏的新建会话按钮。
       *
       * 挂在 `conversation.header.leading`（single / root）—— 这个槽位出厂只声明不用，
       * 实测 DOM 存在但 0 子节点、无人占用，所以注册不会撞车。
       * 落点是**当前打开会话所在的工作区**（uiWorkspace.startSession 的
       * `workspaceId ?? currentWorkspaceId ?? recent` 语义）：网页端拿不到侧栏 scope
       * （那是出厂浏览器内部的 viewStore，插件够不着），所以不假装能跟随 scope。
       * @param {object} props - 组件 props
       * @returns {object} React 节点
       */
      function TitleNewSessionButton(props) {
        return jsx(NewSessionButton, {
          className: 'wsb-title-new',
          label: props.t('action.newSessionTitle'),
          onClick: function () { props.navigation.startSession() },
        })
      }

      function apply(ctx) {
        ctx.effect(function () {
          return ctx.locale.register(NS, { zh: locales.zh, en: locales.en })
        }, 'workspace-board: 字典')

        var navigation = ctx.get('uiWorkspace')
        var sessions = ctx.get('sessions')
        // 添加工作区入口要调 workspaces.create（把已存在目录注册成工作区）。
        var workspacesCtl = ctx.get('workspaces')

        ctx.effect(function () {
          return ctx.slots.inject('sidebar.workspaces', function () {
            return ctx.slots.register({
              name: 'sidebar.workspaces',
              // priority 数值最小者渲染；出厂是 0，-1 压过它。
              priority: -1,
              // 刻意不声明 children：出厂条目已声明那 5 个子槽，重复声明会抛错。
              locale: NS,
              inject: function () {
                return {
                  navigation: navigation,
                  sessions: sessions,
                  workspaces: workspacesCtl,
                }
              },
            }, WorkspaceBoard)
          })
        }, 'workspace-board: 接管侧栏会话区段')

        // 主界面标题栏：补一个新建会话按钮。
        // 网页端标题栏此前没有任何新建入口（出厂 HeaderLeadingControls 的按钮带
        // `desktop &&` 门禁，data-platform 只有 Electron 桌面端才打）。
        ctx.effect(function () {
          return ctx.slots.inject('conversation.header.leading', function () {
            return ctx.slots.register({
              name: 'conversation.header.leading',
              locale: NS,
              inject: function () {
                return {
                  navigation: navigation,
                }
              },
            }, TitleNewSessionButton)
          })
        }, 'workspace-board: 标题栏新建会话按钮')
      }

      exports.apply = apply
      exports.inject = ['slots', 'locale', 'shortcuts', 'sessions', 'uiWorkspace', 'workspaces']
      return module.exports
    },
  })
})()
