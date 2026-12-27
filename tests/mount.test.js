/**
 * 客户端挂载 + 渲染模拟测试。
 *
 * 第一层（原有用例）：用假的 window.__ModuleLoader__ 与假的 cordis ctx 验证
 * 工厂能加载、apply 能注册 slot、priority = -1（压过出厂的 0）。
 *
 * 第二层（v1.3.0 新增）：自带一个极简 React 运行时（useState / useEffect /
 * useMemo / useRef / useCallback / jsx-runtime），把 WorkspaceBoard 真正渲染出来。
 * 防的回归：
 *   · 折叠态（rail）直接调用出厂的 props.requestSearch —— 该 prop 未 inject，点一下
 *     必抛 TypeError（C1 修复前的线上故障）；
 *   · 折叠态仍执行全部投影 hooks，白算一轮（C10）；
 *   · 折叠态点搜索后展开，搜索栏没自动打开（railSearchPending 没被消费）；
 *   · 展开态首帧渲染即抛错、搜索栏打不开/关不掉（C2）。
 *
 * 不依赖浏览器：document / localStorage 都是最小桩。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { zh } from '../lib/locales.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

/** 字典函数：与 client.src.js 里的 t 同义（键 → 文案，{n}/{name} 由调用方填充）。 */
function makeT() {
  return function (key, params) {
    const text = zh[key]
    if (text === undefined) return key
    if (params === undefined) return text
    return text
      .replace(/\{n\}/g, String(params.n))
      .replace(/\{name\}/g, String(params.name))
      .replace(/\{message\}/g, String(params.message))
  }
}

// ---------------------------------------------------------------------------
// 浏览器环境最小桩
// ---------------------------------------------------------------------------

/** 装一份最小 document：样式注入与事件监听都只需要不抛错。 */
function installDocument() {
  const appended = []
  globalThis.document = {
    appended: appended,
    getElementById: function () { return null },
    createElement: function (tag) { return { tag: tag, id: null, textContent: null } },
    head: { appendChild: function (node) { appended.push(node) } },
    body: { appendChild: function () {} },
    addEventListener: function () {},
    removeEventListener: function () {},
  }
  return globalThis.document
}

/** 装一份内存 localStorage（设置面板/记住选择会写它）。 */
function installStorage() {
  const map = new Map()
  globalThis.localStorage = {
    getItem: function (key) { return map.has(key) ? map.get(key) : null },
    setItem: function (key, value) { map.set(key, String(value)) },
    removeItem: function (key) { map.delete(key) },
    clear: function () { map.clear() },
    _map: map,
  }
  return globalThis.localStorage
}

// ---------------------------------------------------------------------------
// 极简 React 运行时（只覆盖本插件用到的能力）
// ---------------------------------------------------------------------------

/**
 * 造一个最小 React 运行时：
 * - jsx/jsxs 收集 props（children 留在 props 里，与 jsx-runtime 一致）；
 * - 函数组件递归渲染，hooks 按组件实例（fiber）按下标存；
 * - setState 标记 dirty，render 循环重渲染直到收敛；
 * - useEffect 在渲染提交后按 deps 执行，dispose 时统一跑 cleanup（清定时器）。
 * @returns {object} 运行时
 */
function createRuntime() {
  const FRAGMENT = Symbol('Fragment')
  let current = null
  let hookIndex = 0
  let rootFiber = null
  let rootElement = null
  let dirty = false
  let pendingEffects = []

  /** deps 是否变化（undefined = 每次都跑）。 */
  function depsChanged(prev, next) {
    if (prev === undefined || next === undefined) return true
    if (prev.length !== next.length) return true
    for (let i = 0; i < prev.length; i += 1) {
      if (!Object.is(prev[i], next[i])) return true
    }
    return false
  }

  /** 造一个组件/宿主 fiber。 */
  function newFiber(type) {
    return { type: type, hooks: [], effects: [], children: [], child: null, tree: null }
  }

  /** 复用同类型 fiber（保证 hooks 跨渲染存活）。 */
  function reuse(fiber, type) {
    if (fiber !== null && fiber !== undefined && fiber.type === type) return fiber
    return newFiber(type)
  }

  /** 把 children 摊平成一维（React 也这么做）。 */
  function normalize(children) {
    const out = []
    function push(value) {
      if (value === null || value === undefined || value === false || value === true) return
      if (Array.isArray(value)) {
        for (let i = 0; i < value.length; i += 1) push(value[i])
        return
      }
      out.push(value)
    }
    push(children)
    return out
  }

  /** 渲染单个节点。 */
  function renderSingle(element, fiber) {
    if (element === null || element === undefined || typeof element === 'boolean') {
      const empty = reuse(fiber, '#null')
      empty.tree = null
      return empty
    }
    if (typeof element === 'string' || typeof element === 'number') {
      const text = reuse(fiber, '#text')
      text.tree = { tag: '#text', text: String(element), props: {}, children: [] }
      return text
    }
    const type = element.type
    const props = element.props === undefined ? {} : element.props
    if (type === FRAGMENT) {
      const frag = reuse(fiber, FRAGMENT)
      frag.children = renderChildren(normalize(props.children), frag.children)
      frag.tree = { tag: '#fragment', props: {}, children: treeOf(frag.children) }
      return frag
    }
    if (typeof type === 'function') {
      const comp = reuse(fiber, type)
      const prevCurrent = current
      const prevIndex = hookIndex
      current = comp
      hookIndex = 0
      const output = type(props)
      current = prevCurrent
      hookIndex = prevIndex
      comp.child = renderSingle(output, comp.child)
      comp.tree = comp.child.tree
      return comp
    }
    // 宿主元素
    const host = reuse(fiber, type)
    host.props = props
    if (props.ref !== null && props.ref !== undefined && typeof props.ref === 'object') {
      const node = {
        focused: false,
        focus: function () { node.focused = true },
        contains: function () { return true },
      }
      props.ref.current = node
      host.node = node
    }
    host.children = renderChildren(normalize(props.children), host.children)
    host.tree = { tag: type, props: props, children: treeOf(host.children) }
    return host
  }

  /** 渲染一组兄弟节点。 */
  function renderChildren(children, prev) {
    const out = []
    for (let i = 0; i < children.length; i += 1) {
      const fiber = prev === undefined ? undefined : prev[i]
      out.push(renderSingle(children[i], fiber))
    }
    return out
  }

  /** 取子 fiber 的树，过滤空节点。 */
  function treeOf(fibers) {
    const out = []
    for (let i = 0; i < fibers.length; i += 1) {
      if (fibers[i].tree !== null) out.push(fibers[i].tree)
    }
    return out
  }

  /** 执行本轮渲染登记下来的 effects。 */
  function commitEffects() {
    const list = pendingEffects
    pendingEffects = []
    for (let i = 0; i < list.length; i += 1) {
      const item = list[i]
      if (typeof item.slot.cleanup === 'function') {
        try { item.slot.cleanup() } catch (err) { /* cleanup 失败不阻断渲染 */ }
      }
      item.slot.deps = item.deps
      const cleanup = item.fn()
      item.slot.cleanup = typeof cleanup === 'function' ? cleanup : undefined
    }
  }

  const react = {
    Fragment: FRAGMENT,
    memo: function (fn) { return fn },
    useState: function (init) {
      const fiber = current
      const index = hookIndex
      hookIndex += 1
      if (fiber.hooks[index] === undefined) {
        const value = typeof init === 'function' ? init() : init
        fiber.hooks[index] = { value: value, set: null }
        fiber.hooks[index].set = function (next) {
          const prev = fiber.hooks[index].value
          const nextValue = typeof next === 'function' ? next(prev) : next
          if (Object.is(nextValue, prev)) return
          fiber.hooks[index].value = nextValue
          dirty = true
        }
      }
      return [fiber.hooks[index].value, fiber.hooks[index].set]
    },
    useMemo: function (fn, deps) {
      const fiber = current
      const index = hookIndex
      hookIndex += 1
      const slot = fiber.hooks[index]
      if (slot === undefined || depsChanged(slot.deps, deps)) {
        fiber.hooks[index] = { value: fn(), deps: deps === undefined ? undefined : deps.slice() }
      }
      return fiber.hooks[index].value
    },
    useCallback: function (fn, deps) {
      return react.useMemo(function () { return fn }, deps)
    },
    useRef: function (init) {
      const fiber = current
      const index = hookIndex
      hookIndex += 1
      if (fiber.hooks[index] === undefined) fiber.hooks[index] = { current: init }
      return fiber.hooks[index]
    },
    useEffect: function (fn, deps) {
      const fiber = current
      const index = hookIndex
      hookIndex += 1
      if (fiber.effects[index] === undefined) fiber.effects[index] = { deps: undefined, cleanup: undefined }
      const slot = fiber.effects[index]
      if (depsChanged(slot.deps, deps)) {
        pendingEffects.push({ slot: slot, fn: fn, deps: deps === undefined ? undefined : deps.slice() })
      }
    },
  }

  /** jsx-runtime 的 jsx(type, config, maybeKey)：children 在 config 里。 */
  function jsx(type, config) {
    const props = {}
    if (config !== null && config !== undefined) {
      for (const key in config) {
        if (key === 'key') continue
        props[key] = config[key]
      }
    }
    return { type: type, props: props }
  }

  /** 渲染到收敛（effect 里 setState 会触发下一轮）。 */
  function render(element) {
    rootElement = element
    let guard = 0
    do {
      dirty = false
      rootFiber = renderSingle(element, rootFiber)
      commitEffects()
      guard += 1
      if (guard > 20) throw new Error('渲染未收敛：疑似 effect 里无条件 setState')
    } while (dirty)
    return rootFiber.tree
  }

  /** 触发一次交互（handler）后重渲染。 */
  function act(fn) {
    if (typeof fn === 'function') fn()
    return render(rootElement)
  }

  /** 卸载：跑掉所有 effect cleanup（清定时器/监听），避免测试进程被 60s 定时器吊住。 */
  function dispose() {
    const stack = []
    function collect(fiber) {
      if (fiber === null || fiber === undefined) return
      stack.push(fiber)
      if (fiber.child !== null && fiber.child !== undefined) collect(fiber.child)
      for (let i = 0; i < fiber.children.length; i += 1) collect(fiber.children[i])
    }
    collect(rootFiber)
    for (let i = 0; i < stack.length; i += 1) {
      for (let j = 0; j < stack[i].effects.length; j += 1) {
        const slot = stack[i].effects[j]
        if (slot !== undefined && typeof slot.cleanup === 'function') {
          try { slot.cleanup() } catch (err) { /* 忽略 */ }
        }
      }
    }
  }

  /** 深度遍历渲染树。 */
  function walk(node, fn) {
    if (node === null || node === undefined) return
    fn(node)
    for (let i = 0; i < node.children.length; i += 1) walk(node.children[i], fn)
  }

  /** 找所有满足条件的节点。 */
  function findAll(tree, predicate) {
    const out = []
    walk(tree, function (node) { if (predicate(node)) out.push(node) })
    return out
  }

  /** 拼接整棵树的文本。 */
  function textContent(tree) {
    const parts = []
    walk(tree, function (node) { if (node.tag === '#text') parts.push(node.text) })
    return parts.join('')
  }

  /** 按 className 找节点。 */
  function byClass(tree, cls) {
    return findAll(tree, function (node) {
      const className = node.props === undefined ? undefined : node.props.className
      if (typeof className !== 'string') return false
      return className.split(' ').indexOf(cls) !== -1
    })
  }

  /** 按 aria-label 找节点。 */
  function byLabel(tree, label) {
    return findAll(tree, function (node) {
      return node.props !== undefined && node.props['aria-label'] === label
    })
  }

  return {
    react: react,
    jsx: jsx,
    jsxs: jsx,
    render: render,
    act: act,
    dispose: dispose,
    findAll: findAll,
    textContent: textContent,
    byClass: byClass,
    byLabel: byLabel,
  }
}

