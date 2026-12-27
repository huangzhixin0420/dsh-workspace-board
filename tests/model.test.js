/**
 * 纯逻辑层的单元测试：状态判定、相对时间字典文案、日历口径、分组、排序。
 * 运行：node --test tests/*.test.js
 *
 * 接口契约（v1.3.0 修复后）：
 *   sessionState(status, runningFallback)
 *   searchLocal({ sessions, workspaces, archivedIds, query, limit })（v1.3.1）
 *   relativeTimeText(at, now, t) / projectRows({ …, t }) / deriveTimeline(rows, t)
 *   TIMELINE_BUCKETS 的值是字典键（bucket.today 等）
 *   时间边界一律走本地日历口径（calendarDay），不做 ±86400000 的毫秒推算
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import {
  SESSION_STATE, TIMELINE_BUCKETS, sessionState, calendarDay, inTimeRange, timelineBucket,
  relativeTimeText, projectRows, deriveSkeleton, deriveTimeline, countByRange,
  countByWorkspace, resolveWorkspace, searchLocal, UNGROUPED_ID,
  mapSearchStreamItem, mapSearchStreamItems, searchStreamOutcome, consumeSearchStream,
} from '../lib/model.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

/** 2026-11-18 周三 12:00（本地时区）：所在日历周 = 11-16（周一）～ 11-22（周日）。 */
const NOW = new Date(2026, 10, 18, 12, 0, 0).getTime()
const HOUR = 3600000
const DAY = 86400000

/** 本地时间构造时间戳（月份 1 起，方便对照日历）。 */
function local(year, month, day, hour, minute) {
  return new Date(year, month - 1, day, hour === undefined ? 12 : hour, minute === undefined ? 0 : minute).getTime()
}

/**
 * 假字典：只登记 time.* / bucket.* 键，并记录被请求的键。
 * model 层不许自己写死中英文案，所以任何未登记的键都应当视为回归。
 */
const DICT = {
  'time.justNow': '刚刚',
  'time.minutes': '{n} 分钟',
  'time.hours': '{n} 小时',
  'time.days': '{n} 天',
  'time.months': '{n} 个月',
  'time.years': '{n} 年',
  'bucket.today': '今天',
  'bucket.yesterday': '昨天',
  'bucket.week': '本周',
  'bucket.month': '本月',
  'bucket.older': '更早',
}

/** 造一个会记录调用的假 t。 */
function makeT() {
  const keys = []
  function t(key) {
    keys.push(key)
    assert.notEqual(DICT[key], undefined, 'model 层请求了未登记的字典键：' + key)
    return DICT[key]
  }
  t.keys = keys
  return t
}

/** 造一条会话事实。 */
function s(id, updatedAt, extra) {
  const row = { id: id, title: '会话 ' + id, updatedAt: updatedAt, blank: false }
  if (extra) {
    for (const key of Object.keys(extra)) row[key] = extra[key]
  }
  return row
}

/** 造一个工作区事实。 */
function w(id, sessionIds) {
  return { id: id, title: '工作区 ' + id, path: '/tmp/' + id, sessionIds: sessionIds }
}

/** 跑一次 projectRows 的便捷入口（默认注入假 t）。 */
function project(overrides) {
  const input = {
    sessions: [], workspaces: [], statuses: {}, archivedIds: [],
    timeRange: 'all', now: NOW, t: makeT(),
  }
  for (const key of Object.keys(overrides)) input[key] = overrides[key]
  if (input.t === undefined) input.t = makeT()
  return projectRows(input)
}

// ---------------------------------------------------------------------------
// 状态判定（K1）
// ---------------------------------------------------------------------------

test('状态判定：待回答优先于进行中，空闲不画标记', function () {
  assert.equal(sessionState(undefined), SESSION_STATE.IDLE)
  assert.equal(sessionState({ running: false }), SESSION_STATE.IDLE)
  assert.equal(sessionState({ running: true }), SESSION_STATE.RUNNING)
  assert.equal(sessionState({ pendingKind: 'question' }), SESSION_STATE.PENDING)
  assert.equal(sessionState({ running: true, pendingKind: 'approval' }), SESSION_STATE.PENDING)
  // 白名单外的 kind 不算待回答
  assert.equal(sessionState({ pendingKind: 'unknown-kind' }), SESSION_STATE.IDLE)
  // 白名单三种都必须命中
  assert.equal(sessionState({ pendingKind: 'plan-review' }), SESSION_STATE.PENDING)
})

test('状态判定：不传第二参数时与旧行为完全一致', function () {
  // 旧调用点（只传 status）不能被新签名悄悄改变语义
  assert.equal(sessionState(undefined, undefined), SESSION_STATE.IDLE)
  assert.equal(sessionState(null, undefined), SESSION_STATE.IDLE)
  assert.equal(sessionState({}, undefined), SESSION_STATE.IDLE)
  assert.equal(sessionState({ running: undefined }, undefined), SESSION_STATE.IDLE)
})

