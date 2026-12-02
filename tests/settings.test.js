/**
 * 设置与持久化的单元测试：读/写/清洗/初始范围。
 * 运行：node --test tests/*.test.js
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  STORAGE_KEY, DEFAULT_SETTINGS, IDLE_KEEP_MIN, IDLE_KEEP_MAX,
  readSettings, writeSettings, initialScope, rememberSelection,
} from '../lib/settings.js'

/** 造一个内存 Storage。 */
function fakeStorage(initial = {}) {
  const map = new Map(Object.entries(initial))
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)) },
    removeItem: (k) => { map.delete(k) },
    clear: () => map.clear(),
    _map: map,
  }
}

test('读设置：没有存储或没有记录时返回默认值', () => {
  assert.deepEqual(readSettings(null), DEFAULT_SETTINGS)
  assert.deepEqual(readSettings(fakeStorage()), DEFAULT_SETTINGS)
})

test('读设置：损坏的 JSON 不抛错，退回默认值', () => {
  const st = fakeStorage({ [STORAGE_KEY]: '{不是 json' })
  assert.deepEqual(readSettings(st), DEFAULT_SETTINGS)
})

test('读设置：合法值原样读出', () => {
  const st = fakeStorage({
    [STORAGE_KEY]: JSON.stringify({ idleKeep: 3, defaultRange: 'week', remember: false }),
  })
  const s = readSettings(st)
  assert.equal(s.idleKeep, 3)
  assert.equal(s.defaultRange, 'week')
  assert.equal(s.remember, false)
})

test('读设置：非法值逐项清洗', () => {
  const st = fakeStorage({
    [STORAGE_KEY]: JSON.stringify({
      idleKeep: 999, defaultRange: '不存在的范围', defaultScope: 42,
      remember: 'yes', lastRange: 'xxx', lastScope: 7,
    }),
  })
  const s = readSettings(st)
  assert.equal(s.idleKeep, IDLE_KEEP_MAX)
  assert.equal(s.defaultRange, DEFAULT_SETTINGS.defaultRange)
  assert.equal(s.defaultScope, DEFAULT_SETTINGS.defaultScope)
  assert.equal(s.remember, DEFAULT_SETTINGS.remember)
  assert.equal(s.lastRange, DEFAULT_SETTINGS.lastRange)
  assert.equal(s.lastScope, DEFAULT_SETTINGS.lastScope)
})

test('读设置：idleKeep 为负数夹到下限，非整数取整', () => {
  const st = fakeStorage({ [STORAGE_KEY]: JSON.stringify({ idleKeep: -5 }) })
  assert.equal(readSettings(st).idleKeep, IDLE_KEEP_MIN)
  const st2 = fakeStorage({ [STORAGE_KEY]: JSON.stringify({ idleKeep: 2.7 }) })
  assert.equal(readSettings(st2).idleKeep, 3)
})

test('写设置：写入后可读回', () => {
  const st = fakeStorage()
  assert.equal(writeSettings(st, { ...DEFAULT_SETTINGS, idleKeep: 5, defaultRange: 'today' }), true)
  const s = readSettings(st)
  assert.equal(s.idleKeep, 5)
  assert.equal(s.defaultRange, 'today')
})

test('写设置：存储不可用时返回 false 且不抛错', () => {
  assert.equal(writeSettings(null, DEFAULT_SETTINGS), false)
  const broken = { getItem: () => null, setItem: () => { throw new Error('配额满') } }
  assert.equal(writeSettings(broken, DEFAULT_SETTINGS), false)
})

test('初始范围：没记住过就用默认值', () => {
  const s = { ...DEFAULT_SETTINGS, defaultRange: 'week', defaultScope: 'ws-1' }
  const init = initialScope(s)
  assert.equal(init.range, 'week')
  assert.equal(init.scopeId, 'ws-1')
})

test('初始范围：记住开启且有上次记录就用上次', () => {
  const s = { ...DEFAULT_SETTINGS, remember: true, lastRange: 'month', lastScope: 'ws-9' }
  const init = initialScope(s)
  assert.equal(init.range, 'month')
  assert.equal(init.scopeId, 'ws-9')
})

test('初始范围：记住开启但没有上次记录，仍用默认值', () => {
  const s = { ...DEFAULT_SETTINGS, remember: true, lastRange: null, lastScope: null, defaultRange: 'today' }
  assert.equal(initialScope(s).range, 'today')
})

test('初始范围：记住关闭时忽略上次记录', () => {
  const s = { ...DEFAULT_SETTINGS, remember: false, lastRange: 'month', lastScope: 'ws-9', defaultRange: 'today' }
  const init = initialScope(s)
  assert.equal(init.range, 'today')
  assert.equal(init.scopeId, DEFAULT_SETTINGS.defaultScope)
})

test('记一次选择：写入 lastRange/lastScope', () => {
  const s = rememberSelection(DEFAULT_SETTINGS, 'week', 'ws-3')
  assert.equal(s.lastRange, 'week')
  assert.equal(s.lastScope, 'ws-3')
})

test('读设置：lastScope 纯空白回落 null，超长（201）回落 null，200 字符保留', () => {
  const stBlank = fakeStorage({ [STORAGE_KEY]: JSON.stringify({ lastScope: '   ' }) })
  assert.equal(readSettings(stBlank).lastScope, null, '纯空白必须回落全部工作区')

  const long201 = 'a'.repeat(201)
  const stLong = fakeStorage({ [STORAGE_KEY]: JSON.stringify({ lastScope: long201 }) })
  assert.equal(readSettings(stLong).lastScope, null, '超 200 字必须回落全部工作区')

  const max200 = 'a'.repeat(200)
  const stMax = fakeStorage({ [STORAGE_KEY]: JSON.stringify({ lastScope: max200 }) })
  assert.equal(readSettings(stMax).lastScope, max200, '200 字在界内，必须保留')

  // 非法 lastScope 不能把 initialScope 带进首帧空视图
  const initBlank = initialScope(readSettings(stBlank))
  assert.equal(initBlank.scopeId, null)
  const initLong = initialScope(readSettings(stLong))
  assert.equal(initLong.scopeId, null)
})
