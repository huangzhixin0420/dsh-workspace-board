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
| 默认范围 | 全部 / 今天 / 7天 / 30天 / 更早 | 首次打开侧栏的时间范围 |
| 默认工作区 | 全部工作区 + 10 个工作区 | 首次打开侧栏的工作区 |
| 记住上次选择 | 开 / 关 | 开启时下次打开还原上次的时间范围与工作区 |

设置存在浏览器 `localStorage`（键 `dsh.workspace-board.settings.v1`）。
DSH 客户端没有公开的持久化 store API —— 出厂的 `defineStore({persist})`
在 ui-workspace 内部模块里，插件拿不到，所以自建。

**默认 vs 记住**：「记住上次选择」关闭时用「默认范围/默认工作区」；
开启且有过选择记录时用上次的选择（默认值只在没有记录时生效）。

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
node --test tests/*.test.js   # 33 项测试：逻辑层 + 挂载模拟 + 设置持久化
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

- 搜索：插件自己实现了（250ms 防抖，走 `sessions.search`）
- 新建会话：分组头的 `+` 与菜单里的 `+` 都调 `uiWorkspace.startSession(workspaceId)`
