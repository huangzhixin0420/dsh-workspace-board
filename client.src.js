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

      // 纯逻辑层：直接内联（单文件插件无需打包器）。
      var model = require('./lib/model.js')
      var locales = require('./lib/locales.js')
      var styles = require('./lib/styles.js')
      var settings = require('./lib/settings.js')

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