test('状态判定：running 缺失时 runningFallback 兜底，显式 false 不兜底（K1）', function () {
  // status 缺失 + 兜底 → 进行中（状态表里没有 running 字段，用会话摘要兜底）
  assert.equal(sessionState(undefined, true), SESSION_STATE.RUNNING)
  assert.equal(sessionState(null, true), SESSION_STATE.RUNNING)
  // status 存在但 running 是 undefined → 兜底生效
  assert.equal(sessionState({}, true), SESSION_STATE.RUNNING)
  assert.equal(sessionState({ completionUnread: true }, true), SESSION_STATE.RUNNING)
  // running 明确为 false：兜底不再生效
  assert.equal(sessionState({ running: false }, true), SESSION_STATE.IDLE)
  // 待回答优先于兜底：即使在跑也必须显示待回答
  assert.equal(sessionState({ pendingKind: 'approval' }, true), SESSION_STATE.PENDING)
  // 白名单外的 kind 不拦兜底
  assert.equal(sessionState({ pendingKind: 'unknown-kind' }, true), SESSION_STATE.RUNNING)
})

// ---------------------------------------------------------------------------
// 相对时间文案（K2）
// ---------------------------------------------------------------------------

test('相对时间文案：各档位都走字典键，不写死中文（K2）', function () {
  const t = makeT()
  assert.equal(relativeTimeText(NOW - 30 * 1000, NOW, t), '刚刚')
  assert.equal(relativeTimeText(NOW - 5 * 60000, NOW, t), '5 分钟')
  assert.equal(relativeTimeText(NOW - 3 * HOUR, NOW, t), '3 小时')
  assert.equal(relativeTimeText(NOW - 2 * DAY, NOW, t), '2 天')
  assert.equal(relativeTimeText(NOW - 60 * DAY, NOW, t), '2 个月')
  assert.equal(relativeTimeText(NOW - 400 * DAY, NOW, t), '1 年')
  assert.deepEqual(t.keys, [
    'time.justNow', 'time.minutes', 'time.hours', 'time.days', 'time.months', 'time.years',
  ])
})

test('相对时间文案：分档边界（与 DSH 出厂口径一致）', function () {
  const t = makeT()
  const MIN = 60000
  assert.equal(relativeTimeText(NOW - MIN + 1, NOW, t), '刚刚')
  assert.equal(relativeTimeText(NOW - MIN, NOW, t), '1 分钟')
  assert.equal(relativeTimeText(NOW - HOUR + 1, NOW, t), '59 分钟')
  assert.equal(relativeTimeText(NOW - HOUR, NOW, t), '1 小时')
  assert.equal(relativeTimeText(NOW - DAY + 1, NOW, t), '23 小时')
  assert.equal(relativeTimeText(NOW - DAY, NOW, t), '1 天')
  assert.equal(relativeTimeText(NOW - 29 * DAY, NOW, t), '29 天')
  assert.equal(relativeTimeText(NOW - 30 * DAY, NOW, t), '1 个月')
  assert.equal(relativeTimeText(NOW - 364 * DAY, NOW, t), '12 个月')
  assert.equal(relativeTimeText(NOW - 365 * DAY, NOW, t), '1 年')
  // 未来时间（时钟漂移）夹到「刚刚」，不能出负数文案
  assert.equal(relativeTimeText(NOW + 5 * MIN, NOW, t), '刚刚')
})

test('相对时间文案：t 是必填参数，缺失必须报错而不是吐 undefined', function () {
  // 曾经 projectRows 不传 t，文案静默变 undefined；签名收紧后必须显式暴露调用错误
  assert.throws(function () { relativeTimeText(NOW, NOW) }, TypeError)
})

// ---------------------------------------------------------------------------
// 分段字典键（K5）与标题翻译（K4）
// ---------------------------------------------------------------------------

test('TIMELINE_BUCKETS 的值是字典键而不是文案（K5）', function () {
  assert.deepEqual(TIMELINE_BUCKETS, {
    today: 'bucket.today',
    yesterday: 'bucket.yesterday',
    week: 'bucket.week',
    month: 'bucket.month',
    older: 'bucket.older',
  })
})

test('deriveTimeline：分段标题经 t 翻译，键来自 TIMELINE_BUCKETS（K4）', function () {
  const sessions = [s('a', NOW), s('b', NOW - 3 * DAY)]
  const { rows } = project({ sessions: sessions })
  const t = makeT()
  const segments = deriveTimeline(rows, t)
  assert.deepEqual(segments.map(function (seg) { return seg.bucket }), ['today', 'month'])
  assert.deepEqual(segments.map(function (seg) { return seg.title }), ['今天', '本月'])
  assert.deepEqual(t.keys, ['bucket.today', 'bucket.month'])
})

// ---------------------------------------------------------------------------
// 日历口径（K7）
// ---------------------------------------------------------------------------

