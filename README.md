# dsh-workspace-board

DSH Web GUI 侧栏会话面板。接管出厂 `WorkspaceBrowser` 的位置（`sidebar.workspaces` 槽），
换成「按工作区分组的骨架视图 + 跨工作区时间线」。

## 解决的问题

出厂侧栏只有一种排序（最近活跃），看不到工作区归属。多工作区并行时，
找一条「某个工作区里的、进行中的、但不是刚开的那条」会话要反复上下翻页。
本插件把工作区变成第一层分组，同时保留跨工作区的全局时间线。

## 三种视图

| 视图 | 进入方式 | 结构 |
|---|---|---|
| 骨架（默认） | 打开时 / 菜单里选「全部工作区」 | 每个工作区一组：组内**全部**进行中/待回答 + 最近 N 条空闲（N 可配，默认 1）；有进行中的组排前面；**当前打开的会话必显**；不属于任何工作区的会话进「未分组」组 |
| 时间线 | 点区段头的计数 | 跨工作区单条列表，按「今天/昨天/本周/本月/更早」分段，42px 双行（标题 + 工作区·时间副行） |
| 单工作区 | 菜单里点某个工作区 / 点分组头 | 该工作区的全部会话，同样按时间分段 |

## 尺寸基线（照 DSH 出厂，280px 侧栏）

| 项 | 值 |
|---|---|
| 侧栏宽 | 280px（DSH 可拖 264–420，折叠 56） |
| 区段头高 | 36px |
| 会话行高 | 32px（骨架）/ 42px（时间线） |
| 标题 | 14px/20px（骨架）、13.5px/17px（时间线） |
| 时间 | 10px/16px，右对齐，最小宽 42px |
| 分组头高 | 30px，组间距 12px |

## 状态图标

| 状态 | 形状 | 动效 |
|---|---|---|
| 进行中 | 外环 11px/1.2px 边（透明度 38%）+ 内实心点 4.5px | 外环呼吸 28%↔55%，1.8s |
| 待回答 | 实心 7px + 4px 柔光（橙 55%） | 柔光脉冲 45%↔60%，2.2s |
| 空闲 | 实心 6px，透明度 70% | 无 |

`prefers-reduced-motion: reduce` 时全部停。

**工作区不做颜色编码**：只用灰色文件夹图标 + 文字。颜色只承载状态（蓝=进行中、橙=待回答）。

## 设置面板

区段头右侧（搜索图标左边）的齿轮按钮，弹出 4 行设置：

| 设置 | 可选值 | 作用 |
|---|---|---|
| 每组保留 | 0 / 1 / 2 / 3 / 5 / 8 | 骨架视图里每个工作区除活跃会话外保留几条不活跃会话（0 = 只显示活跃的） |
| 默认范围 | 全部 / 今天 / 本周 / 本月 / 更早 | 首次打开侧栏的时间范围 |
| 默认工作区 | 全部工作区 + 10 个工作区 | 首次打开侧栏的工作区 |
| 记住上次选择 | 开 / 关 | 开启时下次打开还原上次的时间范围与工作区 |

设置存在浏览器 `localStorage`（键 `dsh.workspace-board.settings.v1`）。
DSH 客户端没有公开的持久化 store API —— 出厂的 `defineStore({persist})`
在 ui-workspace 内部模块里，插件拿不到，所以自建。

**默认 vs 记住**：「记住上次选择」关闭时用「默认范围/默认工作区」；
开启且有过选择记录时用上次的选择（默认值只在没有记录时生效）。

## 三种列表视图的排版规则

侧栏有三个视图，排版规则**刻意不同**，不要当成不一致：

| 视图 | 进入方式 | 行结构 | 行高 | 副行内容 |
|---|---|---|---|---|
| 骨架视图（默认） | 打开侧栏 | 文件夹分组 + 单行会话 | 32px | 无（时间戳在标题同行右端） |
| 单工作区视图 | 点分组头 / 菜单选某个工作区 | 时间分段 + 单行会话 | 32px | 无（时间戳在标题同行右端） |
| 跨工作区时间线 | 点区段头的计数 | 时间分段 + 双行会话 | 42px | 工作区名 + 时间 |

**单工作区视图为什么也是单行**（2026-11-26 Leo 拍板方案 B）：
这个视图里全是同一个工作区的会话，副行只剩一个时间戳 —— 双行既浪费空间，
又让时间戳孤零零落在第二行右下，与骨架视图割裂。改成单行后，
两个视图的行高、标题起点、字号、圆点位置、时间戳位置**五项指标完全一致**。

**跨工作区时间线为什么保持双行**：那里的副行带工作区名，是真信息（跨组列表，
不说工作区名不知道每条属于谁）。未归属任何工作区的会话，副行显式显示「未分组」，
不留空 —— 否则会出现「两行高度、副行只有时间戳」的空洞行。

