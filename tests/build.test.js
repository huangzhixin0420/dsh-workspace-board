/**
 * 构建脚本（build.mjs）的防线测试。
 *
 * 防的回归：
 * 1. 内联锚点/清理正则失效后构建仍「成功」，产出缺逻辑层的 client.js；
 * 2. import 残留、export default 被静默吞掉，产物运行时才炸（客户端 require 无相对路径）；
 * 3. 构建不确定（同样的源码两次产物字节不同），无法用指纹比对部署版本；
 * 4. 改了 lib/ 忘跑 build，仓库里的 client.js 落后于源码（线上行为与测试不一致）。
 *
 * 做法：把 build.mjs + 最小 client.src.js + 四个 lib 文件复制到临时目录再跑，
 * 全程不碰仓库里的 client.js。
 * 运行：node --test tests/*.test.js
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync,
  copyFileSync, rmSync, existsSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const NODE = process.execPath

/** 与 client.src.js 里一模一样的四行内联锚点（build.mjs 按整段字符串匹配）。 */
const ANCHOR = [
  '      // 纯逻辑层：直接内联（单文件插件无需打包器）。',
  "      var model = require('./lib/model.js')",
  "      var locales = require('./lib/locales.js')",
  "      var styles = require('./lib/styles.js')",
  "      var settings = require('./lib/settings.js')",
  '',
].join('\n')

/** 最小可构建的 client.src.js：只保留 ModuleLoader 外壳与内联锚点。 */
const MIN_CLIENT_SRC = [
  '// 最小 client.src.js：只含内联锚点，供构建防线测试用。',
  '(function () {',
  '  window.__ModuleLoader__.load({',
  "    id: 'probe',",
  '    factory: function (require) {',
  ANCHOR + '      function probe(child) {',
  "        return jsx('div', { className: 'probe' }, child)",
  '      }',
  '      return { probe: probe }',
  '    },',
  '  })',
  '})()',
  '',
].join('\n')

/** 最小 lib 文件（四个模块都必须存在，否则 build.mjs 读文件失败）。 */
const MIN_LIB = {
  'lib/model.js': 'export function answer() { return 42 }\n',
  'lib/locales.js': "export const zh = { a: '甲' }\nexport const en = { a: 'A' }\n",
  'lib/styles.js': "export const CSS = 'body {}'\nexport function installStyles() {}\n",
  'lib/settings.js': 'export const DEFAULT_SETTINGS = { idleKeep: 1 }\n',
}

/**
 * 造一个临时工程目录：build.mjs + 最小 client.src.js + 四个 lib 文件。
 * overrides 可按相对路径覆盖单个文件（用来注入坏输入）。
 * @param {Record<string, string>} [overrides] - 相对路径 → 文件内容
 * @returns {string} 临时目录绝对路径
 */
function makeProject(overrides) {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-wsb-build-'))
  copyFileSync(join(root, 'build.mjs'), join(dir, 'build.mjs'))
  writeFileSync(join(dir, 'client.src.js'), MIN_CLIENT_SRC)
  mkdirSync(join(dir, 'lib'))
  for (const name of Object.keys(MIN_LIB)) writeFileSync(join(dir, name), MIN_LIB[name])
  if (overrides !== undefined) {
    for (const name of Object.keys(overrides)) writeFileSync(join(dir, name), overrides[name])
  }
  return dir
}

/**
 * 跑构建脚本。
 * @param {string} dir - 工程目录
 * @returns {{status: number|null, stdout: string, stderr: string}} 子进程结果
 */
function runBuild(dir) {
  return spawnSync(NODE, [join(dir, 'build.mjs')], { encoding: 'utf8' })
}

/** 造一个「仓库同构」的临时工程（真实 client.src.js + 真实 lib/*）。 */
function makeRepoCopy() {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-wsb-build-repo-'))
  copyFileSync(join(root, 'build.mjs'), join(dir, 'build.mjs'))
  copyFileSync(join(root, 'client.src.js'), join(dir, 'client.src.js'))
  mkdirSync(join(dir, 'lib'))
  for (const name of readdirSync(join(root, 'lib'))) {
    if (name.slice(-3) !== '.js') continue
    copyFileSync(join(root, 'lib', name), join(dir, 'lib', name))
  }
  return dir
}