test('calendarDay：本地 y/m/d 的日历日序号，同日恒等、相邻天差 1', function () {
  const early = local(2026, 11, 18, 0, 0)
  const late = local(2026, 11, 18, 23, 59)
  assert.equal(calendarDay(early), calendarDay(late))
  assert.equal(calendarDay(local(2026, 11, 19, 0, 0)) - calendarDay(early), 1)
  assert.equal(calendarDay(local(2026, 11, 17, 23, 59)) - calendarDay(early), -1)
  assert.equal(Number.isInteger(calendarDay(early)), true)
})

test('时间范围：week 是同一日历周（周一首日），不是「减 7 天」', function () {
  const at = local(2026, 11, 18)
  // 本周：11-16（周一）～ 11-22（周日）
  assert.equal(inTimeRange(local(2026, 11, 16, 0, 0), 'week', at), true)
  assert.equal(inTimeRange(local(2026, 11, 22, 23, 59), 'week', at), true)
  // 跨周边界：11-15 是上周日，11-23 是下周一
  assert.equal(inTimeRange(local(2026, 11, 15, 23, 59), 'week', at), false)
  assert.equal(inTimeRange(local(2026, 11, 23, 0, 0), 'week', at), false)
  // 旧的「减 3 天算本周」在这里会误判：11-15 已是上一日历周
  assert.equal(inTimeRange(local(2026, 11, 15, 12, 0), 'today', at), false)
})

test('时间范围：跨年周也按日历周算（2026-12-31 与 2027-01-01 同周）', function () {
  const now = local(2027, 1, 1)
  // 2026-12-28（周一）～ 2027-01-03（周日）跨年同一周
  assert.equal(inTimeRange(local(2026, 12, 31), 'week', now), true)
  assert.equal(inTimeRange(local(2026, 12, 28, 0, 0), 'week', now), true)
  // 上一周（12-27 周日）与下一周（1-4 周一）不算
  assert.equal(inTimeRange(local(2026, 12, 27, 23, 59), 'week', now), false)
  assert.equal(inTimeRange(local(2027, 1, 4, 0, 0), 'week', now), false)
  // 分段：12-31 是昨天；12-29 同一周但不是昨天 → week
  assert.equal(timelineBucket(local(2026, 12, 31), now), 'yesterday')
  assert.equal(timelineBucket(local(2026, 12, 29), now), 'week')
})

test('时间范围：month 是同一日历月，older 是早于本月 1 日', function () {
  const at = local(2026, 11, 18)
  assert.equal(inTimeRange(local(2026, 11, 1, 0, 0), 'month', at), true)
  assert.equal(inTimeRange(local(2026, 11, 30, 23, 59), 'month', at), true)
  assert.equal(inTimeRange(local(2026, 12, 1, 0, 0), 'month', at), false)
  assert.equal(inTimeRange(local(2026, 10, 31, 23, 59), 'month', at), false)
  assert.equal(inTimeRange(local(2026, 10, 31, 23, 59), 'older', at), true)
  assert.equal(inTimeRange(local(2026, 11, 1, 0, 0), 'older', at), false)
  // all 恒 true（含未来时间）
  assert.equal(inTimeRange(local(2027, 6, 1), 'all', at), true)
})

test('时间线分段：按日历日/周/月归段，替换旧的毫秒式断言', function () {
  // 11-18 周三：11-15 是上周日 → 不是本周，只是本月（旧断言按毫秒差会判成本周）
  assert.equal(timelineBucket(local(2026, 11, 15), NOW), 'month')
  assert.equal(timelineBucket(NOW - 3 * DAY, NOW), 'month')
  assert.equal(timelineBucket(local(2026, 11, 16, 0, 0), NOW), 'week')
  assert.equal(timelineBucket(local(2026, 11, 18, 0, 0), NOW), 'today')
  assert.equal(timelineBucket(local(2026, 11, 17, 23, 59), NOW), 'yesterday')
  assert.equal(timelineBucket(local(2026, 11, 1, 0, 0), NOW), 'month')
  assert.equal(timelineBucket(local(2026, 10, 31, 23, 59), NOW), 'older')
})

test('日历口径不受夏令时影响（TZ=America/New_York 2026-11-01 回拨日）', function () {
  // 2026-11-01 是回拨日：01:00 之后时钟回退到 00:00，真实经过 25 小时。
  // 毫秒式「减 1 天」的旧逻辑会把 11-01 00:30 误判成更早或塞进本周；
  // 日历口径必须让它稳稳落在「昨天」段。
  const modelUrl = pathToFileURL(join(root, 'lib/model.js')).href
  const script = [
    "import assert from 'node:assert/strict'",
    'import { calendarDay, inTimeRange, timelineBucket } from ' + JSON.stringify(modelUrl),
    'const at = new Date(2026, 10, 1, 0, 30).getTime()',
    'const now = new Date(2026, 10, 2, 10, 0).getTime()',
    "assert.equal(process.env.TZ, 'America/New_York', '子进程时区必须是 America/New_York')",
    "assert.equal(new Date(at).getTimezoneOffset(), 240, '11-01 00:30 应仍处于夏令时（UTC-4）')",
    "assert.equal(calendarDay(now) - calendarDay(at), 1, '日历日差必须恰好 1')",
    "assert.equal(timelineBucket(at, now), 'yesterday', '回拨日的昨天 00:30 必须落昨天段')",
    "assert.equal(inTimeRange(at, 'today', now), false)",
    // 11-01 是周日、11-02 是周一：跨周后不算本周
    "assert.equal(inTimeRange(at, 'week', now), false, '上周日不能被算进本周')",
    "console.log('DST-OK')",
  ].join('\n')
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    env: Object.assign({}, process.env, { TZ: 'America/New_York' }),
    encoding: 'utf8',
  })
  assert.equal(result.status, 0, 'DST 子进程失败：' + (result.stderr || '') + (result.stdout || ''))
  assert.match(result.stdout, /DST-OK/)
})

