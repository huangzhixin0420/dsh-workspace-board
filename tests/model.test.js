/**
 * 纯逻辑层的单元测试：分组、排序、状态判定、时间范围。
 * 运行：node --test tests/*.test.js
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  SESSION_STATE, sessionState, inTimeRange, timelineBucket, relativeTimeText,
  projectRows, deriveSkeleton, deriveTimeline, countByRange, countByWorkspace,
  resolveWorkspace, UNGROUPED_ID,
} from '../lib/model.js'

const NOW = new Date(2026, 10, 18, 12, 0, 0).getTime()
const HOUR = 3600000
const DAY = 86400000

/** 造一条会话事实。 */
function s(id, updatedAt, extra = {}) {
  return { id, title: `会话 ${id}`, updatedAt, blank: false, ...extra }
}

/** 造一个工作区事实。 */
function w(id, sessionIds, extra = {}) {
  return { id, title: `工作区 ${id}`, path: `/tmp/${id}`, sessionIds, ...extra }
}

test('状态判定：待回答优先于进行中，空闲不画标记', () => {
  assert.equal(sessionState(undefined), SESSION_STATE.IDLE)
  assert.equal(sessionState({ running: false }), SESSION_STATE.IDLE)
  assert.equal(sessionState({ running: true }), SESSION_STATE.RUNNING)
  assert.equal(sessionState({ pendingKind: 'question' }), SESSION_STATE.PENDING)
  assert.equal(sessionState({ running: true, pendingKind: 'approval' }), SESSION_STATE.PENDING)
  // 白名单外的 kind 不算待回答
  assert.equal(sessionState({ pendingKind: 'unknown-kind' }), SESSION_STATE.IDLE)
})

test('时间范围：今天/7天/30天/更早互斥且覆盖全部', () => {
  const at = NOW
  assert.equal(inTimeRange(at, 'all', NOW), true)
  assert.equal(inTimeRange(at, 'today', NOW), true)
  assert.equal(inTimeRange(at - 3 * DAY, 'today', NOW), false)
  assert.equal(inTimeRange(at - 3 * DAY, 'week', NOW), true)
  assert.equal(inTimeRange(at - 10 * DAY, 'week', NOW), false)
  assert.equal(inTimeRange(at - 10 * DAY, 'month', NOW), true)
  assert.equal(inTimeRange(at - 40 * DAY, 'month', NOW), false)
  assert.equal(inTimeRange(at - 40 * DAY, 'older', NOW), true)
  assert.equal(inTimeRange(at, 'older', NOW), false)
})

test('时间线分段：今天/昨天/本周/本月/更早', () => {
  assert.equal(timelineBucket(NOW, NOW), 'today')
  assert.equal(timelineBucket(NOW - DAY + 1000, NOW), 'yesterday')
  assert.equal(timelineBucket(NOW - 3 * DAY, NOW), 'week')
  assert.equal(timelineBucket(NOW - 10 * DAY, NOW), 'month')
  assert.equal(timelineBucket(NOW - 60 * DAY, NOW), 'older')
})

test('相对时间文案分档与 DSH 出厂一致', () => {
  assert.equal(relativeTimeText(NOW - 30 * 1000, NOW), '刚刚')
  assert.equal(relativeTimeText(NOW - 5 * 60000, NOW), '5 分钟')
  assert.equal(relativeTimeText(NOW - 3 * HOUR, NOW), '3 小时')
  assert.equal(relativeTimeText(NOW - 2 * DAY, NOW), '2 天')
  assert.equal(relativeTimeText(NOW - 60 * DAY, NOW), '2 个月')
  assert.equal(relativeTimeText(NOW - 400 * DAY, NOW), '1 年')
})

test('投影：会话按工作区归属，跨工作区的时间线按时间倒序', () => {
  const sessions = [s('a', NOW - HOUR), s('b', NOW - 3 * HOUR), s('c', NOW - 5 * HOUR)]
  const workspaces = [w('w1', ['a', 'c']), w('w2', ['b'])]
  const { rows, byWorkspace, ungrouped } = projectRows({
    sessions, workspaces, statuses: {}, archivedIds: [], timeRange: 'all', now: NOW,
  })
  assert.equal(rows.length, 3)
  assert.deepEqual(rows.map(r => r.id), ['a', 'b', 'c'])
  assert.equal(byWorkspace.get('w1').length, 2)
  assert.equal(byWorkspace.get('w2').length, 1)
  assert.equal(ungrouped.length, 0)
})

test('投影：未归属任何工作区的会话进入 ungrouped，subagent 被排除', () => {
  const sessions = [s('a', NOW), s('sub', NOW, { origin: 'subagent' }), s('free', NOW - HOUR)]
  const { rows, ungrouped } = projectRows({
    sessions, workspaces: [], statuses: {}, archivedIds: [], timeRange: 'all', now: NOW,
  })
  assert.deepEqual(rows.map(r => r.id), ['a', 'free'])
  // workspaces 为空：两条都不属于任何工作区，都进 ungrouped
  assert.deepEqual(ungrouped.map(r => r.id), ['a', 'free'])
})

