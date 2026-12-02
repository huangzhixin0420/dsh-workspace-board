/**
 * 字典测试：v1.3.0 新增的 bucket.* / time.* / search.failed 键在 zh/en 两门语言里
 * 必须成对存在且值精确；并用真实字典跑一遍 model 的文案出口，防「键有了但文案没接上」。
 * 运行：node --test tests/*.test.js
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { zh, en, NS } from '../lib/locales.js'
import { TIMELINE_BUCKETS, projectRows, deriveTimeline, relativeTimeText } from '../lib/model.js'

/** 真实字典函数（与 client.src.js 里的 t 同义：键 → 文案，{n} 由调用方填充）。 */
function dictFn(dict) {
  const keys = []
  function t(key) {
    keys.push(key)
    assert.notEqual(dict[key], undefined, '字典缺少键：' + key)
    return dict[key]
  }
  t.keys = keys
  return t
}

/** v1.3.0 新增键的精确文案（K6）。 */
const REQUIRED = {
  'bucket.today': ['今天', 'Today'],
  'bucket.yesterday': ['昨天', 'Yesterday'],
  'bucket.week': ['本周', 'This week'],
  'bucket.month': ['本月', 'This month'],
  'bucket.older': ['更早', 'Earlier'],
  'time.justNow': ['刚刚', 'just now'],
  'time.minutes': ['{n} 分钟', '{n} min'],
  'time.hours': ['{n} 小时', '{n} h'],
  'time.days': ['{n} 天', '{n} d'],
  'time.months': ['{n} 个月', '{n} mo'],
  'time.years': ['{n} 年', '{n} yr'],
  'search.failed': ['搜索失败，请重试', 'Search failed. Try again.'],
}

test('字典：zh 与 en 键集完全一致（K6）', function () {
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort())
  assert.equal(NS, 'workspaceBoard')
})

test('字典：v1.3.0 新增键的中英文案精确匹配（K6）', function () {
  for (const key of Object.keys(REQUIRED)) {
    assert.equal(zh[key], REQUIRED[key][0], 'zh 缺少或错配：' + key)
    assert.equal(en[key], REQUIRED[key][1], 'en 缺少或错配：' + key)
  }
})

test('字典：TIMELINE_BUCKETS 的每个值都能在 zh/en 里取到文案（K5 ↔ K6）', function () {
  const buckets = ['today', 'yesterday', 'week', 'month', 'older']
  assert.deepEqual(Object.keys(TIMELINE_BUCKETS).sort(), buckets.slice().sort())
  for (const bucket of buckets) {
    const key = TIMELINE_BUCKETS[bucket]
    assert.equal(key.indexOf('bucket.'), 0, '分段键必须以 bucket. 开头：' + key)
    assert.equal(typeof zh[key], 'string')
    assert.equal(typeof en[key], 'string')
    assert.ok(zh[key].length > 0 && en[key].length > 0)
  }
})

test('字典：带数量的 time.* 键都含 {n} 占位（只有 justNow 不带）', function () {
  const counted = ['time.minutes', 'time.hours', 'time.days', 'time.months', 'time.years']
  for (const key of counted) {
    assert.ok(zh[key].indexOf('{n}') !== -1, 'zh 缺 {n}：' + key)
    assert.ok(en[key].indexOf('{n}') !== -1, 'en 缺 {n}：' + key)
  }
  assert.equal(zh['time.justNow'].indexOf('{n}'), -1)
})

test('集成：真实 zh 字典驱动 projectRows 的行内时间与 deriveTimeline 的段标题', function () {
  const now = new Date(2026, 10, 18, 12, 0, 0).getTime()
  const DAY = 86400000
  const sessions = [
    { id: 'a', title: '会话 a', updatedAt: now - 5 * 60000, blank: false },
    { id: 'b', title: '会话 b', updatedAt: now - 2 * DAY, blank: false },
  ]
  const t = dictFn(zh)
  const projected = projectRows({
    sessions: sessions, workspaces: [], statuses: {}, archivedIds: [],
    timeRange: 'all', now: now, t: t,
  })
  const byId = {}
  for (const row of projected.rows) byId[row.id] = row
  assert.equal(byId.a.time, '5 分钟')
  assert.equal(byId.b.time, '2 天')

  const segments = deriveTimeline(projected.rows, t)
  assert.deepEqual(segments.map(function (seg) { return seg.title }), ['今天', '本周'])
  // model 只应请求 time.* 与 bucket.* 键，不许自己拼中文
  for (const key of t.keys) {
    assert.ok(key.indexOf('time.') === 0 || key.indexOf('bucket.') === 0, '意外字典键：' + key)
  }
})

test('集成：真实 en 字典下相对时间文案不串中文', function () {
  const now = new Date(2026, 10, 18, 12, 0, 0).getTime()
  const t = dictFn(en)
  assert.equal(relativeTimeText(now - 30000, now, t), 'just now')
  assert.equal(relativeTimeText(now - 3 * 3600000, now, t), '3 h')
  assert.equal(relativeTimeText(now - 400 * 86400000, now, t), '1 yr')
})