// ---------------------------------------------------------------------------
// 产物加载（fake ModuleLoader + fake require）
// ---------------------------------------------------------------------------

/** 老用例用的假 React：不渲染，只满足 apply 阶段引用。 */
const PLAIN_REACT = {
  useState: function () { return [undefined, function () {}] },
  useMemo: function (fn) { return fn() },
  useCallback: function (fn) { return fn },
  useEffect: function () {},
  useRef: function () { return { current: null } },
  Fragment: 'Fragment',
}

/** 假 UI 图标组件（只是占位标识）。 */
const ICONS = {
  IconFolderOpenRegular: 'FolderIcon',
  IconSearchOutlineRegular: 'SearchIcon',
  IconPlusOutlineRegular: 'PlusIcon',
  IconChevronDownOutlineRegular: 'ChevronIcon',
  IconNewChatOutlineRegular: 'NewChatIcon',
  IconSettingsOutlineRegular: 'SettingsIcon',
  IconProjectAddOutlineRegular: 'ProjectAddIcon',
}

/**
 * 载入产物并跑一遍工厂，返回 exports。
 * @param {object} [runtime] - 极简 React 运行时；缺省时用假 React（老用例）
 * @returns {object} 客户端模块导出
 */
function loadClient(runtime) {
  const source = readFileSync(join(root, 'client.js'), 'utf8')
  let captured = null
  const fakeWindow = { __ModuleLoader__: { load: function (spec) { captured = spec } } }
  // eslint-disable-next-line no-new-func
  new Function('window', source)(fakeWindow)
  const module = { exports: {} }
  const exports = module.exports
  Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })
  const fakeRequire = function (name) {
    if (name === 'react') return runtime === undefined ? PLAIN_REACT : runtime.react
    if (name === 'react/jsx-runtime') {
      if (runtime === undefined) return { jsx: function () { return null }, jsxs: function () { return null } }
      return { jsx: runtime.jsx, jsxs: runtime.jsxs }
    }
    if (name === '@deepseek-ai/dsh-client-ui-primitives') return ICONS
    throw new Error('未预期的 require：' + name)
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
    effect(fn) { effects.push(fn); return function () {} },
    get(name) {
      if (name === 'uiWorkspace') return { openSession: function () {}, startSession: function () {} }
      if (name === 'sessions') {
        return { search: function () { return Promise.resolve({ ok: true, value: { items: [], hasMore: false } }) } }
      }
      if (name === 'workspaces') {
        return { create: function () { return Promise.resolve({ workspaceId: 'w1', title: '工作区', path: '/tmp' }) } }
      }
      throw new Error('未预期的 ctx.get：' + name)
    },
    locale: {
      register(ns, dicts) { localeRegistrations.push({ ns: ns, dicts: dicts }); return function () {} },
    },
    shortcuts: { catalog: [] },
    slots: {
      inject(key, cb) { effects.push(function () { cb() }); return function () {} },
      register(options, component) { registered.push({ options: options, component: component }); return function () {} },
    },
  }
}

/** 跑一遍 apply 并取 sidebar.workspaces 的组件。 */
function setupSidebar(runtime) {
  const client = loadClient(runtime)
  const ctx = makeCtx()
  client.apply(ctx)
  for (const fn of ctx.effects) fn()
  const entry = ctx.registered.filter(function (r) { return r.options.name === 'sidebar.workspaces' })[0]
  return { client: client, ctx: ctx, component: entry.component }
}