test('投影：已归档会话不进入列表', () => {
  const sessions = [s('a', NOW), s('b', NOW - HOUR)]
  const { rows } = projectRows({
    sessions, workspaces: [w('w1', ['a', 'b'])], statuses: {}, archivedIds: ['b'], timeRange: 'all', now: NOW,
  })
  assert.deepEqual(rows.map(r => r.id), ['a'])
})

test('骨架：进行中与待回答全部保留，空闲只留最近 1 条', () => {
  const sessions = [
    s('r1', NOW - 5 * HOUR), s('r2', NOW - 6 * HOUR), s('p1', NOW - 7 * HOUR),
    s('i1', NOW - HOUR), s('i2', NOW - 2 * HOUR),
  ]
  const workspaces = [w('w1', sessions.map(x => x.id))]
  const statuses = { r1: { running: true }, r2: { running: true }, p1: { pendingKind: 'question' } }
  const { byWorkspace } = projectRows({ sessions, workspaces, statuses, archivedIds: [], timeRange: 'all', now: NOW })
  const groups = deriveSkeleton(workspaces, byWorkspace)
  assert.equal(groups.length, 1)
  const group = groups[0]
  assert.equal(group.count, 5)
  assert.equal(group.activeCount, 3)
  assert.equal(group.rows.length, 4, '3 个活跃 + 1 个空闲')
  assert.deepEqual(group.rows.map(r => r.id), ['p1', 'r1', 'r2', 'i1'])
})

test('骨架：有进行中的组排前面，其余按组内最新活跃倒序', () => {
  const sessions = [s('a', NOW - 10 * HOUR), s('b', NOW - 2 * HOUR), s('c', NOW - 1 * HOUR)]
  const workspaces = [w('w1', ['a']), w('w2', ['b']), w('w3', ['c'])]
  const statuses = { b: { running: true } }
  const { byWorkspace } = projectRows({ sessions, workspaces, statuses, archivedIds: [], timeRange: 'all', now: NOW })
  const groups = deriveSkeleton(workspaces, byWorkspace)
  assert.deepEqual(groups.map(g => g.id), ['w2', 'w3', 'w1'])
})

test('时间线：按分段标题切段，段内保持时间倒序', () => {
  const sessions = [s('a', NOW), s('b', NOW - HOUR), s('c', NOW - 3 * DAY)]
  const { rows } = projectRows({ sessions, workspaces: [], statuses: {}, archivedIds: [], timeRange: 'all', now: NOW })
  const segments = deriveTimeline(rows)
  assert.equal(segments.length, 2)
  assert.equal(segments[0].bucket, 'today')
  assert.deepEqual(segments[0].rows.map(r => r.id), ['a', 'b'])
  assert.equal(segments[1].bucket, 'week')
  assert.deepEqual(segments[1].rows.map(r => r.id), ['c'])
})

test('范围计数：各档互斥，全量为所有非归档非子代理会话', () => {
  const sessions = [
    s('a', NOW), s('b', NOW - 2 * DAY), s('c', NOW - 10 * DAY), s('d', NOW - 40 * DAY),
    s('sub', NOW, { origin: 'subagent' }),
  ]
  const counts = countByRange(sessions, [], NOW)
  assert.equal(counts.all, 4)
  assert.equal(counts.today, 1)
  assert.equal(counts.week, 2)
  assert.equal(counts.month, 3)
  assert.equal(counts.older, 1)
})

test('工作区计数：随时间范围变化', () => {
  const sessions = [s('a', NOW), s('b', NOW - 2 * DAY), s('c', NOW - 40 * DAY)]
  const workspaces = [w('w1', ['a', 'c']), w('w2', ['b'])]
  const all = countByWorkspace(sessions, workspaces, [], 'all', NOW)
  assert.equal(all.get('w1'), 2)
  assert.equal(all.get('w2'), 1)
  const week = countByWorkspace(sessions, workspaces, [], 'week', NOW)
  assert.equal(week.get('w1'), 1)
  assert.equal(week.get('w2'), 1)
})

