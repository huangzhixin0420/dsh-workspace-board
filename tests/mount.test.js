/**
 * 客户端挂载模拟测试：验证 ModuleLoader 工厂能加载、apply 能注册 slot、
 * 且 priority = -1（压过出厂的 0）。
 *
 * 不依赖浏览器：用假的 window.__ModuleLoader__ 与假的 cordis ctx。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

/** 载入产物并跑一遍工厂，返回 exports。 */
function loadClient() {
  const source = readFileSync(join(root, 'client.js'), 'utf8')
  let captured = null
  const fakeWindow = { __ModuleLoader__: { load: spec => { captured = spec } } }
  // eslint-disable-next-line no-new-func
  new Function('window', source)(fakeWindow)
  const module = { exports: {} }
  const exports = module.exports
  Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })
  const fakeRequire = name => {
    if (name === 'react') {
      return {
        useState: () => [undefined, () => {}],
        useMemo: fn => fn(),
        useCallback: fn => fn,
        useEffect: () => {},
        useRef: () => ({ current: null }),
        Fragment: 'Fragment',
      }
    }
    if (name === 'react/jsx-runtime') return { jsx: () => null, jsxs: () => null }
    if (name === '@deepseek-ai/dsh-client-ui-primitives') {
      return {
        IconFolderOpenRegular: 'FolderIcon',
        IconSearchOutlineRegular: 'SearchIcon',
        IconPlusOutlineRegular: 'PlusIcon',
        IconChevronDownOutlineRegular: 'ChevronIcon',
        IconNewChatOutlineRegular: 'NewChatIcon',
      }
    }
    throw new Error(`未预期的 require：${name}`)
  }
  return captured.factory(fakeRequire)
}

/** 造一个最小可用的 cordis ctx。 */
function makeCtx() {
  const registered = []
  const effects = []
  const localeRegistrations = []
  return {
    registered,
    localeRegistrations,
    effects,
    effect(fn) { effects.push(fn); return () => {} },
    get(name) {
      if (name === 'uiWorkspace') return { openSession: () => {}, startSession: () => {} }
      if (name === 'sessions') return { search: () => Promise.resolve({ ok: true, value: { items: [], hasMore: false } }) }
      throw new Error(`未预期的 ctx.get：${name}`)
    },
    locale: {
      register(ns, dicts) { localeRegistrations.push({ ns, dicts }); return () => {} },
    },
    shortcuts: { catalog: [] },
    slots: {
      inject(key, cb) { effects.push(() => cb()); return () => {} },
      register(options, component) { registered.push({ options, component }); return () => {} },
    },
  }
}

test('产物是单文件且不含相对路径 require', () => {
  const source = readFileSync(join(root, 'client.js'), 'utf8')
  assert.equal(/require\(['"]\.\//.test(source), false, '客户端 require 不支持相对路径')
  assert.equal(/^import\s/m.test(source), false, '产物不应含 import 语句')
})

test('工厂可加载，导出 apply 与 inject', () => {
  const client = loadClient()
  assert.equal(typeof client.apply, 'function')
  assert.equal(Array.isArray(client.inject), true)
  assert.equal(client.inject.includes('slots'), true)
  assert.equal(client.inject.includes('uiWorkspace'), true)
  assert.equal(client.inject.includes('sessions'), true)
})

test('apply 注册 sidebar.workspaces，priority = -1，且不声明 children', () => {
  const client = loadClient()
  const ctx = makeCtx()
  client.apply(ctx)
  // 跑掉所有 effect（含 inject 的回调）
  for (const fn of ctx.effects) fn()
  const entry = ctx.registered.find(r => r.options.name === 'sidebar.workspaces')
  assert.notEqual(entry, undefined, '未注册 sidebar.workspaces')
  assert.equal(entry.options.priority, -1, '必须用 -1 压过出厂的 0')
  assert.equal(entry.options.children, undefined, '不能声明 children：出厂已声明那 5 个子槽')
  assert.equal(entry.options.locale, 'workspaceBoard')
  assert.equal(typeof entry.component, 'function')
})

test('apply 注册 conversation.header.leading（标题栏新建会话入口）', () => {
  const client = loadClient()
  const ctx = makeCtx()
  client.apply(ctx)
  for (const fn of ctx.effects) fn()
  const entry = ctx.registered.find(r => r.options.name === 'conversation.header.leading')
  assert.notEqual(entry, undefined, '未注册 conversation.header.leading')
  assert.equal(entry.options.locale, 'workspaceBoard')
  assert.equal(typeof entry.component, 'function')
  // 该槽是 single：不能声明 children，也不需要 priority（出厂未占用）
  assert.equal(entry.options.children, undefined, '不该声明 children')
})

test('标题栏按钮注入 navigation，供 startSession 使用', () => {
  const client = loadClient()
  const ctx = makeCtx()
  client.apply(ctx)
  for (const fn of ctx.effects) fn()
  const entry = ctx.registered.find(r => r.options.name === 'conversation.header.leading')
  const injected = entry.options.inject()
  assert.notEqual(injected.navigation, undefined, '标题栏按钮需要 navigation 服务')
  assert.equal(typeof injected.navigation.startSession, 'function')
})

test('字典以 zh 与 en 两门基线语注册', () => {
  const client = loadClient()
  const ctx = makeCtx()
  client.apply(ctx)
  for (const fn of ctx.effects) fn()
  const reg = ctx.localeRegistrations[0]
  assert.equal(reg.ns, 'workspaceBoard')
  assert.notEqual(reg.dicts.zh, undefined)
  assert.notEqual(reg.dicts.en, undefined)
  // 两门语言的键集必须一致
  assert.deepEqual(Object.keys(reg.dicts.zh).sort(), Object.keys(reg.dicts.en).sort())
})
