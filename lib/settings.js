/**
 * 设置与持久化：纯逻辑层，不碰 DOM。
 *
 * 持久化载体是浏览器 localStorage（键 dsh.workspace-board.settings.v1）。
 * DSH 客户端没有公开的持久化 store API（出厂的 defineStore({persist})
 * 在 ui-workspace 内部模块里，插件拿不到），所以插件自建一份。
 *
 * 设置项：
 * - idleKeep：全局保留多少条「不活跃会话」（骨架视图里每组除活跃会话外还留几条）
 * - defaultRange：首次打开侧栏的默认时间范围
 * - defaultScope：首次打开侧栏的默认工作区（null = 全部工作区）
 * - remember：是否记住上一次选择（范围 + 工作区）
 * - lastRange / lastScope：记住的上次选择
 */
/**
 * 合法的��间范围键。
 * 不能从 model.js import —— build.mjs 把每个 lib 模块内联成独立 IIFE，
 * 跨模块的 import 会被转成裸标识符，引用不到另一个 IIFE 内的变量。
 * 这里独立维护一份，与 model.TIME_RANGES_ORDER 保持一致。
 */
const TIME_RANGES_ORDER = ['all', 'today', 'week', 'month', 'older']

/** localStorage 键。 */
export const STORAGE_KEY = 'dsh.workspace-board.settings.v1'

/** 保留条数的允许范围。0 = 不保留任何不活跃会话（只显示活跃的）。 */
export const IDLE_KEEP_MIN = 0
export const IDLE_KEEP_MAX = 20

/** 工作区 ID（scope）允许的最大长度。 */
const SCOPE_MAX_LENGTH = 200

/**
 * 校验并规范化工作区 ID：只接受 null，或 trim 后非空且长度不超过 200 的字符串。
 * 语义非法的值一律丢弃，回落 null（即「全部工作区」）。
 * @param {unknown} value - 原始值
 * @returns {string|null} 合法的工作区 ID 或 null
 */
function sanitizeScope(value) {
  if (value === null) return null
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (trimmed === '' || trimmed.length > SCOPE_MAX_LENGTH) return null
  return trimmed
}

/** 默认设置。 */
export const DEFAULT_SETTINGS = {
  idleKeep: 1,
  defaultRange: 'all',
  defaultScope: null,
  remember: true,
  lastRange: null,
  lastScope: null,
}

/**
 * 校验并清洗设置对象，非法值回退到默认。
 * @param {unknown} raw - 原始对象
 * @returns {object} 合法的设置对象
 */
export function sanitize(raw) {
  const d = DEFAULT_SETTINGS
  const out = { ...d }
  if (raw === null || typeof raw !== 'object') return out

  if (typeof raw.idleKeep === 'number' && Number.isFinite(raw.idleKeep)) {
    out.idleKeep = Math.min(IDLE_KEEP_MAX, Math.max(IDLE_KEEP_MIN, Math.round(raw.idleKeep)))
  }
  if (typeof raw.defaultRange === 'string' && TIME_RANGES_ORDER.includes(raw.defaultRange)) {
    out.defaultRange = raw.defaultRange
  }
  if (raw.defaultScope === null || typeof raw.defaultScope === 'string') {
    out.defaultScope = sanitizeScope(raw.defaultScope)
  }
  if (typeof raw.remember === 'boolean') out.remember = raw.remember
  if (raw.lastRange === null || (typeof raw.lastRange === 'string' && TIME_RANGES_ORDER.includes(raw.lastRange))) {
    out.lastRange = raw.lastRange
  }
  if (raw.lastScope === null || typeof raw.lastScope === 'string') {
    // 与 defaultScope 同一条口径：空白串、超长串一律回落 null（全部工作区）。
    out.lastScope = sanitizeScope(raw.lastScope)
  }
  return out
}

/**
 * 从存储读设置；读不到或解析失败时返回默认设置。
 * @param {Storage|null} storage - 存储载体（浏览器 localStorage）
 * @returns {object} 设置对象
 */
export function readSettings(storage) {
  if (!storage) return { ...DEFAULT_SETTINGS }
  try {
    const raw = storage.getItem(STORAGE_KEY)
    if (raw === null || raw === undefined) return { ...DEFAULT_SETTINGS }
    return sanitize(JSON.parse(raw))
  } catch {
    // 存储不可用（隐私模式、配额满）或内容损坏：退回默认值，不抛错。
    return { ...DEFAULT_SETTINGS }
  }
}

/**
 * 写设置；失败不抛错（存储不可用时功能降级为不持久化）。
 * @param {Storage|null} storage - 存储载体
 * @param {object} settings - 设置对象
 * @returns {boolean} 是否写入成功
 */
export function writeSettings(storage, settings) {
  if (!storage) return false
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(sanitize(settings)))
    return true
  } catch {
    return false
  }
}

/**
 * 计算侧栏初次打开时的范围与工作区。
 * 记住开启且有上次记录 → 用上次；否则用默认值。
 * @param {object} settings - 设置对象
 * @returns {{ range: string, scopeId: string|null }} 初始范围与工作区
 */
export function initialScope(settings) {
  const s = sanitize(settings)
  if (s.remember && s.lastRange !== null) {
    return { range: s.lastRange, scopeId: s.lastScope }
  }
  return { range: s.defaultRange, scopeId: s.defaultScope }
}

/**
 * 记录一次范围/工作区选择（供下次打开时还原）。
 * @param {object} settings - 设置对象
 * @param {string} range - 选中的时间范围
 * @param {string|null} scopeId - 选中的工作区（null = 全部）
 * @returns {object} 更新后的设置对象
 */
export function rememberSelection(settings, range, scopeId) {
  const s = sanitize(settings)
  s.lastRange = range
  // 记住的选择同样要过 scope 语义校验，非法值回落「全部工作区」。
  s.lastScope = sanitizeScope(scopeId)
  return s
}