test('骨架视图：当前打开的会话必显（即使它不是组内最近）', () => {
  const sessions = [
    s('cur', NOW - 13 * DAY),          // 当前打开的会话，13 天前
    s('recent', NOW - 1 * 60 * 1000),  // 组内最近
  ]
  const workspaces = [w('w1', ['cur', 'recent'])]
  const { byWorkspace } = projectRows({
    sessions, workspaces, statuses: {}, archivedIds: [], timeRange: 'all', now: NOW,
  })

  // 不传 currentId：只留最近 1 条空闲
  const plain = deriveSkeleton(workspaces, byWorkspace)
  assert.equal(plain[0].rows.length, 1)
  assert.equal(plain[0].rows[0].id, 'recent')

  // 传 currentId：当前会话被补进来
  const withCurrent = deriveSkeleton(workspaces, byWorkspace, 'cur')
  assert.equal(withCurrent[0].rows.length, 2)
  assert.ok(withCurrent[0].rows.some(r => r.id === 'cur'))
  // 组计数不变（仍是该组真实会话数）
  assert.equal(withCurrent[0].count, 2)
  // activeCount 不受影响（当前会话是空闲态）
  assert.equal(withCurrent[0].activeCount, 0)
})

test('骨架视图：当前会话已在组内时不重复插入', () => {
  const sessions = [s('cur', NOW), s('other', NOW - 2 * 60 * 1000)]
  const workspaces = [w('w1', ['cur', 'other'])]
  const { byWorkspace } = projectRows({
    sessions, workspaces, statuses: {}, archivedIds: [], timeRange: 'all', now: NOW,
  })
  const groups = deriveSkeleton(workspaces, byWorkspace, 'cur')
  // 两条都是空闲态 → 规格只留 1 条，且当前会话恰好就是那条
  assert.equal(groups[0].rows.length, 1)
  assert.equal(groups[0].rows.filter(r => r.id === 'cur').length, 1)
})

test('骨架视图：当前会话是活跃态时必显且排在组首', () => {
  const sessions = [s('cur', NOW - 13 * DAY), s('idle', NOW - 1 * 60 * 1000)]
  const workspaces = [w('w1', ['cur', 'idle'])]
  const { byWorkspace } = projectRows({
    sessions, workspaces,
    statuses: { cur: { running: true } },
    archivedIds: [], timeRange: 'all', now: NOW,
  })
  const groups = deriveSkeleton(workspaces, byWorkspace, 'cur')
  assert.equal(groups[0].rows.length, 2)
  assert.equal(groups[0].rows[0].id, 'cur')
  assert.equal(groups[0].rows[0].state, SESSION_STATE.RUNNING)
  assert.equal(groups[0].activeCount, 1)
})

test('骨架视图：无归属工作区的会话进「未分组」组，不丢失', () => {
  const sessions = [
    s('in-ws', NOW),
    s('loose', NOW - 60 * 1000),   // 不属于任何工作区
  ]
  const workspaces = [w('w1', ['in-ws'])]
  const { byWorkspace, ungrouped } = projectRows({
    sessions, workspaces, statuses: {}, archivedIds: [], timeRange: 'all', now: NOW,
  })
  assert.equal(ungrouped.length, 1)
  assert.equal(ungrouped[0].id, 'loose')

  const groups = deriveSkeleton(workspaces, byWorkspace, undefined, ungrouped)
  assert.equal(groups.length, 2)
  const ug = groups.find(g => g.ungrouped === true)
  assert.ok(ug, '应有未分组组')
  assert.equal(ug.rows.length, 1)
  assert.equal(ug.rows[0].id, 'loose')
  assert.equal(ug.count, 1)
  // 普通工作区组不受影响
  assert.equal(groups.find(g => g.id === 'w1').rows.length, 1)
})

test('骨架视图：未分组组同样遵守「活跃优先 + 当前会话必显」', () => {
  const sessions = [s('loose-cur', NOW - 13 * DAY), s('loose-recent', NOW - 1000)]
  const workspaces = []
  const { byWorkspace, ungrouped } = projectRows({
    sessions, workspaces, statuses: {}, archivedIds: [], timeRange: 'all', now: NOW,
  })
  const groups = deriveSkeleton(workspaces, byWorkspace, 'loose-cur', ungrouped)
  const ug = groups.find(g => g.ungrouped === true)
  assert.equal(ug.rows.length, 2)
  assert.ok(ug.rows.some(r => r.id === 'loose-cur'))
})

test('resolveWorkspace 按 sessionIds 找到归属工作区', () => {
  const workspaces = [
    w('ws1', ['s1', 's2']),
    w('ws2', ['s3']),
  ]
  assert.deepEqual(resolveWorkspace(workspaces, 's2'), { id: 'ws1', title: '工作区 ws1' })
  assert.deepEqual(resolveWorkspace(workspaces, 's3'), { id: 'ws2', title: '工作区 ws2' })
})

test('resolveWorkspace 找不到归属时返回未分组标识', () => {
  const workspaces = [w('ws1', ['s1'])]
  assert.deepEqual(resolveWorkspace(workspaces, 'nope'), { id: UNGROUPED_ID, title: '' })
  assert.deepEqual(resolveWorkspace([], 's1'), { id: UNGROUPED_ID, title: '' })
})
