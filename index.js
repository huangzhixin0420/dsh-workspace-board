/**
 * dsh-workspace-board 的服务端半身。
 *
 * 本插件的功能全部在客户端（Web GUI 侧栏），服务端不持有状态、不发起调用。
 * 这里只提供一个可被 Cordis 挂载的空实现，满足 bundle 的入口契约。
 */

/**
 * 插件的服务端入口。
 * 本插件无服务端状态，只满足挂载契约：不注册服务、不持有状态、不做任何副作用。
 */
export function apply() {
  // 空实现：挂载契约要求有 apply，但插件一切逻辑都在客户端。
}

export const inject = []
