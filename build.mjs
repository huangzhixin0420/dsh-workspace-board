/**
 * 构建脚本：把 lib/ 下的三个模块内联进 client.src.js，产出单文件 client.js。
 *
 * 为什么必须构建：DSH 客户端的 require 是模块表解析（seed 表 + 已物化模块 +
 * 已注册 factory），相对路径 './lib/x.js' 不在其中会直接抛错
 * （dsh-client-modules/src/client/system.ts:327-337）。所以客户端产物必须自包含。
 *
 * 单元测试直接跑 lib/model.js（真源），无需构建。
 *
 * 构建期防线（任何一条命中都非零退出，不产出半成品）：
 * 1. 导出名收集覆盖 async function / function* / class / const|let|var / export { a, b as c }
 * 2. 拒绝 export default（内联工厂只承载具名导出）
 * 3. 转换后仍残留行首 import 时报错，并指出文件名与源文件行号
 * 4. 内联锚点必须恰好出现一次
 * 5. replace 走函数形式，避免替换串里的 $& / $' 被展开
 * 6. 成功后打印产物字节数与 sha256（相同输入两次构建字节一致）
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(fileURLToPath(import.meta.url))
const read = function (p) {
  return readFileSync(join(root, p), 'utf8')
}

/** 构建失败：打印可读错误并以非零码退出。 */
function fail(message) {
  console.error('build: ' + message)
  process.exit(1)
}

/** 允许内联清理的具名 import（可能跨行；行首无缩进）。 */
const IMPORT_CLEAN_RE = /^import\s+\{[^}]*\}\s+from\s+'[^']*'\n?/gm
/** 允许内联清理的 export { … } 列表（可能跨行）。 */
const EXPORT_LIST_RE = /^export\s*\{[^}]*\}\n?/gm
/** 转换后仍出现行首 import 即视为失败。 */
const IMPORT_LEFTOVER_RE = /^\s*import\b/m

/**
 * 收集导出名：exportName -> localName。
 * 覆盖 export [async] function[*] / export class / export const|let|var / export { a, b as c }。
 * @param {string} path - 模块相对路径（仅用于报错）
 * @param {string} source - 模块源码
 * @returns {Map<string, string>} 导出名到局部名的映射
 */
function collectExports(path, source) {
  const exported = new Map()
  function add(name) {
    if (!exported.has(name)) exported.set(name, name)
  }
  // export async function* foo / export function* foo / export async function foo / export function foo
  for (const m of source.matchAll(/^export\s+(?:async\s+)?function\s*\*?\s*([A-Za-z0-9_$]+)/gm)) add(m[1])
  // export class Foo
  for (const m of source.matchAll(/^export\s+class\s+([A-Za-z0-9_$]+)/gm)) add(m[1])
  // export const|let|var NAME
  for (const m of source.matchAll(/^export\s+(?:const|let|var)\s+([A-Za-z0-9_$]+)/gm)) add(m[1])
  // export { a, b as c }
  for (const m of source.matchAll(/^export\s*\{([^}]*)\}/gm)) {
    for (const part of m[1].split(',')) {
      const piece = part.trim()
      if (piece === '') continue
      const as = piece.split(/\s+as\s+/)
      const local = as[0].trim()
      const name = as.length > 1 ? as[1].trim() : local
      if (local === '' || name === '') continue
      if (name === 'default') fail(path + '：不支持 export { … as default }（内联工厂只承载具名导出）')
      exported.set(name, local)
    }
  }
  return exported
}

/**
 * 收集被清理正则删除的整行区间（1 起，闭区间）。
 * @param {string} source - 模块源码
 * @returns {Array<[number, number]>} 行号区间
 */
function removedLineRanges(source) {
  const ranges = []
  for (const pattern of [IMPORT_CLEAN_RE, EXPORT_LIST_RE]) {
    const re = new RegExp(pattern.source, 'gm')
    let m = re.exec(source)
    while (m !== null) {
      const start = source.slice(0, m.index).split('\n').length
      const lines = m[0].replace(/\n$/, '').split('\n').length
      ranges.push([start, start + lines - 1])
      m = re.exec(source)
    }
  }
  return ranges
}

/**
 * 把转换后的行号映射回源文件行号：跳过被清理正则删除的整行。
 * @param {string} source - 模块源码
 * @param {Array<[number, number]>} ranges - 被删除的行号区间
 * @param {number} bodyLine - 转换后行号（1 起）
 * @returns {number} 源文件行号（1 起）
 */