// ---------------------------------------------------------------------------
// 投影
// ---------------------------------------------------------------------------

test('投影：行内相对时间文案走 t（K3）', function () {
  const t = makeT()
  const sessions = [s('a', NOW - 5 * 60000), s('b', NOW - 2 * DAY)]
  const { rows } = projectRows({
    sessions: sessions, workspaces: [], statuses: {}, archivedIds: [],
    timeRange: 'all', now: NOW, t: t,
  })
  const byId = {}
  for (const row of rows) byId[row.id] = row
  assert.equal(byId.a.time, '5 分钟')
  assert.equal(byId.b.time, '2 天')
  assert.deepEqual(t.keys, ['time.minutes', 'time.days'])
})

test('投影：t 是必填参数，缺失必须报错（K3）', function () {
  assert.throws(function () {
    projectRows({ sessions: [s('a', NOW)], workspaces: [], now: NOW })
  }, TypeError)
})

test('投影：会话按工作区归属，跨工作区的时间线按时间倒序', function () {
  const sessions = [s('a', NOW - HOUR), s('b', NOW - 3 * HOUR), s('c', NOW - 5 * HOUR)]
  const workspaces = [w('w1', ['a', 'c']), w('w2', ['b'])]
  const { rows, byWorkspace, ungrouped } = project({
    sessions: sessions, workspaces: workspaces,
  })
  assert.equal(rows.length, 3)
  assert.deepEqual(rows.map(function (r) { return r.id }), ['a', 'b', 'c'])
  assert.equal(byWorkspace.get('w1').length, 2)
  assert.equal(byWorkspace.get('w2').length, 1)
  assert.equal(ungrouped.length, 0)
})

test('投影：未归属任何工作区的会话进入 ungrouped，subagent 被排除', function () {
  const sessions = [s('a', NOW), s('sub', NOW, { origin: 'subagent' }), s('free', NOW - HOUR)]
  const { rows, ungrouped } = project({ sessions: sessions, workspaces: [] })
  assert.deepEqual(rows.map(function (r) { return r.id }), ['a', 'free'])
  assert.deepEqual(ungrouped.map(function (r) { return r.id }), ['a', 'free'])
})

test('投影：已归档会话不进入列表', function () {
  const sessions = [s('a', NOW), s('b', NOW - HOUR)]
  const { rows } = project({ sessions: sessions, workspaces: [w('w1', ['a', 'b'])], archivedIds: ['b'] })
  assert.deepEqual(rows.map(function (r) { return r.id }), ['a'])
})

test('投影：时间范围按日历口径裁剪（上周日不能被 week 收进来）', function () {
  const sessions = [
    s('today', local(2026, 11, 18, 9, 0)),
    s('thisWeek', local(2026, 11, 16, 0, 0)),
    s('lastWeek', local(2026, 11, 15, 23, 59)),
    s('thisMonth', local(2026, 11, 1, 0, 0)),
    s('older', local(2026, 10, 31, 23, 59)),
  ]
  const ids = function (timeRange) {
    return project({ sessions: sessions, timeRange: timeRange }).rows.map(function (r) { return r.id })
  }
  assert.deepEqual(ids('today'), ['today'])
  assert.deepEqual(ids('week'), ['today', 'thisWeek'])
  assert.deepEqual(ids('month'), ['today', 'thisWeek', 'lastWeek', 'thisMonth'])
  assert.deepEqual(ids('older'), ['older'])
  assert.equal(ids('all').length, 5)
})