## 新建会话入口（三处）

| 位置 | 形态 | 落点 |
|---|---|---|
| 骨架视图 · 分组头 `+` | 图标按钮，**触屏常显**、桌面 hover 才显示 | 该分组的工作区 |
| 单工作区视图 · 区段头 | 图标按钮，在设置齿轮左侧 | 当前 scope 工作区 |
| 主界面标题栏 | 图标按钮，在侧栏开关右侧 | 当前打开会话所在的工作区 |

前两处走 `uiWorkspace.startSession(workspaceId)`，落点明确。

**标题栏按钮不跟随侧栏 scope** —— `startSession` 的落点语义是
`workspaceId ?? currentWorkspaceId ?? recent`（当前会话所在工作区 → 最近工作区）。
网页端拿不到「侧栏当前 scope」（那是出厂浏览器内部的 viewStore，插件够不着），
所以这一处不去假装能跟随 scope。

**为什么标题栏要 `margin-left: 28px`**：web 端的侧栏开关绝对定位在 `left:12px`、
宽 28（x=12..40），而 `conversation.header.leading` 槽位从 x=20 起 —— 不让位就压住开关。
让开后新按钮落在 x=48..76，与开关间隙 8px。

**分组头的「+」为什么常显且没有 hover 反馈**：`+` 原本是 hover-only
（`.wsb-group-head:hover` 才 `opacity:1`）。触屏没有 hover，按钮 `opacity:0` ——
在 DOM 里、能点到，但用户看不见，等于没有。
后来干脆统一：桌面端与触屏都常显，按钮自身也不再叠 hover 底色 ——
十行分组各挂一个灰「+」已经够密，再叠一层变化只会更吵（2026-11-26 Leo 拍板）。

**哪些元素不做 hover 反馈**（2026-11-26 Leo 拍板，两轮补齐）：

| 元素 | hover |
|---|---|
| 分组头的「+」 | 无（且常显） |
| 分组头整行底色 | 无 |
| scope 下拉菜单里的「+」 | 无 |
| 主界面标题栏 / 单工作区区段头的新建按钮 | 无 |
| 会话行、scope 下拉菜单项、设置面板按钮、区段头计数与下拉 | **保留** |

会话行与菜单项的 hover 是「这是可点的东西」的常规提示，删了会降低可发现性；
而工作区/新建入口这一组已经常显且形态统一，再叠悬停反应只会更碎。

## 添加工作区入口（v1.4.0）

接管 `WorkspaceBrowser` 后，出厂的「添加工作区」入口（区段头按钮 + 菜单项）跟着消失，
这里补回两处：

| 位置 | 形态 | 行为 |
|---|---|---|
| 区段头 | 图标按钮（设置齿轮左侧） | 打开添加工作区对话框 |
| 「全部工作区 ▾」菜单 | 「工作区」组列表末尾的「添加工作区…」 | 先关菜单，再打开对话框 |

对话框自绘目录浏览（**不用** `navigation.pickDirectory()` —— 它要 Host 的 native
chooser 能力，web 端不保证可用）：`listDirectory()` 无参从 Host 家目录起步，
面包屑/目录行逐级下钻，`createDirectory` 新建子目录，`hidden` 条目默认过滤。
「打开」调 `workspaces.create({ path })`，成功后关闭（侧栏列表由 root hook 自行刷新）。

- 宽 420px、最大高 70vh、行高 28px、字号 12.5px；颜色全部走现有 `--dsw-*` token。
- 竞态：自增序号丢弃慢返回的旧 `listDirectory` 结果。
- 对话框用原生 `<dialog>` + `showModal()` 进 top layer：侧栏的 `.scrollRegion`
  带 `container-type: size`（布局包含），普通 `position: fixed` 会被它当成包含块、
  再被侧栏宽度裁掉，420px 的浮层只有 top layer 能真居中。
- 快捷键 ⌥⌘O 仍不可用（出厂 `workspace.add` 写的是浏览器内部 viewStore）。

## 搜索

搜索框是**两路合并**，与 DSH 出厂侧栏搜索的口径一致（`rows/WorkspaceBrowser.tsx` 的
`deriveSearchResults`）：

| 路 | 数据源 | 生效时机 |
|---|---|---|
| 本地元数据 | `model.searchLocal`：会话标题 + 所属工作区名，大小写不敏感，排除归档与 subagent 会话 | 输入即生效（无网络、不受防抖影响） |
| 服务端内容 | `props.sessions.searchStream`（DSH 0.4.0+，异步迭代器）/ 回退 `props.sessions.search`（0.3.x） | 索引可用时（250ms 防抖，可 abort） |

