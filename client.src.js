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
      // 「新建会话」图标：出厂 ui-workspace 的工作区行用它，语义与本插件一致。
      // 注意：侧栏顶部那个「⊕ 新会话」按钮用的是品牌 Logo，不是图标 —— 别从那儿克隆。
      var IconNewChatOutlineRegular = primitives.IconNewChatOutlineRegular

      // 纯逻辑层：直接内联（单文件插件无需打包器）。
      var model = require('./lib/model.js')
      var locales = require('./lib/locales.js')
      var styles = require('./lib/styles.js')
      var settings = require('./lib/settings.js')

      var SESSION_STATE = model.SESSION_STATE

      /**
       * 折叠态（rail）只渲染一个搜索按钮：56px 宽塞不下列表。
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
              onClick: function () { props.requestSearch() },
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
      function SessionRow(props) {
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
       * 主视图组件：注册进 sidebar.workspaces。
       * @param {object} props - slot 组合 props
       * @returns {object} React 节点
       */
      function WorkspaceBoard(props) {
        styles.installStyles(document)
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
        var initial = settings.initialScope(cfg)
        var viewState = useState('skeleton')
        var view = viewState[0]
        var setView = viewState[1]
        var rangeState = useState(initial.range)
        var timeRange = rangeState[0]
        var setTimeRange = rangeState[1]
        var scopeState = useState(initial.scopeId)
        var scopeId = scopeState[0]
        var setScopeId = scopeState[1]
        var menuState = useState(false)
        var menuOpen = menuState[0]
        var setMenuOpen = menuState[1]
        var menuRef = useRef(null)
        var searchState = useState(false)
        var searchOpen = searchState[0]
        var setSearchOpen = searchState[1]
        var queryState = useState('')
        var query = queryState[0]
        var setQuery = queryState[1]
        var resultsState = useState(null)
        var results = resultsState[0]
        var setResults = resultsState[1]
        var searchInputRef = useRef(null)
        var searchAbortRef = useRef(null)
        // 区段头的搜索按钮用这个开关展开搜索框（不走 inject：inject 的工厂在
        // 组件作用域外，拿不到组件内的 state setter）。
        var searchToggleState = useState(false)
        var searchToggle = searchToggleState[0]
        var setSearchToggle = searchToggleState[1]
        // 设置面板
        var panelState = useState(false)
        var panelOpen = panelState[0]
        var setPanelOpen = panelState[1]
        var panelRef = useRef(null)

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

        // useContextMenu 是 hook：必须在组件顶层调用一次，把 getTriggerProps 传下去。
        var getTriggerProps = props.useContextMenu().getTriggerProps
        var list = props.useSessions(function (state) { return state })
        var statuses = props.useSessionStatus(function (state) { return state })
        var workspaceSnapshot = props.useWorkspaces(function (state) { return state })
        var panelInfo = props.usePanelInfo(function (info) { return info })
        var now = Date.now()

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
          })
        }, [sessions, workspaces, statusFacts, workspaceSnapshot.archivedSessionIds, timeRange, now])

        // 当前打开的会话：主视图保留的那个。必须先于 groups 求值，
        // 因为骨架视图要靠它把当前会话补进列表。
        var currentId = useMemo(function () {
          if (panelInfo.activePanelId !== null) return undefined
          for (var id in list.byId) {
            if ((list.byId[id].retainedBy.mainView ?? 0) > 0) return id
          }
          return undefined
        }, [list, panelInfo])

        var groups = useMemo(function () {
          return model.deriveSkeleton(workspaces, projected.byWorkspace, currentId, projected.ungrouped, cfg.idleKeep)
        }, [workspaces, projected, currentId, cfg.idleKeep])

        var segments = useMemo(function () {
          var rows = scopeId === null
            ? projected.rows
            : projected.rows.filter(function (r) { return r.workspaceId === scopeId })
          return model.deriveTimeline(rows)
        }, [projected, scopeId])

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

        // 搜索：250ms 防抖，超过一次的结果被新的查询取代
        useEffect(function () {
          if (!searchOpen && !searchToggle) return undefined
          var timer = setTimeout(function () {
            var trimmed = query.trim()
            if (trimmed === '') {
              setResults(null)
              return
            }
            if (searchAbortRef.current !== null) searchAbortRef.current.abort()
            var abort = new AbortController()
            searchAbortRef.current = abort
            props.sessions.search(trimmed, abort.signal).then(function (result) {
              if (abort.signal.aborted) return
              if (!result.ok) { setResults({ items: [], hasMore: false, failed: true }); return }
              setResults({ items: result.value.items, hasMore: result.value.hasMore, failed: false })
            }).catch(function () {
              if (abort.signal.aborted) return
              setResults({ items: [], hasMore: false, failed: true })
            })
          }, 250)
          return function () { clearTimeout(timer) }
        }, [query, searchOpen, searchToggle, props.sessions])

        // 打开搜索时聚焦输入框
        useEffect(function () {
          if (!searchOpen && !searchToggle) return
          if (searchInputRef.current !== null) searchInputRef.current.focus()
        }, [searchOpen, searchToggle])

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

        if (!props.wide) {
          return jsx(RailView, { t: t, requestSearch: props.requestSearch })
        }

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
              onClick: function () { setScopeId(ws.id); setView('timeline'); setMenuOpen(false); persistSelection(timeRange, ws.id) },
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
                onClick: function () { setScopeId(null); setView('skeleton'); setMenuOpen(false); persistSelection(timeRange, null) },
                children: [
                  jsx('span', { key: 'ico', className: 'wsb-menu-ico' }),
                  jsx('span', { key: 'name', className: 'wsb-menu-name', children: t('menu.all') }),
                  jsx('span', { key: 'n', className: 'wsb-menu-n', children: String(rangeCounts.all) }),
                ],
              }),
              wsItems,
            ],
          })
        }

        var body = null
        if (view === 'skeleton' && scopeId === null) {
          body = groups.map(function (group) {
            return jsxs('div', { key: group.id, className: 'wsb-group', children: [
              jsx(GroupHead, {
                key: 'head',
                group: group,
                t: t,
                onOpen: function (id) { setScopeId(id); setView('timeline') },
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

        var empty = body.length === 0
        if (empty) {
          body = jsxs('div', { className: 'wsb-empty', children: [
            jsx('div', { key: 't', className: 'wsb-empty-title', children: t('empty.title') }),
            jsx('div', { key: 'h', className: 'wsb-empty-hint', children: t('empty.hint') }),
            jsx('button', {
              key: 'b',
              className: 'wsb-empty-btn',
              onClick: function () {
                var first = workspaces[0]
                if (first !== undefined) startSession(first.id)
              },
              children: t('empty.button'),
            }),
          ] })
        }

        var searchBar = null
        if (searchToggle || searchOpen) {
          searchBar = jsxs('div', { className: 'wsb-search', children: [
            jsx(IconSearchOutlineRegular, { key: 'i', size: 12 }),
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
                setQuery('')
                setSearchOpen(false)
              },
            }),
            jsx('button', {
              key: 'close',
              className: 'wsb-icon-btn',
              'aria-label': t('action.search'),
              onClick: function () { setQuery(''); setSearchOpen(false) },
              children: jsx(IconSearchOutlineRegular, { size: 11 }),
            }),
          ] })
        }

        var listContent = body
        if ((searchToggle || searchOpen) && results !== null) {
          listContent = results.items.length === 0
            ? jsx('div', { className: 'wsb-empty', children: jsx('div', { className: 'wsb-empty-title', children: t('search.empty') }) })
            : results.items.map(function (item) {
                var meta = list.byId[item.sessionId]
                var title = meta !== undefined && meta.title ? meta.title : item.sessionId
                // 搜索结果不在时间范围过滤里，不能从 projected.rows 反查工作区
                // （那批已按 timeRange 裁过）。直接用 workspaces 的 sessionIds 映射。
                var owner = model.resolveWorkspace(workspaces, item.sessionId)
                return jsx(SessionRow, {
                  key: item.sessionId,
                  row: {
                    id: item.sessionId,
                    title: title,
                    updatedAt: meta !== undefined ? meta.updatedAt : now,
                    state: SESSION_STATE.IDLE,
                    workspaceId: owner.id,
                    workspaceTitle: owner.title,
                    time: meta !== undefined ? meta.time : '',
                  },
                  twoLine: true,
                  showWorkspace: true,
                  current: false,
                  open: open,
                  getTriggerProps: getTriggerProps,
                  t: t,
                })
              })
        }

        return jsxs('div', { className: 'wsb-root', children: [
          jsxs('div', { className: 'wsb-head', children: [
            jsx('span', { key: 'label', className: 'wsb-head-label', children: t('section.sessions') }),
            jsx('button', {
              key: 'count',
              className: 'wsb-head-count',
              title: t('scope.count', { n: visibleCount }),
              onClick: function () { setScopeId(null); setView('timeline') },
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
              onClick: function () { setSearchToggle(function (v) { return !v }) },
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
      exports.inject = ['slots', 'locale', 'shortcuts', 'sessions', 'uiWorkspace']
      return module.exports
    },
  })
})()