test('排序比较器：同一行自比较必须返回 0（K8：Array.sort 契约）', function () {
  const sessions = [s('a', NOW), s('b', NOW), s('c', NOW - HOUR)]
  const captured = []
  const originalSort = Array.prototype.sort
  // projectRows 内部用 rows.sort(compareRows)；这里截获比较器本身做直测。
  Array.prototype.sort = function (compare) {
    if (typeof compare === 'function') captured.push(compare)
    return originalSort.call(this, compare)
  }
  let rows
  try {
    rows = project({ sessions: sessions }).rows
  } finally {
    Array.prototype.sort = originalSort
  }
  assert.ok(captured.length >= 1, 'projectRows 应通过 Array.sort 做倒序')
  const compare = captured[0]
  const a = rows.filter(function (r) { return r.id === 'a' })[0]
  const b = rows.filter(function (r) { return r.id === 'b' })[0]
  // 修复前这里返回 1：同一行自比较非 0，V8 的 TimSort 行为不可预期
  assert.equal(compare(a, a), 0, 'a.updatedAt === a.updatedAt 且 id 相同必须返回 0')
  // 不同 id、同一时刻：保持 id 升序兜底，且必须反对称
  assert.ok(compare(a, b) < 0)
  assert.ok(compare(b, a) > 0)
  // 时间不同：严格倒序
  const c = rows.filter(function (r) { return r.id === 'c' })[0]
  assert.ok(compare(a, c) < 0)
  assert.ok(compare(c, a) > 0)
})

// ---------------------------------------------------------------------------
// 骨架 / 时间线 / 计数
// ---------------------------------------------------------------------------

test('骨架：进行中与待回答全部保留，空闲只留最近 1 条', function () {
  const sessions = [
    s('r1', NOW - 5 * HOUR), s('r2', NOW - 6 * HOUR), s('p1', NOW - 7 * HOUR),
    s('i1', NOW - HOUR), s('i2', NOW - 2 * HOUR),
  ]
  const workspaces = [w('w1', sessions.map(function (x) { return x.id }))]
  const statuses = { r1: { running: true }, r2: { running: true }, p1: { pendingKind: 'question' } }
  const byWorkspace = project({ sessions: sessions, workspaces: workspaces, statuses: statuses }).byWorkspace
  const groups = deriveSkeleton(workspaces, byWorkspace)
  assert.equal(groups.length, 1)
  const group = groups[0]
  assert.equal(group.count, 5)
  assert.equal(group.activeCount, 3)
  assert.equal(group.rows.length, 4, '3 个活跃 + 1 个空闲')
  assert.deepEqual(group.rows.map(function (r) { return r.id }), ['p1', 'r1', 'r2', 'i1'])
})

test('骨架：有进行中的组排前面，其余按组内最新活跃倒序', function () {
  const sessions = [s('a', NOW - 10 * HOUR), s('b', NOW - 2 * HOUR), s('c', NOW - 1 * HOUR)]
  const workspaces = [w('w1', ['a']), w('w2', ['b']), w('w3', ['c'])]
  const statuses = { b: { running: true } }
  const byWorkspace = project({ sessions: sessions, workspaces: workspaces, statuses: statuses }).byWorkspace
  const groups = deriveSkeleton(workspaces, byWorkspace)
  assert.deepEqual(groups.map(function (g) { return g.id }), ['w2', 'w3', 'w1'])
})

test('时间线：按分段标题切段，段内保持时间倒序', function () {
  const sessions = [s('a', NOW), s('b', NOW - HOUR), s('c', NOW - 3 * DAY)]
  const { rows } = project({ sessions: sessions })
  const segments = deriveTimeline(rows, makeT())
  assert.equal(segments.length, 2)
  assert.equal(segments[0].bucket, 'today')
  assert.equal(segments[0].title, '今天')
  assert.deepEqual(segments[0].rows.map(function (r) { return r.id }), ['a', 'b'])
  assert.equal(segments[1].bucket, 'month')
  assert.equal(segments[1].title, '本月')
  assert.deepEqual(segments[1].rows.map(function (r) { return r.id }), ['c'])
})

test('范围计数：各档互斥，全量为所有非归档非子代理会话', function () {
  const sessions = [
    s('today', local(2026, 11, 18, 9, 0)),
    s('thisWeek', local(2026, 11, 16, 0, 0)),
    s('thisMonth', local(2026, 11, 1, 0, 0)),
    s('older', local(2026, 10, 31, 23, 59)),
    s('sub', NOW, { origin: 'subagent' }),
    s('archived', NOW, {}),
  ]
  const counts = countByRange(sessions, ['archived'], NOW)
  assert.equal(counts.all, 4)
  assert.equal(counts.today, 1)
  assert.equal(counts.week, 2, '本周 = 今天 + 本周一那条')
  assert.equal(counts.month, 3)
  assert.equal(counts.older, 1)
})

test('工作区计数：随时间范围变化', function () {
  const sessions = [s('a', NOW), s('b', NOW - 2 * DAY), s('c', NOW - 40 * DAY)]
  const workspaces = [w('w1', ['a', 'c']), w('w2', ['b'])]
  const all = countByWorkspace(sessions, workspaces, [], 'all', NOW)
  assert.equal(all.get('w1'), 2)
  assert.equal(all.get('w2'), 1)
  const week = countByWorkspace(sessions, workspaces, [], 'week', NOW)
  assert.equal(week.get('w1'), 1)
  assert.equal(week.get('w2'), 1)
})

