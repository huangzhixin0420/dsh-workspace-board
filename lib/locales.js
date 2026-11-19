/**
 * 客户端字典。类型化注册强制 zh 与 en 两门基线语（LOCALE_IDS = ['zh','en']）。
 * 键集以 zh 为真源。
 */

/** 简体中文词典（键集真源）。 */
export const zh = {
  'section.sessions': '会话',
  'scope.all': '全部工作区',
  'scope.count': '{n} 个会话',
  'menu.range': '时间范围',
  'menu.workspaces': '工作区',
  'menu.all': '全部工作区',
  'range.all': '全部',
  'range.today': '今天',
  'range.week': '7天',
  'range.month': '30天',
  'range.older': '更早',
  'group.count': '{n}',
  'group.active': '{n} · {total}',
  'action.newSession': '在该工作区新建会话',
  'action.openMenu': '工作区与时间范围',
  'action.search': '搜索会话',
  'empty.title': '还没有会话',
  'empty.hint': '在工作区里开一个，会立刻出现在这条时间线上',
  'empty.button': '新建会话',
  'loading': '正在读取会话…',
  'search.empty': '没有匹配的会话',
  'state.running': '进行中',
  'state.pending': '等你处理',
  'state.idle': '空闲',
}

/** 英文词典。 */
export const en = {
  'section.sessions': 'Sessions',
  'scope.all': 'All workspaces',
  'scope.count': '{n} sessions',
  'menu.range': 'Time range',
  'menu.workspaces': 'Workspaces',
  'menu.all': 'All workspaces',
  'range.all': 'All',
  'range.today': 'Today',
  'range.week': '7d',
  'range.month': '30d',
  'range.older': 'Older',
  'group.count': '{n}',
  'group.active': '{n} · {total}',
  'action.newSession': 'New session in this workspace',
  'action.openMenu': 'Workspaces and time range',
  'action.search': 'Search sessions',
  'empty.title': 'No sessions yet',
  'empty.hint': 'Start one in a workspace and it lands on this timeline',
  'empty.button': 'New session',
  'loading': 'Loading sessions…',
  'search.empty': 'No matching session',
  'state.running': 'Running',
  'state.pending': 'Needs you',
  'state.idle': 'Idle',
}

/** 字典命名空间。 */
export const NS = 'workspaceBoard'