/** 造一份能跑宽屏渲染的 slot props（会话/工作区/状态都是假 store）。 */
function makeWideProps(overrides) {
  const now = Date.now()
  const sessions = {
    phase: 'ready',
    byId: {
      s1: {
        id: 's1', title: '会话一', displayTitle: '会话一', updatedAt: now - 5 * 60000,
        blank: false, origin: 'user', retainedBy: { mainView: 1 },
      },
      s2: {
        id: 's2', title: '会话二', displayTitle: '会话二', updatedAt: now - 2 * 3600000,
        blank: false, origin: 'user', retainedBy: {},
      },
    },
  }
  const statuses = new Map([['s1', { running: true }]])
  const workspaceSnapshot = {
    phase: 'ready',
    items: [{ workspaceId: 'w1', title: '工作区一', path: '/tmp/w1', sessionIds: ['s1', 's2'] }],
    archivedSessionIds: [],
  }
  const props = {
    wide: true,
    t: makeT(),
    useSessions: function (selector) { return selector(sessions) },
    useSessionStatus: function (selector) { return selector(statuses) },
    useWorkspaces: function (selector) { return selector(workspaceSnapshot) },
    usePanelInfo: function (selector) { return selector({ activePanelId: null }) },
    useContextMenu: function () { return { getTriggerProps: function () { return {} } } },
    navigation: { openSession: function () {}, startSession: function () {} },
    sessions: {
      search: function () { return Promise.resolve({ ok: true, value: { items: [], hasMore: false } }) },
    },
  }
  if (overrides !== undefined) {
    for (const key of Object.keys(overrides)) props[key] = overrides[key]
  }
  return props
}

/** 找折叠态唯一的搜索按钮。 */
function railSearchButton(runtime, tree) {
  const buttons = runtime.findAll(tree, function (node) { return node.tag === 'button' })
  assert.equal(buttons.length, 1, '折叠态应只有一个按钮')
  return buttons[0]
}

/** 找宽屏区段头里的搜索按钮（搜索栏关闭时唯一一个 aria-label = 搜索会话）。 */
function headSearchButton(runtime, tree) {
  const buttons = runtime.byLabel(tree, makeT()('action.search'))
  assert.ok(buttons.length >= 1, '找不到搜索按钮')
  return buttons[0]
}

// ---------------------------------------------------------------------------
// 第一层：产物与挂载契约（原有用例）
// ---------------------------------------------------------------------------