function sourceLineOf(source, ranges, bodyLine) {
  const removed = new Set()
  for (const range of ranges) {
    for (let line = range[0]; line <= range[1]; line += 1) removed.add(line)
  }
  const total = source.split('\n').length
  let seen = 0
  for (let line = 1; line <= total; line += 1) {
    if (removed.has(line)) continue
    seen += 1
    if (seen === bodyLine) return line
  }
  return bodyLine
}

/** 把一个 ESM 模块转成可直接塞进闭包里的工厂函数体。 */
function toFactory(path, alias) {
  const source = read(path)

  // export default 无法放进 IIFE 的具名返回对象，直接失败。
  if (/^export\s+default\b/m.test(source)) {
    fail(path + '：不支持 export default（内联工厂只承载具名导出）')
  }

  const exported = collectExports(path, source)

  // 去掉 import/export 关键字，转成 CommonJS 形状。
  const body = source
    .replace(IMPORT_CLEAN_RE, '')
    .replace(EXPORT_LIST_RE, '')
    .replace(/^export\s+/gm, '')

  // 防线：转换后若仍残留行首 import，说明有默认导入 / 副作用导入 / 双引号导入等
  // 未被清理的形态，直接失败并指出源文件行号。
  const leftover = body.match(IMPORT_LEFTOVER_RE)
  if (leftover !== null) {
    const bodyLine = body.slice(0, leftover.index).split('\n').length
    const sourceLine = sourceLineOf(source, removedLineRanges(source), bodyLine)
    fail(path + ':' + sourceLine + '：import 未被内联清理（只支持 import { … } from \'…\' 单引号形式）')
  }

  const returned = Array.from(exported.entries())
    .map(function (entry) {
      return entry[0] === entry[1] ? entry[0] : entry[0] + ': ' + entry[1]
    })
    .join(', ')
  return '  var ' + alias + ' = (function () {\n' + body + '\n    return { ' + returned + ' }\n  })()\n'
}

const src = read('client.src.js')

// 四个逻辑模块内联为局部对象。
const inline = [
  toFactory('lib/model.js', 'model'),
  toFactory('lib/locales.js', 'locales'),
  toFactory('lib/styles.js', 'styles'),
  toFactory('lib/settings.js', 'settings'),
].join('\n')

const marker = "      // 纯逻辑层：直接内联（单文件插件无需打包器）。\n      var model = require('./lib/model.js')\n      var locales = require('./lib/locales.js')\n      var styles = require('./lib/styles.js')\n      var settings = require('./lib/settings.js')\n"
const replacement = '      // 纯逻辑层：由 build.mjs 从 lib/ 内联（客户端 require 不支持相对路径）。\n' + inline

// 锚点必须恰好出现一次：0 次说明 client.src.js 结构变了，多次说明内联会重复。
const markerCount = src.split(marker).length - 1
if (markerCount !== 1) {
  fail('内联锚点在 client.src.js 中出现 ' + markerCount + ' 次（必须恰好 1 次）')
}

// 用函数形式做替换：替换串里的 $& / $' / $1 不会被当成替换模式展开。
const out = src.replace(marker, function () {
  return replacement
})

// 防线：React 的 jsx-runtime 签名是 jsx(type, config, maybeKey) —— 第三参数永远是
// key，不是 children。老式 createElement 写法把第三参数当 children，在这里会被
// 静默丢弃（内容不渲染且不报错）。构建期直接拦下。
const thirdArg = /\bj?sxs?\('[^']+',\s*\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\},\s*[^\n]+?\)(?=[,\)])/g
const offenders = out.match(thirdArg) ?? []
if (offenders.length > 0) {
  console.error('build: 发现 jsx/jsxs 的第三参数用法（会被当成 key，children 丢失）：')
  for (const line of offenders) console.error('  ' + line.slice(0, 120))
  process.exit(1)
}

const banner = '// 由 build.mjs 自动生成 —— 源文件在 client.src.js 与 lib/，改源码后重新构建。\n'
const output = banner + out
writeFileSync(join(root, 'client.js'), output)

// 产物指纹：字节数 + sha256，相同输入两次构建必须完全一致。
const bytes = Buffer.byteLength(output, 'utf8')
const sha256 = createHash('sha256').update(output).digest('hex')
console.log('build: client.js 已生成 ' + bytes + ' 字节')
console.log('build: sha256 ' + sha256)
