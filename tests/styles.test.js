/**
 * 样式注入的幂等性与升级路径。
 *
 * 防的回归（v1.4.1）：`installStyles` 原本「head 里已有同 id 的 style 就整段跳过」，
 * 插件升级 / HMR 重载后旧样式表仍在，新加的类名（如 v1.4.0 的 `.wsb-add*`）全部裸奔，
 * 对话框退化成 UA 默认样式的多列按钮并铺满视口（iPad 实测复现）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { installStyles, CSS } from '../lib/styles.js'

/** 造一份最小 document：head 收集 append 的节点，getElementById 只在 map 里查。 */
function makeDoc() {
  const nodes = []
  const byId = new Map()
  return {
    nodes,
    getElementById: function (id) { return byId.has(id) ? byId.get(id) : null },
    createElement: function (tag) {
      const node = {
        tag: tag,
        id: null,
        textContent: '',
        setAttribute: function () {},
      }
      return {
        get tag() { return tag },
        get id() { return node.id },
        set id(value) { node.id = value; if (value !== null) byId.set(value, this) },
        get textContent() { return node.textContent },
        set textContent(value) { node.textContent = value },
        setAttribute: node.setAttribute,
      }
    },
    head: { appendChild: function (node) { nodes.push(node) } },
  }
}

test('首次注入：head 里追加一个带 id 的样式节点', function () {
  const doc = makeDoc()
  installStyles(doc)
  assert.equal(doc.nodes.length, 1)
  assert.equal(doc.nodes[0].id, 'dsh-workspace-board-styles')
  assert.equal(doc.nodes[0].textContent, CSS)
})

test('重复注入同一份 CSS：不追加新节点', function () {
  const doc = makeDoc()
  installStyles(doc)
  installStyles(doc)
  assert.equal(doc.nodes.length, 1)
})

test('已有旧版本样式表时：就地替换内容（插件升级 / HMR 后的裸奔回归）', function () {
  const doc = makeDoc()
  const stale = doc.createElement('style')
  stale.id = 'dsh-workspace-board-styles'
  stale.textContent = '/* v1.3.2 的旧样式，没有 .wsb-add */'
  doc.head.appendChild(stale)

  installStyles(doc)

  assert.equal(doc.nodes.length, 1, '不许再追加第二个 style 节点')
  assert.equal(doc.nodes[0].textContent, CSS, '旧内容必须被新 CSS 替换掉')
  assert.ok(CSS.includes('.wsb-add'), '新 CSS 必须包含对话框样式')
})