test('产物是单文件且不含相对路径 require', function () {
  const source = readFileSync(join(root, 'client.js'), 'utf8')
  assert.equal(/require\(['"]\.\//.test(source), false, '客户端 require 不支持相对路径')
  assert.equal(/^import\s/m.test(source), false, '产物不应含 import 语句')
})

test('工厂可加载，导出 apply 与 inject', function () {
  const client = loadClient()
  assert.equal(typeof client.apply, 'function')
  assert.equal(Array.isArray(client.inject), true)
  assert.equal(client.inject.includes('slots'), true)
  assert.equal(client.inject.includes('uiWorkspace'), true)
  assert.equal(client.inject.includes('sessions'), true)
})

test('apply 注册 sidebar.workspaces，priority = -1，且不声明 children', function () {
  const client = loadClient()
  const ctx = makeCtx()
  client.apply(ctx)
  for (const fn of ctx.effects) fn()
  const entry = ctx.registered.filter(function (r) { return r.options.name === 'sidebar.workspaces' })[0]
  assert.notEqual(entry, undefined, '未注册 sidebar.workspaces')
  assert.equal(entry.options.priority, -1, '必须用 -1 压过出厂的 0')
  assert.equal(entry.options.children, undefined, '不能声明 children：出厂已声明那 5 个子槽')
  assert.equal(entry.options.locale, 'workspaceBoard')
  assert.equal(typeof entry.component, 'function')
})

test('apply 注册 conversation.header.leading（标题栏新建会话入口）', function () {
  const client = loadClient()
  const ctx = makeCtx()
  client.apply(ctx)
  for (const fn of ctx.effects) fn()
  const entry = ctx.registered.filter(function (r) { return r.options.name === 'conversation.header.leading' })[0]
  assert.notEqual(entry, undefined, '未注册 conversation.header.leading')
  assert.equal(entry.options.locale, 'workspaceBoard')
  assert.equal(typeof entry.component, 'function')
  assert.equal(entry.options.children, undefined, '不该声明 children')
})

test('标题栏按钮注入 navigation，供 startSession 使用', function () {
  const client = loadClient()
  const ctx = makeCtx()
  client.apply(ctx)
  for (const fn of ctx.effects) fn()
  const entry = ctx.registered.filter(function (r) { return r.options.name === 'conversation.header.leading' })[0]
  const injected = entry.options.inject()
  assert.notEqual(injected.navigation, undefined, '标题栏按钮需要 navigation 服务')
  assert.equal(typeof injected.navigation.startSession, 'function')
})

test('单工作区视图走单行渲染，跨工作区时间线保持双行', function () {
  const source = readFileSync(join(root, 'client.src.js'), 'utf8')
  assert.match(source, /twoLine: scopeId === null/, '时间线分支的 twoLine 必须由 scopeId 决定')
  assert.match(source, /showWorkspace: scopeId === null/, '工作区名只在跨工作区时间线显示')
})

test('未分组会话在时间线副行显示「未分组」而不是留空', function () {
  const source = readFileSync(join(root, 'client.src.js'), 'utf8')
  assert.match(
    source,
    /row\.workspaceId === model\.UNGROUPED_ID[\s\S]{0,120}props\.t\('group\.ungrouped'\)/,
    '未分组会话的副行必须用 group.ungrouped 兜底，不能留空',
  )
})

test('搜索结果的工作区归属走 resolveWorkspace，不依赖时间范围过滤', function () {
  const source = readFileSync(join(root, 'client.src.js'), 'utf8')
  assert.match(
    source,
    /model\.resolveWorkspace\(workspaces, item\.sessionId\)/,
    '搜索结果必须用 resolveWorkspace 解析工作区（projected.rows 已按 timeRange 裁过，不能用）',
  )
})

test('字典以 zh 与 en 两门基线语注册', function () {
  const client = loadClient()
  const ctx = makeCtx()
  client.apply(ctx)
  for (const fn of ctx.effects) fn()
  const reg = ctx.localeRegistrations[0]
  assert.equal(reg.ns, 'workspaceBoard')
  assert.notEqual(reg.dicts.zh, undefined)
  assert.notEqual(reg.dicts.en, undefined)
  assert.deepEqual(Object.keys(reg.dicts.zh).sort(), Object.keys(reg.dicts.en).sort())
})

// ---------------------------------------------------------------------------
// 第二层：真实渲染（折叠态）
// ---------------------------------------------------------------------------

test('折叠态（rail）：真实渲染成功，不调用 props.requestSearch，也不跑宽屏 hooks', function (t) {
  const doc = installDocument()
  installStorage()
  const runtime = createRuntime()
  const sidebar = setupSidebar(runtime)
  const calls = { requestSearch: 0, sessions: 0, expand: 0 }
  const props = {
    wide: false,
    t: makeT(),
    expandSidebar: function () { calls.expand += 1 },
    requestSearch: function () { calls.requestSearch += 1 },
    useSessions: function () { calls.sessions += 1; return { phase: 'ready', byId: {} } },
  }
  const tree = runtime.render(runtime.jsx(sidebar.component, props))
  t.after(function () { runtime.dispose() })

  assert.equal(runtime.byClass(tree, 'wsb-rail').length, 1, '折叠态应渲染 rail 外壳')
  assert.equal(calls.requestSearch, 0, '折叠态不许直接调出厂的 requestSearch（未 inject，必抛 TypeError）')
  assert.equal(calls.sessions, 0, '折叠态不应执行宽屏的会话投影 hooks（C10：投影算完就丢）')
  // 样式注入必须发生（否则 rail 会以无样式裸奔）
  assert.ok(doc.appended.some(function (node) { return node.id === 'dsh-workspace-board-styles' }))
  const button = railSearchButton(runtime, tree)
  assert.equal(button.props['aria-label'], makeT()('action.search'))
})

test('折叠态：点搜索按钮调 expandSidebar 且不抛错（C1 回归）', function (t) {
  installDocument()
  installStorage()
  const runtime = createRuntime()
  const sidebar = setupSidebar(runtime)
  const calls = { requestSearch: 0, expand: 0 }
  const props = {
    wide: false,
    t: makeT(),
    expandSidebar: function () { calls.expand += 1 },
    requestSearch: function () { calls.requestSearch += 1 },
  }
  const tree = runtime.render(runtime.jsx(sidebar.component, props))
  t.after(function () { runtime.dispose() })
  const button = railSearchButton(runtime, tree)
  // C1 修复前这里会因 props.requestSearch 不存在抛 TypeError
  assert.doesNotThrow(function () { runtime.act(function () { button.props.onClick({}) }) })
  assert.equal(calls.expand, 1, '点搜索按钮必须展开侧栏')
  assert.equal(calls.requestSearch, 0, '仍然不许碰出厂的 requestSearch')
})

test('折叠态点搜索后再展开：宽屏自动打开搜索栏（railSearchPending 被消费）', function (t) {
  installDocument()
  installStorage()
  const runtime = createRuntime()
  const sidebar = setupSidebar(runtime)
  const railProps = {
    wide: false,
    t: makeT(),
    expandSidebar: function () {},
  }
  const railTree = runtime.render(runtime.jsx(sidebar.component, railProps))
  const button = railSearchButton(runtime, railTree)
  runtime.act(function () { button.props.onClick({}) })

  // 同一个模块闭包内切到宽屏：mount effect 应消费「打开搜索」意图
  const wideTree = runtime.render(runtime.jsx(sidebar.component, makeWideProps()))
  t.after(function () { runtime.dispose() })
  assert.equal(runtime.byClass(wideTree, 'wsb-search').length, 1, '展开后搜索栏应自动打开')
})

// ---------------------------------------------------------------------------
// 第二层：真实渲染（展开态）
// ---------------------------------------------------------------------------

test('展开态：真实渲染出区段头、工作区分组与会话行', function (t) {
  installDocument()
  installStorage()
  const runtime = createRuntime()
  const sidebar = setupSidebar(runtime)
  const tree = runtime.render(runtime.jsx(sidebar.component, makeWideProps()))
  t.after(function () { runtime.dispose() })

  assert.equal(runtime.byClass(tree, 'wsb-root').length, 1)
  assert.equal(runtime.byClass(tree, 'wsb-rail').length, 0, '宽屏不应再渲染 rail 外壳')
  const text = runtime.textContent(tree)
  assert.ok(text.indexOf(makeT()('section.sessions')) !== -1, '缺区段标题')
  assert.ok(text.indexOf('工作区一') !== -1, '缺工作区分组名')
  assert.ok(text.indexOf('会话一') !== -1, '缺会话行标题')
  // 骨架视图：1 条进行中全保留 + 1 条空闲（idleKeep 默认 1）
  assert.equal(runtime.byClass(tree, 'wsb-row').length, 2)
  assert.equal(runtime.byClass(tree, 'wsb-status-running').length, 1, '进行中会话必须有状态标记')
  assert.equal(runtime.byClass(tree, 'wsb-search').length, 0, '默认不展开搜索栏')
})

test('展开态：点搜索按钮打开搜索栏并聚焦输入框，再点关闭按钮（C2 回归）', function (t) {
  installDocument()
  installStorage()
  const runtime = createRuntime()
  const sidebar = setupSidebar(runtime)
  const wideProps = makeWideProps()
  let tree = runtime.render(runtime.jsx(sidebar.component, wideProps))
  t.after(function () { runtime.dispose() })

  let searchButton = headSearchButton(runtime, tree)
  assert.equal(searchButton.props['aria-label'], makeT()('action.search'), '区段头按钮仍是「打开搜索」语义')
  tree = runtime.act(function () { searchButton.props.onClick({}) })
  const searchBar = runtime.byClass(tree, 'wsb-search')
  assert.equal(searchBar.length, 1, '点搜索按钮应收起/展开搜索栏')
  // 输入框左侧不再有装饰放大镜：搜索栏的第一个子节点就是 input
  assert.equal(searchBar[0].children[0].tag, 'input', '搜索栏第一个子节点必须是 input（左侧装饰图标已删）')
  // 放大镜只剩右侧按钮里那 1 个（mock 图标组件是字符串，按 tag 数）
  const searchIcons = runtime.findAll(searchBar[0], function (node) {
    return node.tag === ICONS.IconSearchOutlineRegular
  })
  assert.equal(searchIcons.length, 1, '搜索栏内只应剩右侧关闭按钮上的 1 个放大镜')
  const inputs = runtime.findAll(searchBar[0], function (node) { return node.tag === 'input' })
  assert.equal(inputs.length, 1)
  assert.equal(inputs[0].props.ref.current.focused, true, '打开搜索后输入框应获得焦点')

  // 关闭按钮：搜索栏收起，且按钮重新变成「打开搜索」语义
  const closeButtons = runtime.findAll(searchBar[0], function (node) { return node.tag === 'button' })
  assert.equal(closeButtons.length, 1)
  assert.equal(closeButtons[0].props['aria-label'], makeT()('action.closeSearch'), '关闭按钮语义必须是「关闭搜索」')
  tree = runtime.act(function () { closeButtons[0].props.onClick({}) })
  assert.equal(runtime.byClass(tree, 'wsb-search').length, 0, '点关闭按钮后搜索栏必须收起（C2：曾关不掉）')

  // Esc 同样走统一关闭出口
  searchButton = headSearchButton(runtime, tree)
  tree = runtime.act(function () { searchButton.props.onClick({}) })
  const input = runtime.findAll(tree, function (node) { return node.tag === 'input' })[0]
  tree = runtime.act(function () {
    input.props.onKeyDown({ key: 'Escape', stopPropagation: function () {} })
  })
  assert.equal(runtime.byClass(tree, 'wsb-search').length, 0, 'Esc 也必须收起搜索栏')
})

/**
 * 打开搜索并输入关键词，等 250ms 防抖真正触发、结果落进 state 后重渲染。
 * @param {object} runtime - 极简运行时
 * @param {object} tree - 当前渲染树
 * @param {string} value - 输入内容
 * @returns {Promise<object>} 结果渲染后的树
 */
async function searchFor(runtime, tree, value) {
  const input = runtime.findAll(tree, function (node) { return node.tag === 'input' })[0]
  assert.notEqual(input, undefined, '搜索栏里应有输入框')
  const typed = runtime.act(function () { input.props.onChange({ target: { value: value } }) })
  assert.equal(
    runtime.findAll(typed, function (node) { return node.tag === 'input' })[0].props.value,
    value,
    '输入必须进 state（受控输入）',
  )
  // 250ms 防抖（C5）：等它真正触发，搜索 Promise 落定后再重渲染
  await new Promise(function (resolve) { setTimeout(resolve, 320) })
  return runtime.act(function () {})
}

test('展开态：搜索无结果时显示空态文案', async function (t) {
  installDocument()
  installStorage()
  const runtime = createRuntime()
  const sidebar = setupSidebar(runtime)
  let tree = runtime.render(runtime.jsx(sidebar.component, makeWideProps()))
  t.after(function () { runtime.dispose() })

  const searchButton = headSearchButton(runtime, tree)
  tree = runtime.act(function () { searchButton.props.onClick({}) })
  tree = await searchFor(runtime, tree, '不存在的会话')
  assert.ok(
    runtime.textContent(tree).indexOf(makeT()('search.empty')) !== -1,
    '搜索无结果时必须显示「没有匹配的会话」，不能白屏',
  )
})

test('展开态：搜索失败时显示失败文案（C6 回归）', async function (t) {
  installDocument()
  installStorage()
  const runtime = createRuntime()
  const sidebar = setupSidebar(runtime)
  // 后端返回 !ok：失败态必须可见，不能静默显示「没有匹配」
  const wideProps = makeWideProps({
    sessions: { search: function () { return Promise.resolve({ ok: false }) } },
  })
  let tree = runtime.render(runtime.jsx(sidebar.component, wideProps))
  t.after(function () { runtime.dispose() })

  const searchButton = headSearchButton(runtime, tree)
  tree = runtime.act(function () { searchButton.props.onClick({}) })
  tree = await searchFor(runtime, tree, '会失败的搜索')
  const text = runtime.textContent(tree)
  assert.ok(text.indexOf(makeT()('search.failed')) !== -1, '搜索失败必须显示失败文案')
  assert.equal(text.indexOf(makeT()('search.empty')), -1, '失败态不能误报成「没有匹配」')
})

// ---------------------------------------------------------------------------
// 第二层：本地搜索 ∪ 远端（v1.3.1 退化修复）
// ---------------------------------------------------------------------------

/**
 * 造一份能被本地搜索命中的会话 store：
 * d1 标题含 Development（本地命中），r1 只在服务端内容搜索里命中。
 * @param {number} now - 当前时刻
 * @returns {object} 假 SessionListState
 */
function makeSearchStore(now) {
  return {
    phase: 'ready',
    byId: {
      d1: {
        id: 'd1', title: 'Development 讨论', displayTitle: 'Development 讨论',
        updatedAt: now - 60 * 60000, blank: false, origin: 'user', retainedBy: {},
      },
      r1: {
        id: 'r1', title: '远端内容命中', displayTitle: '远端内容命中',
        updatedAt: now - 60000, blank: false, origin: 'user', retainedBy: {},
      },
      o1: {
        id: 'o1', title: '别的会话', displayTitle: '别的会话',
        updatedAt: now - 120000, blank: false, origin: 'user', retainedBy: {},
      },
    },
  }
}

/** 三个会话都归属同一个工作区（搜索结果按 sessionIds 解析归属）。 */
function makeSearchWorkspaces() {
  return {
    phase: 'ready',
    items: [{ workspaceId: 'w1', title: '工作区一', path: '/tmp/w1', sessionIds: ['d1', 'r1', 'o1'] }],
    archivedSessionIds: [],
  }
}

/**
 * 造一份只替换会话来源与搜索后端的宽屏 props。
 * @param {number} now - 当前时刻
 * @param {Function} search - props.sessions.search 的实现
 * @returns {object} 宽屏 props
 */
function makeSearchProps(now, search) {
  return makeWideProps({
    useSessions: function (selector) { return selector(makeSearchStore(now)) },
    useWorkspaces: function (selector) { return selector(makeSearchWorkspaces()) },
    sessions: { search: search },
  })
}

test('展开态：服务端搜索禁用时仍渲染本地命中的会话行，且不出现失败文案（v1.3.1 退化）', async function (t) {
  installDocument()
  installStorage()
  const runtime = createRuntime()
  const sidebar = setupSidebar(runtime)
  const now = Date.now()
  // 部署默认 openAt: never：服务端返回 SESSION_QUERY_SEARCH_DISABLED
  const wideProps = makeSearchProps(now, function () {
    return Promise.resolve({ ok: false, error: { code: 'SESSION_QUERY_SEARCH_DISABLED' } })
  })
  let tree = runtime.render(runtime.jsx(sidebar.component, wideProps))
  t.after(function () { runtime.dispose() })

  const searchButton = headSearchButton(runtime, tree)
  tree = runtime.act(function () { searchButton.props.onClick({}) })
  tree = await searchFor(runtime, tree, 'Development')

  const text = runtime.textContent(tree)
  assert.equal(runtime.byClass(tree, 'wsb-row').length, 1, '本地标题命中必须渲染出会话行')
  assert.ok(text.indexOf('Development 讨论') !== -1, '行标题应来自本地匹配的会话')
  assert.equal(text.indexOf(makeT()('search.failed')), -1, '服务端禁用索引时不许渲染「搜索失败」')
  assert.equal(text.indexOf(makeT()('search.empty')), -1, '有本地结果时不许显示「没有匹配」')
})

test('展开态：服务端禁用索引 + 本地也没命中时，显示「没有匹配」而不是「搜索失败」（v1.3.1）', async function (t) {
  installDocument()
  installStorage()
  const runtime = createRuntime()
  const sidebar = setupSidebar(runtime)
  const now = Date.now()
  // 部署默认 openAt: never：这不是故障，是「没开内容搜索」，本地已按标题查过。
  // 防的回归：把 SESSION_QUERY_SEARCH_DISABLED 当成真失败，每次搜不到都喊「搜索失败」。
  const wideProps = makeSearchProps(now, function () {
    return Promise.resolve({ ok: false, error: { code: 'SESSION_QUERY_SEARCH_DISABLED' } })
  })
  let tree = runtime.render(runtime.jsx(sidebar.component, wideProps))
  t.after(function () { runtime.dispose() })

  const searchButton = headSearchButton(runtime, tree)
  tree = runtime.act(function () { searchButton.props.onClick({}) })
  tree = await searchFor(runtime, tree, 'zzz-not-exist')

  const text = runtime.textContent(tree)
  assert.equal(runtime.byClass(tree, 'wsb-row').length, 0, '无命中时不应渲染工作区/session 行')
  assert.ok(text.indexOf(makeT()('search.empty')) !== -1, '禁用索引且本地无命中 → 显示「没有匹配的会话」')
  assert.equal(text.indexOf(makeT()('search.failed')), -1, '禁用索引不许渲染「搜索失败」')
})

test('展开态：远端成功时与本地结果按 sessionId 去重，并按 updatedAt 倒序（v1.3.1）', async function (t) {
  installDocument()
  installStorage()
  const runtime = createRuntime()
  const sidebar = setupSidebar(runtime)
  const now = Date.now()
  let calls = 0
  const wideProps = makeSearchProps(now, function () {
    calls += 1
    // d1 同时被本地与远端命中：只能出现一次。
    return Promise.resolve({ ok: true, value: { items: [{ sessionId: 'd1' }, { sessionId: 'r1' }], hasMore: false } })
  })
  let tree = runtime.render(runtime.jsx(sidebar.component, wideProps))
  t.after(function () { runtime.dispose() })

  const searchButton = headSearchButton(runtime, tree)
  tree = runtime.act(function () { searchButton.props.onClick({}) })
  tree = await searchFor(runtime, tree, 'Development')

  const rows = runtime.byClass(tree, 'wsb-row')
  assert.equal(rows.length, 2, '本地 d1 + 远端 d1/r1 去重后应为 2 行')
  assert.equal(calls, 1, '250ms 防抖只应发一次远端请求')
  const text = runtime.textContent(tree)
  assert.equal(text.split('Development 讨论').length - 1, 1, 'd1 只能出现一次（按 sessionId 去重）')
  assert.ok(text.indexOf('远端内容命中') !== -1, '远端独有命中必须出现')
  // updatedAt 倒序：r1（1 分钟前）排在 d1（60 分钟前）之前
  assert.ok(text.indexOf('远端内容命中') < text.indexOf('Development 讨论'), '合并结果必须按 updatedAt 倒序')
})

test('展开态：远端请求在途且本地无命中时显示载入中，不误报空/失败（v1.3.1）', async function (t) {
  installDocument()
  installStorage()
  const runtime = createRuntime()
  const sidebar = setupSidebar(runtime)
  const now = Date.now()
  // 永不落定的请求：远端状态停在 loading
  const wideProps = makeSearchProps(now, function () {
    return new Promise(function () {})
  })
  let tree = runtime.render(runtime.jsx(sidebar.component, wideProps))
  t.after(function () { runtime.dispose() })

  const searchButton = headSearchButton(runtime, tree)
  tree = runtime.act(function () { searchButton.props.onClick({}) })
  tree = await searchFor(runtime, tree, 'zzz-没有任何命中')

  const text = runtime.textContent(tree)
  assert.ok(text.indexOf(makeT()('loading')) !== -1, '远端在途且本地无命中时必须显示载入中')
  assert.equal(text.indexOf(makeT()('search.empty')), -1, '在途时不能误报「没有匹配」')
  assert.equal(text.indexOf(makeT()('search.failed')), -1, '在途时不能误报失败')
})

/**
 * 0.4.0 流式搜索 props：sessions 只有 searchStream（没有旧 search），
 * 用于验证新接口分支，以及不会误走旧 search。
 * @param {number} now - 当前时刻
 * @param {Function} searchStream - sessions.searchStream 的实现
 * @returns {object} 宽屏 props
 */
function makeStreamSearchProps(now, searchStream) {
  return makeWideProps({
    useSessions: function (selector) { return selector(makeSearchStore(now)) },
    useWorkspaces: function (selector) { return selector(makeSearchWorkspaces()) },
    sessions: { searchStream: searchStream },
  })
}

test('展开态：0.4.0 searchStream 多批 matches 累积、显式映射 sessionId 并与本地去重（v1.5.0）', async function (t) {
  installDocument()
  installStorage()
  const runtime = createRuntime()
  const sidebar = setupSidebar(runtime)
  const now = Date.now()
  const calls = []
  const wideProps = makeStreamSearchProps(now, function (request, signal) {
    calls.push({ request: request, signal: signal })
    return (async function* () {
      yield { type: 'matches', items: [{ sessionId: 'd1', title: '远端标题', field: 'content', snippet: 'x', highlights: [] }] }
      yield { type: 'matches', items: [{ sessionId: 'r1', field: 'content', snippet: 'y', highlights: [] }] }
      yield { type: 'done', hasMore: false, available: true, complete: true }
    })()
  })
  let tree = runtime.render(runtime.jsx(sidebar.component, wideProps))
  t.after(function () { runtime.dispose() })

  const searchButton = headSearchButton(runtime, tree)
  tree = runtime.act(function () { searchButton.props.onClick({}) })
  tree = await searchFor(runtime, tree, 'Development')

  assert.equal(calls.length, 1, '250ms 防抖只应发一次 searchStream')
  assert.deepEqual(calls[0].request, { query: 'Development' }, '请求只用 { query: trimmed }')
  assert.equal(calls[0].signal instanceof AbortSignal, true, '必须传 AbortSignal')
  const rows = runtime.byClass(tree, 'wsb-row')
  assert.equal(rows.length, 2, '本地 d1 + 远端 d1/r1 去重后应为 2 行')
  const text = runtime.textContent(tree)
  assert.equal(text.split('Development 讨论').length - 1, 1, 'd1 只能出现一次')
  assert.ok(text.indexOf('远端内容命中') !== -1, '远端独有命中必须出现')
  assert.ok(text.indexOf('远端内容命中') < text.indexOf('Development 讨论'), '合并结果必须按 updatedAt 倒序')
  assert.equal(text.indexOf(makeT()('search.failed')), -1, '成功时不能出现失败文案')
})

test('展开态：0.4.0 done.available=false 且本地无命中 → 「没有匹配」，不是「搜索失败」（v1.5.0）', async function (t) {
  installDocument()
  installStorage()
  const runtime = createRuntime()
  const sidebar = setupSidebar(runtime)
  const now = Date.now()
  const wideProps = makeStreamSearchProps(now, function () {
    return (async function* () {
      yield { type: 'done', hasMore: false, available: false, complete: false }
    })()
  })
  let tree = runtime.render(runtime.jsx(sidebar.component, wideProps))
  t.after(function () { runtime.dispose() })

  const searchButton = headSearchButton(runtime, tree)
  tree = runtime.act(function () { searchButton.props.onClick({}) })
  tree = await searchFor(runtime, tree, 'zzz-not-exist')

  const text = runtime.textContent(tree)
  assert.equal(runtime.byClass(tree, 'wsb-row').length, 0, '无命中时不应渲染会话行')
  assert.ok(text.indexOf(makeT()('search.empty')) !== -1, '部署无全文索引且本地无命中 → 显示「没有匹配的会话」')
  assert.equal(text.indexOf(makeT()('search.failed')), -1, 'available=false 不是失败，不许渲染「搜索失败」')
})

test('展开态：0.4.0 done.available=false 时仍显示本地命中，不报失败（v1.5.0）', async function (t) {
  installDocument()
  installStorage()
  const runtime = createRuntime()
  const sidebar = setupSidebar(runtime)
  const now = Date.now()
  const wideProps = makeStreamSearchProps(now, function () {
    return (async function* () {
      yield { type: 'done', hasMore: false, available: false, complete: false }
    })()
  })
  let tree = runtime.render(runtime.jsx(sidebar.component, wideProps))
  t.after(function () { runtime.dispose() })

  const searchButton = headSearchButton(runtime, tree)
  tree = runtime.act(function () { searchButton.props.onClick({}) })
  tree = await searchFor(runtime, tree, 'Development')

  const text = runtime.textContent(tree)
  assert.equal(runtime.byClass(tree, 'wsb-row').length, 1, '本地标题命中必须渲染出会话行')
  assert.ok(text.indexOf('Development 讨论') !== -1)
  assert.equal(text.indexOf(makeT()('search.failed')), -1, '不许渲染「搜索失败」')
  assert.equal(text.indexOf(makeT()('search.empty')), -1, '有本地结果时不许显示「没有匹配」')
})

test('展开态：0.4.0 searchStream 迭代失败时显示失败文案（v1.5.0）', async function (t) {
  installDocument()
  installStorage()
  const runtime = createRuntime()
  const sidebar = setupSidebar(runtime)
  const now = Date.now()
  const wideProps = makeStreamSearchProps(now, function () {
    return (async function* () {
      yield { type: 'matches', items: [] }
      throw new Error('stream failed')
    })()
  })
  let tree = runtime.render(runtime.jsx(sidebar.component, wideProps))
  t.after(function () { runtime.dispose() })

  const searchButton = headSearchButton(runtime, tree)
  tree = runtime.act(function () { searchButton.props.onClick({}) })
  tree = await searchFor(runtime, tree, '会失败的流式搜索')

  const text = runtime.textContent(tree)
  assert.ok(text.indexOf(makeT()('search.failed')) !== -1, '流式搜索失败必须显示失败文案')
  assert.equal(text.indexOf(makeT()('search.empty')), -1, '失败态不能误报成「没有匹配」')
})

// ---------------------------------------------------------------------------
// 第二层：侧栏「添加工作区」入口（v1.4.0）
//
// 背景：插件用 priority = -1 整体替换了出厂 WorkspaceBrowser，出厂的「添加工作区」
// 入口（区段头按钮 + 菜单项）随之消失。这里补回自绘入口：
// 区段头图标按钮 + 「全部工作区 ▾」菜单项 → 自绘目录浏览对话框（listDirectory /
// createDirectory）→ workspaces.create({ path }) 注册工作区。
// ---------------------------------------------------------------------------

/**
 * 等异步（listDirectory / createDirectory / workspaces.create）的 Promise 落定后重渲染。
 * @param {object} runtime - 极简运行时
 * @returns {Promise<object>} 重渲染后的树
 */
async function settle(runtime) {
  await new Promise(function (resolve) { setTimeout(resolve, 0) })
  return runtime.act(function () {})
}

/**
 * 在子树里按可见文本精确找按钮。
 * @param {object} runtime - 极简运行时
 * @param {object} tree - 渲染树
 * @param {string} text - 按钮文本
 * @returns {object|undefined} 按钮节点
 */
function buttonByText(runtime, tree, text) {
  return runtime.findAll(tree, function (node) {
    return node.tag === 'button' && runtime.textContent(node) === text
  })[0]
}

/**
 * 造一份「添加工作区」用的宽屏 props：
 * navigation 带 listDirectory / createDirectory 桩（记录调用参数），
 * workspaces.create 桩默认成功；可用 overrides 覆盖。
 * @param {object} [overrides] - 覆盖项
 * @returns {{ props: object, calls: object, listing: object }} 桩与 props
 */
function makeAddWorkspaceProps(overrides) {
  const listing = {
    path: '/home/leo',
    home: '/home/leo',
    crumbs: [
      { name: '/', path: '/', hidden: false },
      { name: 'leo', path: '/home/leo', hidden: false },
    ],
    entries: [
      { name: 'Projects', path: '/home/leo/Projects', hidden: false },
      { name: '.config', path: '/home/leo/.config', hidden: true },
    ],
    truncated: false,
  }
  const calls = { list: [], createDir: [], create: [] }
  const patch = {
    navigation: {
      openSession: function () {},
      startSession: function () {},
      listDirectory: function (path) {
        calls.list.push(path)
        return Promise.resolve(listing)
      },
      createDirectory: function (path, name) {
        calls.createDir.push([path, name])
        return Promise.resolve(path + '/' + name)
      },
    },
    workspaces: {
      create: function (input) {
        calls.create.push(input)
        return Promise.resolve({ workspaceId: 'w2', title: 'Projects', path: input.path })
      },
    },
  }
  if (overrides !== undefined) {
    for (const key of Object.keys(overrides)) patch[key] = overrides[key]
  }
  return { props: makeWideProps(patch), calls: calls, listing: listing }
}

/** 渲染宽屏并返回 { runtime, sidebar, tree, built }。 */
function mountAddWorkspace(t, overrides) {
  installDocument()
  installStorage()
  const runtime = createRuntime()
  const sidebar = setupSidebar(runtime)
  const built = makeAddWorkspaceProps(overrides)
  const tree = runtime.render(runtime.jsx(sidebar.component, built.props))
  t.after(function () { runtime.dispose() })
  return { runtime: runtime, sidebar: sidebar, tree: tree, built: built, listing: built.listing }
}

/** 点区段头的「添加工作区」按钮并等首轮 listDirectory 落定。 */
async function openAddDialog(runtime, tree) {
  const buttons = runtime.byLabel(tree, makeT()('action.addWorkspace'))
  assert.equal(buttons.length, 1, '区段头应有且只有一个「添加工作区」按钮')
  const opened = runtime.act(function () { buttons[0].props.onClick({}) })
  return settle(runtime).then(function (settled) { return settled })
}

test('注入契约：apply 拿到 workspaces 控制器并注入 slot（v1.4.0）', function () {
  const client = loadClient()
  const ctx = makeCtx()
  client.apply(ctx)
  for (const fn of ctx.effects) fn()
  assert.equal(client.inject.includes('workspaces'), true, 'inject 必须声明 workspaces 服务')
  const entry = ctx.registered.filter(function (r) { return r.options.name === 'sidebar.workspaces' })[0]
  const injected = entry.options.inject()
  assert.equal(typeof injected.workspaces.create, 'function', 'slot 必须拿到 workspaces.create')
})

test('展开态：区段头有「添加工作区」按钮，点开后出现对话框并调一次 listDirectory', async function (t) {
  const mounted = mountAddWorkspace(t)
  const runtime = mounted.runtime
  const t0 = makeT()
  const buttons = runtime.byLabel(mounted.tree, t0('action.addWorkspace'))
  assert.equal(buttons.length, 1, '区段头应有「添加工作区」按钮')
  assert.equal(buttons[0].props['aria-label'], t0('action.addWorkspace'))
  assert.equal(buttons[0].props.title, t0('action.addWorkspace'))

  const tree = await openAddDialog(runtime, mounted.tree)
  assert.equal(runtime.byClass(tree, 'wsb-add').length, 1, '点按钮应打开 .wsb-add 对话框')
  const dialog = runtime.byClass(tree, 'wsb-add')[0]
  assert.equal(dialog.tag, 'dialog')
  assert.equal(dialog.props.role, 'dialog')
  assert.equal(dialog.props['aria-modal'], 'true')
  assert.equal(dialog.props['aria-label'], t0('addWorkspace.title'))
  assert.equal(mounted.built.calls.list.length, 1, '打开对话框应调一次 listDirectory')
  assert.equal(mounted.built.calls.list[0], undefined, '首次打开不带 path（Host 家目录）')
  assert.ok(runtime.textContent(tree).indexOf('Projects') !== -1, '应渲染出桩返回的目录')
})

test('展开态：目录行按 path 再列一次；隐藏目录默认过滤，开关打开后显示', async function (t) {
  const mounted = mountAddWorkspace(t)
  const runtime = mounted.runtime
  let tree = await openAddDialog(runtime, mounted.tree)
  assert.ok(runtime.textContent(tree).indexOf('Projects') !== -1)
  assert.equal(runtime.textContent(tree).indexOf('.config'), -1, 'hidden 条目默认不显示')

  const toggle = buttonByText(runtime, tree, makeT()('addWorkspace.showHidden'))
  assert.notEqual(toggle, undefined, '底部应有「显示隐藏文件夹」开关')
  tree = runtime.act(function () { toggle.props.onClick({}) })
  assert.ok(runtime.textContent(tree).indexOf('.config') !== -1, '开关打开后应显示 hidden 条目')

  const row = runtime.findAll(tree, function (node) {
    return node.tag === 'button' && node.props.className === 'wsb-add-row' &&
      runtime.textContent(node).indexOf('Projects') !== -1
  })[0]
  assert.notEqual(row, undefined, '目录列表里应有 Projects 行')
  runtime.act(function () { row.props.onClick({}) })
  tree = await settle(runtime)
  assert.equal(mounted.built.calls.list.length, 2, '点目录行应再列一次')
  assert.equal(mounted.built.calls.list[1], '/home/leo/Projects', '参数必须是该行的 path')
})

test('展开态：点「打开」调 workspaces.create({ path })，成功后对话框关闭', async function (t) {
  const mounted = mountAddWorkspace(t)
  const runtime = mounted.runtime
  let tree = await openAddDialog(runtime, mounted.tree)
  const openButton = buttonByText(runtime, tree, makeT()('addWorkspace.open'))
  assert.notEqual(openButton, undefined, '底部应有「打开」按钮')
  runtime.act(function () { openButton.props.onClick({}) })
  tree = await settle(runtime)
  assert.equal(mounted.built.calls.create.length, 1)
  assert.deepEqual(mounted.built.calls.create[0], { path: mounted.listing.path }, '必须用当前 listing.path 注册')
  assert.equal(runtime.byClass(tree, 'wsb-add').length, 0, '创建成功后对话框必须关闭')
})

test('展开态：workspaces.create 失败时对话框仍在，错误行含 error.message', async function (t) {
  const failure = new Error('同名工作区已存在')
  const mounted = mountAddWorkspace(t, {
    workspaces: { create: function () { return Promise.reject(failure) } },
  })
  const runtime = mounted.runtime
  let tree = await openAddDialog(runtime, mounted.tree)
  const openButton = buttonByText(runtime, tree, makeT()('addWorkspace.open'))
  runtime.act(function () { openButton.props.onClick({}) })
  tree = await settle(runtime)
  assert.equal(runtime.byClass(tree, 'wsb-add').length, 1, '创建失败不能关闭对话框')
  assert.ok(
    runtime.textContent(tree).indexOf(makeT()('addWorkspace.failed', { message: failure.message })) !== -1,
    '错误行必须显示 addWorkspace.failed 模板 + error.message',
  )
})

test('展开态：取消与关闭（×）都能关掉对话框', async function (t) {
  const mounted = mountAddWorkspace(t)
  const runtime = mounted.runtime
  let tree = await openAddDialog(runtime, mounted.tree)

  const cancel = buttonByText(runtime, tree, makeT()('addWorkspace.cancel'))
  assert.notEqual(cancel, undefined, '底部应有「取消」按钮')
  tree = runtime.act(function () { cancel.props.onClick({}) })
  assert.equal(runtime.byClass(tree, 'wsb-add').length, 0, '取消后对话框必须消失')

  tree = await openAddDialog(runtime, tree)
  const close = runtime.byLabel(tree, makeT()('addWorkspace.close'))[0]
  assert.notEqual(close, undefined, '标题行应有关闭按钮')
  tree = runtime.act(function () { close.props.onClick({}) })
  assert.equal(runtime.byClass(tree, 'wsb-add').length, 0, '关闭按钮后对话框必须消失')
})

test('展开态：「全部工作区 ▾」菜单里有「添加工作区…」，点击先关菜单再开对话框', async function (t) {
  const mounted = mountAddWorkspace(t)
  const runtime = mounted.runtime
  const scope = runtime.byClass(mounted.tree, 'wsb-scope')[0]
  assert.notEqual(scope, undefined, '区段头应有范围下拉')
  let tree = runtime.act(function () { scope.props.onClick({}) })
  assert.ok(runtime.textContent(tree).indexOf(makeT()('menu.addWorkspace')) !== -1, '菜单里应有「添加工作区…」')

  const item = runtime.findAll(tree, function (node) {
    return typeof node.props.className === 'string' &&
      node.props.className.indexOf('wsb-menu-item') !== -1 &&
      runtime.textContent(node) === makeT()('menu.addWorkspace')
  })[0]
  assert.notEqual(item, undefined, '「添加工作区…」必须是可点的菜单项')
  runtime.act(function () { item.props.onClick({}) })
  tree = await settle(runtime)
  assert.equal(runtime.byClass(tree, 'wsb-menu').length, 0, '点添加项应先关菜单')
  assert.equal(runtime.byClass(tree, 'wsb-add').length, 1, '点添加项应打开对话框')
  assert.equal(mounted.built.calls.list.length, 1)
})

test('展开态：慢返回的旧 listDirectory 结果不覆盖新目录（竞态）', async function (t) {
  const slow = {
    path: '/home/leo/Projects',
    home: '/home/leo',
    crumbs: [{ name: 'Projects', path: '/home/leo/Projects', hidden: false }],
    entries: [{ name: 'in-projects', path: '/home/leo/Projects/in-projects', hidden: false }],
    truncated: false,
  }
  const fast = {
    path: '/home/leo/Documents',
    home: '/home/leo',
    crumbs: [{ name: 'Documents', path: '/home/leo/Documents', hidden: false }],
    entries: [{ name: 'in-documents', path: '/home/leo/Documents/in-documents', hidden: false }],
    truncated: false,
  }
  const initial = {
    path: '/home/leo',
    home: '/home/leo',
    crumbs: [{ name: 'leo', path: '/home/leo', hidden: false }],
    entries: [
      { name: 'Projects', path: '/home/leo/Projects', hidden: false },
      { name: 'Documents', path: '/home/leo/Documents', hidden: false },
    ],
    truncated: false,
  }
  const mounted = mountAddWorkspace(t, {
    navigation: {
      openSession: function () {},
      startSession: function () {},
      listDirectory: function (path) {
        if (path === '/home/leo/Projects') {
          return new Promise(function (resolve) { setTimeout(function () { resolve(slow) }, 30) })
        }
        if (path === '/home/leo/Documents') return Promise.resolve(fast)
        return Promise.resolve(initial)
      },
      createDirectory: function () { return Promise.resolve('') },
    },
  })
  const runtime = mounted.runtime
  let tree = await openAddDialog(runtime, mounted.tree)

  const rowOf = function (label) {
    return runtime.findAll(tree, function (node) {
      return node.tag === 'button' && node.props.className === 'wsb-add-row' &&
        runtime.textContent(node).indexOf(label) !== -1
    })[0]
  }
  const projectsRow = rowOf('Projects')
  const documentsRow = rowOf('Documents')
  assert.notEqual(projectsRow, undefined)
  assert.notEqual(documentsRow, undefined)
  // 先点慢的，再点快的：慢的那份迟到时必须被丢弃。
  runtime.act(function () { projectsRow.props.onClick({}) })
  runtime.act(function () { documentsRow.props.onClick({}) })
  await new Promise(function (resolve) { setTimeout(resolve, 80) })
  tree = runtime.act(function () {})

  const text = runtime.textContent(tree)
  assert.ok(text.indexOf('in-documents') !== -1, '新目录的结果必须生效')
  assert.equal(text.indexOf('in-projects'), -1, '慢返回的旧目录结果不能覆盖新目录')
})

test('展开态：空目录显示空态文案，truncated 显示截断提示', async function (t) {
  const makeNav = function (listing) {
    return {
      openSession: function () {},
      startSession: function () {},
      listDirectory: function () { return Promise.resolve(listing) },
      createDirectory: function () { return Promise.resolve('') },
    }
  }
  const emptyMounted = mountAddWorkspace(t, {
    navigation: makeNav({
      path: '/home/leo/empty', home: '/home/leo', crumbs: [], entries: [], truncated: false,
    }),
  })
  let tree = await openAddDialog(emptyMounted.runtime, emptyMounted.tree)
  assert.ok(
    emptyMounted.runtime.textContent(tree).indexOf(makeT()('addWorkspace.empty')) !== -1,
    '空目录必须显示 addWorkspace.empty',
  )

  const truncatedMounted = mountAddWorkspace(t, {
    navigation: makeNav({
      path: '/home/leo/big', home: '/home/leo',
      crumbs: [], entries: [{ name: 'a', path: '/home/leo/big/a', hidden: false }], truncated: true,
    }),
  })
  tree = await openAddDialog(truncatedMounted.runtime, truncatedMounted.tree)
  assert.ok(
    truncatedMounted.runtime.textContent(tree).indexOf(makeT()('addWorkspace.truncated')) !== -1,
    'truncated 必须显示 addWorkspace.truncated',
  )
})
