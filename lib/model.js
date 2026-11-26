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

/** 时间线分段标题。 */
export const TIMELINE_BUCKETS = {
  today: '今天',
  yesterday: '昨天',
  week: '本周',
  month: '本月',
  older: '更早',
}

// ---------------------------------------------------------------------------
// 纯函数：状态与时间
// ---------------------------------------------------------------------------

/**
 * 判定一条会话的展示状态。待回答优先于进行中。
 * @param {StatusFact | undefined} status - 实时状态
 * @returns {string} SESSION_STATE 之一
 */
export function sessionState(status) {
  if (status === undefined || status === null) return SESSION_STATE.IDLE
  if (typeof status.pendingKind === 'string' && PENDING_KINDS.has(status.pendingKind)) {
    return SESSION_STATE.PENDING
  }
  if (status.running === true) return SESSION_STATE.RUNNING
  return SESSION_STATE.IDLE
}

/**
 * 一天的开头（epoch ms）。本地时区。
 * @param {number} at - 参考时刻
 * @returns {number} 当天 00:00 的 epoch ms
 */
export function startOfDay(at) {
  const d = new Date(at)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}

/**
 * 判定一个时间戳落在哪个时间范围。
 * @param {number} at - 时间戳
 * @param {string} range - TIME_RANGES 的键
 * @param {number} now - 当前时间
 * @returns {boolean} 是否落在范围内
 */
export function inTimeRange(at, range, now) {
  const day = startOfDay(now)
  switch (range) {
    case 'today': return at >= day
    case 'week': return at >= day - 6 * 86400000
    case 'month': return at >= day - 29 * 86400000
    case 'older': return at < day - 29 * 86400000
    default: return true
  }
}

/**
 * 判定时间戳属于哪个时间线分段。
 * @param {number} at - 时间戳
 * @param {number} now - 当前时间
 * @returns {string} TIMELINE_BUCKETS 的键
 */
export function timelineBucket(at, now) {
  const day = startOfDay(now)
  if (at >= day) return 'today'
  if (at >= day - 86400000) return 'yesterday'
  if (at >= day - 6 * 86400000) return 'week'
  if (at >= day - 29 * 86400000) return 'month'
  return 'older'
}

/**
 * 相对时间文案（与 DSH 出厂 relativeTime 的分档一致：现在/分钟/小时/天/月/年）。
 * @param {number} at - 时间戳
 * @param {number} now - 当前时间
 * @returns {string} 相对时间文案
 */
export function relativeTimeText(at, now) {
  const MIN = 60000
  const HOUR = 3600000
  const DAY = 86400000
  const diff = Math.max(0, now - at)
  if (diff < MIN) return '刚刚'
  if (diff < HOUR) return `${Math.floor(diff / MIN)} 分钟`
  if (diff < DAY) return `${Math.floor(diff / HOUR)} 小时`
  if (diff < 30 * DAY) return `${Math.floor(diff / DAY)} 天`
  if (diff < 365 * DAY) return `${Math.floor(diff / (30 * DAY))} 个月`
  return `${Math.floor(diff / (365 * DAY))} 年`
}

// ---------------------------------------------------------------------------
// 纯函数：投影
// ---------------------------------------------------------------------------

/**
 * 把会话列表 + 工作区 + 状态表摊平成一份带工作区归属的行集合。
 * @param {object} input - 输入
 * @param {readonly SessionFact[]} input.sessions - 全部会话事实
 * @param {readonly WorkspaceFact[]} input.workspaces - 全部工作区事实
 * @param {Record<string, StatusFact>} input.statuses - 会话状态表
 * @param {readonly string[]} input.archivedIds - 已归档会话标识
 * @param {string} input.timeRange - 选中的时间范围
 * @param {number} input.now - 当前时间
 * @returns {{ rows: object[], byWorkspace: Map<string, object[]>, ungrouped: object[] }}
 */
export function projectRows(input) {
  const { sessions, workspaces, statuses = {}, archivedIds = [], timeRange = 'all', now } = input
  const archived = new Set(archivedIds)
  const owner = new Map()
  for (const ws of workspaces) {
    for (const id of ws.sessionIds) owner.set(id, ws)
  }
  const rows = []
  const byWorkspace = new Map()
  const ungrouped = []
  for (const ws of workspaces) byWorkspace.set(ws.id, [])
  for (const session of sessions) {
    if (session.origin === 'subagent') continue
    if (archived.has(session.id)) continue
    if (!inTimeRange(session.updatedAt, timeRange, now)) continue
    const ws = owner.get(session.id)
    const row = {
      id: session.id,
      title: session.title ?? '',
      updatedAt: session.updatedAt,
      state: sessionState(statuses[session.id]),
      // 未归属工作区的会话，workspaceId 记为 UNGROUPED_ID 而非 undefined，
      // 这样点「未分组」组头切到单组视图时，筛选用同一个标识能匹配上。
      workspaceId: ws === undefined ? UNGROUPED_ID : ws.id,
      workspaceTitle: ws === undefined ? '' : ws.title,
      time: relativeTimeText(session.updatedAt, now),
      bucket: timelineBucket(session.updatedAt, now),
    }
    rows.push(row)
    if (ws === undefined) ungrouped.push(row)
    else byWorkspace.get(ws.id).push(row)
  }
  rows.sort((a, b) => b.updatedAt - a.updatedAt || (a.id < b.id ? -1 : 1))
  // 组内也按时间倒序 —— 骨架视图要取「组内最近的空闲会话」，
  // 若组内数组保持插入顺序，取到的就不是最近的那条。
  for (const list of byWorkspace.values()) {
    list.sort((a, b) => b.updatedAt - a.updatedAt || (a.id < b.id ? -1 : 1))
  }
  ungrouped.sort((a, b) => b.updatedAt - a.updatedAt || (a.id < b.id ? -1 : 1))
  return { rows, byWorkspace, ungrouped }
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
 * @returns {Array<{ bucket: string, title: string, rows: object[] }>}
 */
export function deriveTimeline(rows) {
  const segments = []
  let current = null
  for (const row of rows) {
    if (current === null || current.bucket !== row.bucket) {
      current = { bucket: row.bucket, title: TIMELINE_BUCKETS[row.bucket] ?? '', rows: [] }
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
  const counts = { all: 0, today: 0, week: 0, month: 0, older: 0 }
  for (const session of sessions) {
    if (session.origin === 'subagent') continue
    if (archived.has(session.id)) continue
    counts.all += 1
    if (inTimeRange(session.updatedAt, 'today', now)) counts.today += 1
    if (inTimeRange(session.updatedAt, 'week', now)) counts.week += 1
    if (inTimeRange(session.updatedAt, 'month', now)) counts.month += 1
    if (inTimeRange(session.updatedAt, 'older', now)) counts.older += 1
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
  const counts = new Map(workspaces.map(ws => [ws.id, 0]))
  for (const session of sessions) {
    if (session.origin === 'subagent') continue
    if (archived.has(session.id)) continue
    if (!inTimeRange(session.updatedAt, timeRange, now)) continue
    const wsId = owner.get(session.id)
    if (wsId !== undefined) counts.set(wsId, (counts.get(wsId) ?? 0) + 1)
  }
  return counts
}