test('骨架视图：当前打开的会话必显（即使它不是组内最近）', function () {
  const sessions = [
    s('cur', NOW - 13 * DAY),          // 当前打开的会话，13 天前
    s('recent', NOW - 1 * 60 * 1000),  // 组内最近
  ]
  const workspaces = [w('w1', ['cur', 'recent'])]
  const byWorkspace = project({ sessions: sessions, workspaces: workspaces }).byWorkspace

  const plain = deriveSkeleton(workspaces, byWorkspace)
  assert.equal(plain[0].rows.length, 1)
  assert.equal(plain[0].rows[0].id, 'recent')

  const withCurrent = deriveSkeleton(workspaces, byWorkspace, 'cur')
  assert.equal(withCurrent[0].rows.length, 2)
  assert.ok(withCurrent[0].rows.some(function (r) { return r.id === 'cur' }))
  assert.equal(withCurrent[0].count, 2)
  assert.equal(withCurrent[0].activeCount, 0)
})

test('骨架视图：当前会话已在组内时不重复插入', function () {
  const sessions = [s('cur', NOW), s('other', NOW - 2 * 60 * 1000)]
  const workspaces = [w('w1', ['cur', 'other'])]
  const byWorkspace = project({ sessions: sessions, workspaces: workspaces }).byWorkspace
  const groups = deriveSkeleton(workspaces, byWorkspace, 'cur')
  assert.equal(groups[0].rows.length, 1)
  assert.equal(groups[0].rows.filter(function (r) { return r.id === 'cur' }).length, 1)
})

test('骨架视图：当前会话是活跃态时必显且排在组首', function () {
  const sessions = [s('cur', NOW - 13 * DAY), s('idle', NOW - 1 * 60 * 1000)]
  const workspaces = [w('w1', ['cur', 'idle'])]
  const statuses = { cur: { running: true } }
  const byWorkspace = project({ sessions: sessions, workspaces: workspaces, statuses: statuses }).byWorkspace
  const groups = deriveSkeleton(workspaces, byWorkspace, 'cur')
  assert.equal(groups[0].rows.length, 2)
  assert.equal(groups[0].rows[0].id, 'cur')
  assert.equal(groups[0].rows[0].state, SESSION_STATE.RUNNING)
  assert.equal(groups[0].activeCount, 1)
})

test('骨架视图：无归属工作区的会话进「未分组」组，不丢失', function () {
  const sessions = [s('in-ws', NOW), s('loose', NOW - 60 * 1000)]
  const workspaces = [w('w1', ['in-ws'])]
  const projected = project({ sessions: sessions, workspaces: workspaces })
  assert.equal(projected.ungrouped.length, 1)
  assert.equal(projected.ungrouped[0].id, 'loose')

  const groups = deriveSkeleton(workspaces, projected.byWorkspace, undefined, projected.ungrouped)
  assert.equal(groups.length, 2)
  const ug = groups.filter(function (g) { return g.ungrouped === true })[0]
  assert.ok(ug, '应有未分组组')
  assert.equal(ug.rows.length, 1)
  assert.equal(ug.rows[0].id, 'loose')
  assert.equal(ug.count, 1)
  assert.equal(groups.filter(function (g) { return g.id === 'w1' })[0].rows.length, 1)
})

test('骨架视图：未分组组同样遵守「活跃优先 + 当前会话必显」', function () {
  const sessions = [s('loose-cur', NOW - 13 * DAY), s('loose-recent', NOW - 1000)]
  const projected = project({ sessions: sessions, workspaces: [] })
  const groups = deriveSkeleton([], projected.byWorkspace, 'loose-cur', projected.ungrouped)
  const ug = groups.filter(function (g) { return g.ungrouped === true })[0]
  assert.equal(ug.rows.length, 2)
  assert.ok(ug.rows.some(function (r) { return r.id === 'loose-cur' }))
})

test('resolveWorkspace 按 sessionIds 找到归属工作区', function () {
  const workspaces = [w('ws1', ['s1', 's2']), w('ws2', ['s3'])]
  assert.deepEqual(resolveWorkspace(workspaces, 's2'), { id: 'ws1', title: '工作区 ws1' })
  assert.deepEqual(resolveWorkspace(workspaces, 's3'), { id: 'ws2', title: '工作区 ws2' })
})

test('resolveWorkspace 找不到归属时返回未分组标识', function () {
  const workspaces = [w('ws1', ['s1'])]
  assert.deepEqual(resolveWorkspace(workspaces, 'nope'), { id: UNGROUPED_ID, title: '' })
  assert.deepEqual(resolveWorkspace([], 's1'), { id: UNGROUPED_ID, title: '' })
})

