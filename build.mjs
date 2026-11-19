/**
 * 构建脚本：把 lib/ 下的三个模块内联进 client.src.js，产出单文件 client.js。
 *
 * 为什么必须构建：DSH 客户端的 require 是模块表解析（seed 表 + 已物化模块 +
 * 已注册 factory），相对路径 './lib/x.js' 不在其中会直接抛错
 * （dsh-client-modules/src/client/system.ts:327-337）。所以客户端产物必须自包含。
 *
 * 单元测试直接跑 lib/model.js（真源），无需构建。
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(fileURLToPath(import.meta.url))
const read = p => readFileSync(join(root, p), 'utf8')

/** 把一个 ESM 模块转成可直接塞进闭包里的工厂函数体。 */
function toFactory(path, alias) {
  const source = read(path)
  // 收集导出名，好让 IIFE 末尾把它们交出去。
  const names = new Set()
  for (const m of source.matchAll(/^export\s+(?:const|let|var|function|class)\s+([A-Za-z0-9_$]+)/gm)) {
    names.add(m[1])
  }
  for (const m of source.matchAll(/^export\s*\{([^}]*)\}/gm)) {
    for (const part of m[1].split(',')) {
      const name = part.trim().split(/\s+as\s+/).pop()?.trim()
      if (name !== undefined && name !== '') names.add(name)
    }
  }
  // 去掉 import/export 关键字，转成 CommonJS 形状。
  const body = source
    .replace(/^import\s+\{[^}]*\}\s+from\s+'[^']*'\n/gm, '')
    .replace(/^export\s*\{[^}]*\}\n?/gm, '')
    .replace(/^export\s+/gm, '')
  const returned = [...names].join(', ')
  return `  var ${alias} = (function () {\n${body}\n    return { ${returned} }\n  })()\n`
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
const replacement = `      // 纯逻辑层：由 build.mjs 从 lib/ 内联（客户端 require 不支持相对路径）。
${inline}`

if (!src.includes(marker)) {
  console.error('build: 找不到内联锚点，client.src.js 结构变了')
  process.exit(1)
}

const out = src.replace(marker, replacement)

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
writeFileSync(join(root, 'client.js'), banner + out)
console.log('build: client.js 已生成', out.length, '字节')
