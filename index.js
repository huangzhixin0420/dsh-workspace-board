/**
 * dsh-workspace-board 的服务端半身。
 *
 * 本插件的功能全部在客户端（Web GUI 侧栏），服务端不持有状态、不发起调用。
 * 这里只提供一个可被 Cordis 挂载的空实现，满足 bundle 的入口契约。
 */

/**
 * 插件的服务端入口。
 * @param {object} ctx - 服务端根 Context
 */
export function apply(ctx) {
  ctx.provide('workspaceBoard', {})
}

export const inject = []