test('投影：状态表未 baseline 时列表行用会话摘要的 running 兜底（K1）', function () {
  // statuses 为空 = 状态表还没 baseline；会话摘要说 running:true 就必须显示进行中，
  // 与搜索结果行的 sessionState(statusFacts[id], meta.running) 口径一致。
  const sessions = [s('r1', NOW - 5 * 60000, { running: true }), s('i1', NOW - 10 * 60000, { running: false })]
  const { rows } = project({ sessions: sessions, statuses: {} })
  const byId = {}
  for (const row of rows) byId[row.id] = row
  assert.equal(byId.r1.state, SESSION_STATE.RUNNING)
  assert.equal(byId.i1.state, SESSION_STATE.IDLE)
  // 状态表 baseline 后以状态表为准：显式 false 覆盖摘要的 true
  const based = project({ sessions: sessions, statuses: { r1: { running: false } } }).rows
  const basedById = {}
  for (const row of based) basedById[row.id] = row
  assert.equal(basedById.r1.state, SESSION_STATE.IDLE)
})

// ---------------------------------------------------------------------------
// 本地搜索（M-S1，v1.3.1：服务端内容搜索被禁用时的唯一一路结果）
// ---------------------------------------------------------------------------

/** 造一条带指定标题的会话事实。 */
function titled(id, title, updatedAt, extra) {
  return s(id, updatedAt, Object.assign({ title: title }, extra))
}

/** 跑一次 searchLocal 的便捷入口（默认无归档、limit 50）。 */
function search(overrides) {
  const input = { sessions: [], workspaces: [], archivedIds: [], query: '', limit: 50 }
  for (const key of Object.keys(overrides)) input[key] = overrides[key]
  return searchLocal(input)
}

test('searchLocal：标题命中，返回 sessionId 与 matchedBy=title', function () {
  const sessions = [titled('a', 'Development log', NOW - 1000), titled('b', '无关会话', NOW - 2000)]
  assert.deepEqual(
    search({ sessions: sessions, workspaces: [w('ws1', ['a', 'b'])], query: 'Development' }),
    [{ sessionId: 'a', matchedBy: 'title' }],
  )
})

test('searchLocal：大小写不敏感；中文查询不受影响', function () {
  const sessions = [titled('a', 'Development Log', NOW - 1000), titled('c', '开发笔记', NOW - 2000)]
  // 小写查询命中大写标题
  assert.deepEqual(search({ sessions: sessions, query: 'development' }), [{ sessionId: 'a', matchedBy: 'title' }])
  // 大写查询命中大写标题
  assert.deepEqual(search({ sessions: sessions, query: 'DEVELOPMENT' }), [{ sessionId: 'a', matchedBy: 'title' }])
  // toLowerCase 对中文无副作用
  assert.deepEqual(search({ sessions: sessions, query: '开发' }), [{ sessionId: 'c', matchedBy: 'title' }])
})

test('searchLocal：按所属工作区名命中，matchedBy=workspace 且不越界', function () {
  const sessions = [
    titled('x', '无关标题', NOW - 1000),
    titled('y', '也不相关', NOW - 2000),
  ]
  const workspaces = [{ id: 'ws1', title: 'Development', path: '/tmp/ws1', sessionIds: ['x'] }]
  // y 不属于任何工作区，不能被工作区名带出来
  assert.deepEqual(
    search({ sessions: sessions, workspaces: workspaces, query: 'development' }),
    [{ sessionId: 'x', matchedBy: 'workspace' }],
  )
  // 标题与工作区名同时命中时记为 title（标题优先）
  const both = [titled('z', 'Development 标题', NOW - 1000)]
  assert.deepEqual(
    search({ sessions: both, workspaces: [{ id: 'ws1', title: 'Development', path: '/tmp/ws1', sessionIds: ['z'] }], query: 'Development' }),
    [{ sessionId: 'z', matchedBy: 'title' }],
  )
})

test('searchLocal：已归档会话被排除', function () {
  const sessions = [titled('a', 'Development 一', NOW - 1000), titled('b', 'Development 二', NOW - 2000)]
  assert.deepEqual(
    search({ sessions: sessions, archivedIds: ['a'], query: 'Development' }),
    [{ sessionId: 'b', matchedBy: 'title' }],
  )
  // 全部归档时返回空，不抛错
  assert.deepEqual(search({ sessions: sessions, archivedIds: ['a', 'b'], query: 'Development' }), [])
})

test('searchLocal：subagent 会话被排除', function () {
  const sessions = [
    titled('a', 'Development 子代理', NOW - 1000, { origin: 'subagent' }),
    titled('b', 'Development 用户', NOW - 2000, { origin: 'user' }),
  ]
  assert.deepEqual(
    search({ sessions: sessions, query: 'Development' }),
    [{ sessionId: 'b', matchedBy: 'title' }],
  )
})

test('searchLocal：按 updatedAt 倒序，同刻按 sessionId 升序', function () {
  const sessions = [
    titled('old', 'Development old', NOW - 3 * DAY),
    titled('new', 'Development new', NOW - 1000),
    titled('mid-b', 'Development mid b', NOW - HOUR),
    titled('mid-a', 'Development mid a', NOW - HOUR),
  ]
  assert.deepEqual(
    search({ sessions: sessions, query: 'Development' }).map(function (hit) { return hit.sessionId }),
    ['new', 'mid-a', 'mid-b', 'old'],
  )
})