/** 跑一个用例后清理临时目录。 */
function withProject(overrides, fn) {
  const dir = makeProject(overrides)
  try {
    return fn(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

test('构建：正常输入构建成功，产物内联了 lib 且两次构建字节一致', function () {
  withProject(undefined, function (dir) {
    const first = runBuild(dir)
    assert.equal(first.status, 0, '构建应成功：' + first.stderr)
    assert.match(first.stdout, /client\.js 已生成/)
    assert.match(first.stdout, /sha256 [0-9a-f]{64}/)

    const output = readFileSync(join(dir, 'client.js'))
    const text = output.toString('utf8')
    // 逻辑层已内联：函数体在，旧 require 行消失
    assert.ok(text.indexOf('function answer()') !== -1, 'lib/model.js 未被内联')
    assert.equal(text.indexOf("require('./lib/model.js')"), -1, '内联锚点没有被替换')
    assert.match(text, /var model = \(function \(\) \{/, '应产出 model 的 IIFE 工厂')
    // 导出名被收集进返回对象
    assert.match(text, /return \{ answer \}/)

    // 确定性：同输入两次构建必须逐字节一致（部署指纹比对依赖这一点）
    const second = runBuild(dir)
    assert.equal(second.status, 0, '第二次构建应成功：' + second.stderr)
    const output2 = readFileSync(join(dir, 'client.js'))
    assert.deepEqual(output.array, output2.array, '两次构建产物字节不一致（构建不确定）')
  })
})

test('构建：lib 里有未清理的 import 时非零退出，错误带文件名与行号', function () {
  // 默认导入（import fs from '…'）不在清理白名单里：旧实现会静默产出裸标识符，
  // 产物在客户端 require 时才炸。构建期必须直接失败。
  withProject({
    'lib/model.js': 'export function answer() { return 42 }\nimport fs from "node:fs"\n',
  }, function (dir) {
    const result = runBuild(dir)
    assert.equal(result.status, 1, '必须非零退出')
    assert.match(result.stderr, /^build: .*lib\/model\.js:2/, '错误应指出文件与源文件行号')
    assert.match(result.stderr, /import 未被内联清理/)
    // 失败不产出半成品
    assert.equal(existsSync(join(dir, 'client.js')), false, '构建失败不应写出 client.js')
  })
})

test('构建：lib 里有 export default 时非零退出且可读', function () {
  // 内联工厂只承载具名导出，export default 无法映射，必须显式拒绝
  withProject({
    'lib/locales.js': "export const zh = { a: '甲' }\nexport default zh\n",
  }, function (dir) {
    const result = runBuild(dir)
    assert.equal(result.status, 1, '必须非零退出')
    assert.match(result.stderr, /^build: lib\/locales\.js：不支持 export default/)
    assert.equal(existsSync(join(dir, 'client.js')), false)
  })
})

test('构建：内联锚点出现 0 次或多次都非零退出', function () {
  // client.src.js 结构被改（锚点漂移）时，旧实现会原样拷贝、产物缺逻辑层。
  const noAnchor = [
    '// 没有锚点',
    '(function () {',
    "  window.__ModuleLoader__.load({ id: 'probe', factory: function () { return {} } })",
    '})()',
    '',
  ].join('\n')
  withProject({ 'client.src.js': noAnchor }, function (dir) {
    const result = runBuild(dir)
    assert.equal(result.status, 1)
    assert.match(result.stderr, /内联锚点在 client\.src\.js 中出现 0 次/)
  })

  withProject({ 'client.src.js': ANCHOR + ANCHOR }, function (dir) {
    const result = runBuild(dir)
    assert.equal(result.status, 1)
    assert.match(result.stderr, /内联锚点在 client\.src\.js 中出现 2 次/)
  })
})

test('构建：jsx/jsxs 第三参数（会当 key，children 丢失）必须被拦下', function () {
  // jsx-runtime 的第三参数是 key 而不是 children；老式 createElement 写法会静默丢内容
  withProject({
    'client.src.js': MIN_CLIENT_SRC.replace('{ probe: probe }', "{ probe: wrap(jsx('div', { className: 'x' }, probe)) }"),
  }, function (dir) {
    const result = runBuild(dir)
    assert.equal(result.status, 1, '必须非零退出')
    assert.match(result.stderr, /第三参数/)
    assert.equal(existsSync(join(dir, 'client.js')), false)
  })
})

test('仓库产物一致：用当前源码重建的 client.js 与仓库里的逐字节相同', function () {
  // 防「改了 lib/ 或 client.src.js 忘跑 build」：线上跑的是 client.js，源码改了不同步 = 白改
  const dir = makeRepoCopy()
  try {
    const result = runBuild(dir)
    assert.equal(result.status, 0, '用当前源码重建失败：' + result.stderr)
    const rebuilt = readFileSync(join(dir, 'client.js'))
    const shipped = readFileSync(join(root, 'client.js'))
    assert.deepEqual(
      rebuilt.array,
      shipped.array,
      'client.js 与当前源码重建结果不一致：改完 lib/ 或 client.src.js 后忘了 /opt/homebrew/bin/node build.mjs',
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