两路按 sessionId 去重（本地优先），合并后按 `updatedAt` 倒序，渲染行数与 SDK 的
`searchResultLimit`（缺省 50）对齐。服务端索引被部署关掉（0.3.x 的
`SESSION_QUERY_SEARCH_DISABLED` 或 0.4.0 的 `done.available === false`，默认
`openAt: never`）、报错或超时时，只显示本地结果、**不报「搜索失败」**；
只有本地也为空且远端确实失败时才提示失败。

## 安装

```bash
cd ~/.dsh/profiles/web
# package.json 的 dependencies 与 dsh.profile.bundles 各加一条：
#   "dsh-workspace-board": "link:/Users/leo/Development/dsh-workspace-board"
dsh plugin --profile web install
# 客户端 boot graph 在进程启动时组合，必须重启 dsh web
```

回滚（生产）：

```bash
cd ~/.dsh/profiles/web
# 从 package.json 的 dependencies 与 dsh.profile.bundles 里删掉 dsh-workspace-board
dsh plugin --profile web install
# 重启 dsh web —— 出厂 WorkspaceBrowser 自动回位
```

## 隔离验证环境

开发期**不要在生产 profile 上验证**。本插件的隔离 profile：

```bash
~/.dsh/profiles/wsb-lab-web      # 端口 3099，profile 名 wsb-lab-web
dsh-unified wsb-lab-web --port 3099 --no-open
```

隔离 profile 的 `package.json` 只挂这一个插件 + base + web-app。验证完再挂生产。

## 开发

```bash
node --test tests/*.test.js   # 87 项测试：逻辑层 + 挂载模拟 + 设置持久化 + 槽位注册
node build.mjs                # 从 client.src.js + lib/ 生成单文件 client.js
```

**为什么需要构建**：DSH 客户端的 `require` 是模块表解析（seed 表 + 已物化模块 + 已注册 factory），
相对路径 `'./lib/x.js'` 不在其中会直接抛错
（`dsh-client-modules/src/client/system.ts:327-337`）。所以客户端产物必须自包含。
`lib/` 下是真源，单元测试直接跑真源。

## 关键实现约束

1. **priority = -1**：`sidebar.workspaces` 是 single 槽，条目按 priority 升序、数值最小者渲染
   （`ui-slots/src/index.ts:1275/1356` + `ui-renderer/src/client/scoped-slots.tsx:1439`）。
   出厂 `WorkspaceBrowser` 未传 priority，缺省 0。同 priority 再注册会抛错，所以必须 −1。
2. **不声明 children**：出厂条目已声明那 5 个子槽（`sidebar.workspaces.directoryFlow` 等），
   重复声明会让 ui-workspace 的 register 抛错并拖垮整个 boot（`ui-slots/src/index.ts:1318`）。
   代价是拿不到那些子槽的 `renderSlot` 权限。
3. **右键菜单不丢**：出厂的菜单贡献注册在 `ctx.contextMenus` 上（插件级，与谁渲染行无关），
   本插件在行上调用 `useContextMenu().getTriggerProps` 即可复用置顶/重命名/分叉/归档/复制 ID。
4. **导航走服务**：打开会话、新建会话、归档、置顶全部走 `ctx.get('uiWorkspace')`，不重写。

## 已知取舍

接管后失去（出厂能力仍在服务层，但 UI 入口没了）：

- 会话行的悬停置顶/归档按钮（插件不声明那两个子槽，出厂注册变成孤儿条目）
- 定时任务在会话行上的标记（`ui-schedule` 占用 `sidebar.session.row.leading`）
- 工作区重命名/删除对话框、会话重命名入口、拖拽排序、折叠态 rail 的搜索/添加图标
- 快捷键 `session.search` / `workspace.add`（它们写的是出厂浏览器内部的 viewStore）

替代方案：

- 搜索：插件自己实现了。本地按「会话标题 + 所属工作区名」立即匹配，再与服务端内容搜索按
  sessionId 合并去重、统一按 `updatedAt` 倒序；服务端禁用索引时只显示本地结果，不报错（详见「搜索」一节）。
  服务端搜索同时兼容 DSH 0.3.x 的 `sessions.search` 与 0.4.0+ 的 `sessions.searchStream`
- 新建会话：分组头的 `+`、菜单里的 `+`、单工作区区段头、主界面标题栏，
  全部调 `uiWorkspace.startSession(workspaceId)`

另补一处出厂能力缺位：网页端主界面标题栏本就没有新建会话按钮
（出厂 `HeaderLeadingControls` 的按钮带 `desktop &&` 门禁，而 `desktop` 判据是
`<html data-platform>` —— 该属性只有 Electron 桌面端才打，纯网页恒 `false`）。
本插件注册 `conversation.header.leading`（single / root，出厂只声明不用、
实测 DOM 存在但 0 子节点、无人占用）补上这个入口。