test('searchLocal：limit 截断（取最近的 N 条），缺省 50', function () {
  const sessions = []
  for (let i = 0; i < 60; i += 1) sessions.push(titled('s' + i, 'Development ' + i, NOW - i * 1000))
  const two = search({ sessions: sessions, query: 'Development', limit: 2 })
  assert.equal(two.length, 2)
  assert.deepEqual(two.map(function (hit) { return hit.sessionId }), ['s0', 's1'])
  // 不传 limit → 缺省 50
  assert.equal(search({ sessions: sessions, query: 'Development', limit: undefined }).length, 50)
})

test('searchLocal：空 query / 纯空白返回空数组，且查询串先 trim', function () {
  const sessions = [titled('a', 'Development', NOW - 1000)]
  assert.deepEqual(search({ sessions: sessions, query: '' }), [])
  assert.deepEqual(search({ sessions: sessions, query: '   ' }), [])
  assert.deepEqual(search({ sessions: sessions, query: ' \t\n ' }), [])
  assert.deepEqual(search({ sessions: sessions, query: '  Development  ' }), [{ sessionId: 'a', matchedBy: 'title' }])
})

test('searchLocal：没有命中时返回空数组', function () {
  const sessions = [titled('a', 'Development', NOW - 1000)]
  assert.deepEqual(search({ sessions: sessions, workspaces: [w('ws1', ['a'])], query: 'nonexistent' }), [])
})

// ---------------------------------------------------------------------------
// 流式搜索（DSH 0.4.0-rc.1：sessions.searchStream 替代 search）
// ---------------------------------------------------------------------------

test('mapSearchStreamItems：0.4.0 SessionSearchItem 显式映射为 sessionId，丢弃其它字段', function () {
  // 上游字段：{ sessionId, title?, field, snippet, highlights }（扁平，无嵌套 session）
  const upstream = [
    { sessionId: 'a', title: '标题 A', field: 'content', snippet: '片段', highlights: [{ start: 0, end: 1 }] },
    { sessionId: 'b' },
  ]
  assert.deepEqual(mapSearchStreamItems(upstream), [{ sessionId: 'a' }, { sessionId: 'b' }])
  // 非法项直接跳过，不能带进状态机
  assert.deepEqual(
    mapSearchStreamItems([null, {}, { sessionId: '' }, { sessionId: 7 }, { sessionId: 'c' }]),
    [{ sessionId: 'c' }],
  )
  assert.deepEqual(mapSearchStreamItems(undefined), [])
  assert.deepEqual(mapSearchStreamItems(null), [])
  assert.deepEqual(mapSearchStreamItem({ sessionId: 'a', snippet: 'x' }), { sessionId: 'a' })
  assert.equal(mapSearchStreamItem(null), null)
})

test('searchStreamOutcome：done.available=false 是「索引未启用」而非失败，清空并置 disabled', function () {
  assert.deepEqual(
    searchStreamOutcome([{ sessionId: 'a' }], { type: 'done', hasMore: false, available: false, complete: false }),
    { status: 'disabled', items: [], hasMore: false },
  )
})

test('searchStreamOutcome：正常 done 透传 hasMore，缺失 done 时 hasMore=false', function () {
  assert.deepEqual(
    searchStreamOutcome([{ sessionId: 'a' }], { type: 'done', hasMore: true, available: true, complete: true }),
    { status: 'ready', items: [{ sessionId: 'a' }], hasMore: true },
  )
  assert.deepEqual(searchStreamOutcome([], null), { status: 'ready', items: [], hasMore: false })
})

test('consumeSearchStream：聚合多个 matches 批次，done 后返回 ready', async function () {
  const stream = (async function* () {
    yield { type: 'matches', items: [{ sessionId: 'a', title: 'A', field: 'title', snippet: 'a', highlights: [] }] }
    yield { type: 'matches', items: [{ sessionId: 'b' }] }
    yield { type: 'done', hasMore: true, available: true, complete: false }
  })()
  assert.deepEqual(await consumeSearchStream(stream), {
    status: 'ready',
    items: [{ sessionId: 'a' }, { sessionId: 'b' }],
    hasMore: true,
  })
})

test('consumeSearchStream：done.available=false 时没有 matches 且置 disabled，不报失败', async function () {
  const stream = (async function* () {
    yield { type: 'done', hasMore: false, available: false, complete: false }
  })()
  assert.deepEqual(await consumeSearchStream(stream), { status: 'disabled', items: [], hasMore: false })
})

test('consumeSearchStream：流提前结束（无 done）仍按 ready 处理，空流亦然', async function () {
  const partial = (async function* () {
    yield { type: 'matches', items: [{ sessionId: 'a' }] }
  })()
  assert.deepEqual(await consumeSearchStream(partial), { status: 'ready', items: [{ sessionId: 'a' }], hasMore: false })
  assert.deepEqual(await consumeSearchStream(null), { status: 'ready', items: [], hasMore: false })
})

