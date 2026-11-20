/**
 * 客户端样式表（一次注入 document.head）。
 *
 * 尺寸全部照 DSH 出厂基线：侧栏 280px、会话行 32px、标题 14/20、
 * 时间 10/16、行圆角 12px、左右内距 12/8。
 */

/** 样式文本。 */
export const CSS = `
.wsb-root {
  --wsb-row-height: 32px;
  --wsb-row-radius: var(--dsw-radius-md);
  position: relative;
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  color: var(--dsw-alias-label-primary);
}
.wsb-root:not(.wsb-rail) { flex: none; max-height: 100cqh; }

/* ---- 区段头：会话 N · 全部工作区 ▾ ---- */
.wsb-head {
  flex: none;
  display: flex;
  align-items: center;
  gap: 4px;
  height: 36px;
  padding-left: var(--dsh-sidebar-row-padding);
  box-sizing: border-box;
}
.wsb-head-label {
  flex: none;
  font-size: 14px;
  line-height: 20px;
  font-weight: 600;
}
.wsb-head-count {
  flex: none;
  font-size: 11px;
  line-height: 16px;
  color: var(--dsw-alias-label-tertiary);
  font-variant-numeric: tabular-nums;
  cursor: pointer;
  border: 0;
  background: none;
  padding: 1px 4px;
  margin-left: -2px;
  border-radius: 4px;
  font-family: inherit;
}
.wsb-head-count:hover {
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 7%, transparent);
  color: var(--dsw-alias-label-secondary);
}
.wsb-scope {
  flex: none;
  min-width: 0;
  max-width: 120px;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 22px;
  padding: 0 6px 0 7px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-tertiary);
  font: 500 11.5px/1 inherit;
  font-family: inherit;
  cursor: pointer;
}
.wsb-scope:hover {
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 7%, transparent);
  color: var(--dsw-alias-label-primary);
}
.wsb-scope-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wsb-scope svg { flex: none; transition: transform 120ms var(--ds-ease-in-out); }
.wsb-scope[aria-expanded="true"] svg { transform: rotate(180deg); }
.wsb-head-spacer { flex: 1; }
.wsb-icon-btn {
  flex: none;
  width: 28px;
  height: 28px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 0;
  border-radius: var(--dsw-radius-sm);
  background: transparent;
  color: var(--dsw-alias-label-tertiary);
  cursor: pointer;
}
.wsb-icon-btn:hover {
  background: var(--dsw-alias-interactive-bg-hover);
  color: var(--dsw-alias-label-primary);
}

/* ---- 列表区 ---- */
.wsb-list {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: visible;
}
.wsb-root:not(.wsb-rail) .wsb-list {
  display: block;
  overflow-y: auto;
  padding-bottom: 12px;
  /* 隐藏滚动条：滚动能力保留（鼠标滚轮/触控板照常），只是不画那条 5px 的轨道。
     macOS 默认滚动条本就自动隐藏，Windows 上常驻一条轨道会挤掉右侧空间。 */
  scrollbar-width: none;
  -ms-overflow-style: none;
}
.wsb-root:not(.wsb-rail) .wsb-list::-webkit-scrollbar {
  width: 0;
  height: 0;
}

/* ---- 工作区分组（骨架视图） ---- */
.wsb-group { padding-top: 12px; }
.wsb-group:first-child { padding-top: 4px; }
.wsb-group-head {
  display: flex;
  align-items: center;
  gap: var(--dsh-sidebar-label-gap);
  height: 30px;
  padding: 0 8px;
  padding-inline-start: var(--dsh-sidebar-row-padding);
  border-radius: var(--wsb-row-radius);
  cursor: pointer;
  /* 分组头比会话行更醒目（2026-11-19 Leo 拍板 A）：
     650 字重是组头的识别符；颜色降到三级色，把「最亮」留给当前会话，
     避免组头和当前会话同为全侧栏最亮、互相抢焦点。 */
  color: var(--dsw-alias-label-tertiary);
}
.wsb-group-head:hover { background: var(--dsw-alias-interactive-bg-hover); }
.wsb-group-folder { flex: none; display: inline-flex; align-items: center; }
.wsb-group-name {
  flex: none;
  max-width: 55%;
  font-size: 12px;
  line-height: 18px;
  font-weight: 650;
  color: var(--dsw-alias-label-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.wsb-group-count {
  flex: none;
  font-size: 10px;
  line-height: 16px;
  color: var(--dsw-alias-label-tertiary);
  font-variant-numeric: tabular-nums;
}
.wsb-group-spacer { flex: 1; }
.wsb-group-add {
  flex: none;
  width: 20px;
  height: 20px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: var(--dsw-alias-label-tertiary);
  cursor: pointer;
  opacity: 0;
}
.wsb-group-head:hover .wsb-group-add { opacity: 1; }
.wsb-group-add:hover {
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 10%, transparent);
  color: var(--dsw-alias-label-primary);
}

/* ---- 会话行 ---- */
.wsb-row {
  position: relative;
  display: flex;
  align-items: center;
  gap: 0;
  height: var(--wsb-row-height);
  padding: 0 8px;
  padding-inline-start: calc(var(--dsh-sidebar-row-padding) - var(--dsh-sidebar-paint-inset) + var(--ds-workspace-indent, 0px));
  margin-inline: 4px;
  border-radius: var(--wsb-row-radius);
  box-sizing: border-box;
  cursor: pointer;
  -webkit-user-select: none;
  user-select: none;
}
@media (hover: hover) {
  .wsb-row:hover { background: var(--dsw-alias-interactive-bg-hover); }
}
/* 骨架视图的会话行整体缩进（2026-11-19 Leo 拍板 B）：
   分组感靠几何缩进表达。会话文字起点比组名右移 9px，
   状态圆点列则与组头的名称列对齐（圆点中心落在组名起点上）。
   时间线视图（.wsb-2l）跨工作区、没有父分组，不缩进。 */
.wsb-row:not(.wsb-2l) {
  padding-inline-start: calc(var(--dsh-sidebar-row-padding) - var(--dsh-sidebar-paint-inset) + 8px);
}
/* 状态槽 20px 宽、圆点居中 → 槽左边界比圆点中心左 10px。
   组名起点在 40（侧栏行内距 12 + 文件夹 14 + 间隙 6），
   要让圆点中心落在 40，槽左边界取 30。 */
.wsb-row:not(.wsb-2l) .wsb-status {
  margin-left: 1px;
}
/* 当前会话：底色抬到 14% 白 + 左缘 2px 中性强调条。
   原来只有 8% 底色，扫视时几乎只靠「文字变白」识别，底色几乎不可见。
   强调条用中性白而不是品牌蓝：蓝色已经专属「进行中」状态图标，
   蓝色同时表示两个不同语义会互相稀释。 */
.wsb-row.wsb-current {
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 14%, transparent);
  box-shadow: inset 2px 0 0 0 var(--dsw-alias-label-primary);
}
.wsb-row.wsb-2l { height: 42px; align-items: center; }
.wsb-status {
  flex: none;
  width: 20px;
  height: 20px;
  display: grid;
  place-items: center;
  position: relative;
  color: var(--dsw-alias-label-tertiary);
}
/* 空闲态：6px 实心点，透明度 70%。原 5px/58% 在深色主题上几乎不可见
   （视觉核验实测：整列状态图标看不见），这里保证「有标记但很弱」。 */
.wsb-status:not(.wsb-status-running):not(.wsb-status-pending)::before {
  content: '';
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
  opacity: 0.7;
}
.wsb-status-running::before {
  content: '';
  width: 11px;
  height: 11px;
  border-radius: 50%;
  border: 1.2px solid var(--dsw-alias-brand-primary-new-colorprimary-new-color);
  box-sizing: border-box;
  opacity: 0.38;
  animation: wsb-breathe 1.8s ease-in-out infinite;
}
.wsb-status-running::after {
  content: '';
  position: absolute;
  width: 4.5px;
  height: 4.5px;
  border-radius: 50%;
  background: var(--dsw-alias-brand-primary-new-colorprimary-new-color);
}
.wsb-status-pending::before {
  content: '';
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--dsw-static-amber-500);
  box-shadow: 0 0 4px 1px color-mix(in srgb, var(--dsw-static-amber-500) 55%, transparent);
  animation: wsb-pulse 2.2s ease-in-out infinite;
}
@keyframes wsb-breathe {
  0%, 100% { opacity: 0.28; }
  50% { opacity: 0.55; }
}
@keyframes wsb-pulse {
  0%, 100% { box-shadow: 0 0 4px 1px color-mix(in srgb, var(--dsw-static-amber-500) 45%, transparent); }
  50% { box-shadow: 0 0 6px 1.5px color-mix(in srgb, var(--dsw-static-amber-500) 60%, transparent); }
}
@media (prefers-reduced-motion: reduce) {
  .wsb-status-running::before,
  .wsb-status-pending::before { animation: none; }
}
.wsb-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.wsb-title {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 14px;
  line-height: 20px;
  /* 骨架视图的会话标题降到二级色，让分组头（secondary/650）跳出来。
     时间线视图没有组头，标题保持 primary。 */
  color: var(--dsw-alias-label-secondary);
}
.wsb-row.wsb-2l .wsb-title { color: var(--dsw-alias-label-primary); }
.wsb-row.wsb-2l .wsb-title { font-size: 13.5px; line-height: 17px; }
.wsb-row.wsb-current .wsb-title {
  /* 激活会话靠底色 + 亮度表达，字重保持 500 —— 组头（650）必须是全列表最粗的，
     否则激活行与组头撞在一起，「最粗最亮 = 组头」的规则就有例外。 */
  font-weight: 500;
  color: var(--dsw-alias-label-primary);
}
.wsb-sub {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 10px;
  line-height: 13px;
  color: var(--dsw-alias-label-tertiary);
}
.wsb-sub-ws {
  max-width: 88px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.wsb-sub-time { margin-left: auto; font-variant-numeric: tabular-nums; }
.wsb-time {
  flex: none;
  margin-left: auto;
  padding-left: 8px;
  min-width: 42px;
  text-align: right;
  font-size: 10px;
  line-height: 16px;
  color: var(--dsw-alias-label-tertiary);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

/* ---- 时间线分段标题 ---- */
.wsb-divider {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 26px;
  padding: 0 8px;
  padding-inline-start: var(--dsh-sidebar-row-padding);
}
.wsb-divider-label {
  flex: none;
  font-size: 10.5px;
  line-height: 16px;
  font-weight: 600;
  color: var(--dsw-alias-label-secondary);
}
.wsb-divider-line { flex: 1; height: 1px; background: var(--dsw-alias-border-l2); }

/* ---- 空态 ---- */
.wsb-empty { padding: 56px 28px; text-align: center; }
.wsb-empty-title {
  font-size: 12.5px;
  line-height: 20px;
  color: var(--dsw-alias-label-secondary);
}
.wsb-empty-hint {
  margin-top: 2px;
  font-size: 11px;
  line-height: 17px;
  color: var(--dsw-alias-label-tertiary);
}
.wsb-empty-btn {
  margin-top: 12px;
  height: 26px;
  padding: 0 12px;
  border: 0;
  border-radius: var(--dsw-radius-sm);
  background: color-mix(in srgb, var(--dsw-alias-brand-primary-new-colorprimary-new-color) 20%, var(--dsw-alias-surface-default, #22252a));
  color: var(--dsw-alias-label-on-color);
  font: 500 11.5px/1 inherit;
  font-family: inherit;
  cursor: pointer;
}

/* ---- 搜索框 ---- */
.wsb-search {
  flex: none;
  display: flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  margin: 0 8px 4px;
  padding: 0 8px;
  border-radius: var(--dsw-radius-sm);
  background: var(--dsw-alias-interactive-bg-default);
  color: var(--dsw-alias-label-tertiary);
}
.wsb-search-input {
  flex: 1;
  min-width: 0;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font: 400 12.5px/1 inherit;
  font-family: inherit;
}
.wsb-search-input::placeholder { color: var(--dsw-alias-label-tertiary); }

/* ---- 下拉菜单 ---- */
.wsb-menu {
  position: absolute;
  top: 36px;
  left: 8px;
  right: 8px;
  z-index: 20;
  padding: 4px;
  border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-bg-layer-2);
  box-shadow: 0 0 0 1px var(--dsw-alias-border-l2), 0 12px 28px rgba(0, 0, 0, 0.14);
}
.wsb-menu-label {
  padding: 4px 6px 5px;
  font-size: 10.5px;
  line-height: 15px;
  font-weight: 600;
  color: var(--dsw-alias-label-tertiary);
}
.wsb-ranges {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 4px;
  padding: 0 0 4px;
}
.wsb-range {
  height: 22px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 3px;
  border: 0;
  border-radius: 6px;
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 5%, transparent);
  color: var(--dsw-alias-label-secondary);
  font: 500 10.5px/1 inherit;
  font-family: inherit;
  cursor: pointer;
  white-space: nowrap;
}
.wsb-range:hover { background: color-mix(in srgb, var(--dsw-alias-label-primary) 9%, transparent); }
/* 选中态：深色菜单底混入 20% 品牌蓝 + 白字。
   - 不能用 --dsw-alias-brand-primary：它随主题翻转，深色主题下解析成 #f9fafb
     （纯白），配上白字就完全看不见文字。
   - 也不直接用纯品牌蓝底 + 白字：那是 3.37:1，10.5px 小字达不到 AA 的 4.5:1。
     混入 20% 蓝后是 11.66:1，既清楚又不像纯蓝块那样抢眼。 */
.wsb-range.is-on {
  background: color-mix(in srgb, var(--dsw-alias-brand-primary-new-colorprimary-new-color) 20%, var(--dsw-alias-surface-default, #22252a));
  color: #fff;
}
.wsb-range-n { font-style: normal; font-size: 9.5px; opacity: 0.6; font-variant-numeric: tabular-nums; }
.wsb-menu-sep { height: 1px; margin: 4px; background: var(--dsw-alias-border-l2); }
.wsb-menu-item {
  display: flex;
  align-items: center;
  gap: 7px;
  height: 30px;
  padding: 0 6px 0 8px;
  border-radius: 6px;
  cursor: pointer;
}
.wsb-menu-item:hover { background: color-mix(in srgb, var(--dsw-alias-label-primary) 6%, transparent); }
.wsb-menu-item.is-on { background: color-mix(in srgb, var(--dsw-alias-label-primary) 9%, transparent); }
.wsb-menu-ico { flex: none; width: 16px; height: 16px; display: inline-flex; align-items: center; color: var(--dsw-alias-label-tertiary); }
.wsb-menu-name {
  flex: 1;
  min-width: 0;
  font-size: 12px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.wsb-menu-n {
  flex: none;
  font-size: 10px;
  color: var(--dsw-alias-label-tertiary);
  font-variant-numeric: tabular-nums;
}
.wsb-menu-add {
  flex: none;
  width: 20px;
  height: 20px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: var(--dsw-alias-label-tertiary);
  cursor: pointer;
}
.wsb-menu-add:hover {
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 10%, transparent);
  color: var(--dsw-alias-label-primary);
}

/* ---- 设置面板 ---- */
.wsb-panel {
  position: absolute;
  top: 38px;
  right: 8px;
  z-index: 30;
  width: 232px;
  padding: 8px;
  border-radius: var(--dsw-radius-lg, 8px);
  background: var(--dsw-alias-surface-raised, #22252a);
  box-shadow: 0 6px 22px rgba(0, 0, 0, 0.42);
  border: 1px solid var(--dsw-alias-border-subtle, rgba(255, 255, 255, 0.08));
}
.wsb-panel-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 26px;
  padding: 2px 2px;
}
.wsb-panel-label {
  flex: none;
  font-size: 11.5px;
  line-height: 18px;
  color: var(--dsw-alias-label-secondary);
  white-space: nowrap;
}
.wsb-panel-seg {
  display: flex;
  gap: 2px;
  flex: none;
}
.wsb-panel-seg-btn {
  min-width: 22px;
  height: 20px;
  padding: 0 5px;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--dsw-alias-label-tertiary);
  font-size: 11px;
  line-height: 20px;
  text-align: center;
  cursor: pointer;
  font-family: inherit;
}
.wsb-panel-seg-btn:hover { background: var(--dsw-alias-interactive-bg-hover); }
.wsb-panel-seg-btn.is-on {
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 14%, transparent);
  color: var(--dsw-alias-label-primary);
}
.wsb-panel-select {
  flex: none;
  max-width: 116px;
  height: 22px;
  padding: 0 4px;
  border-radius: 4px;
  border: 1px solid var(--dsw-alias-border-subtle, rgba(255, 255, 255, 0.1));
  background: var(--dsw-alias-surface-default, #1b1d21);
  color: var(--dsw-alias-label-primary);
  font-size: 11px;
  font-family: inherit;
  cursor: pointer;
}
.wsb-switch {
  flex: none;
  position: relative;
  width: 30px;
  height: 17px;
  padding: 0;
  border: none;
  border-radius: 9px;
  background: var(--dsw-alias-interactive-bg-hover);
  cursor: pointer;
}
.wsb-switch.is-on { background: var(--dsw-alias-brand-primary-new-colorprimary-new-color); }
.wsb-switch-knob {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 13px;
  height: 13px;
  border-radius: 50%;
  background: #fff;
  transition: transform 0.14s ease;
}
.wsb-switch.is-on .wsb-switch-knob { transform: translateX(13px); }
@media (prefers-reduced-motion: reduce) {
  .wsb-switch-knob { transition: none; }
}
.wsb-icon-btn.is-on { color: var(--dsw-alias-label-primary); }
`


/**
 * 把样式表注入文档（幂等）。
 * @param {Document} doc - 目标文档
 */
export function installStyles(doc) {
  const id = 'dsh-workspace-board-styles'
  if (doc.getElementById(id) !== null) return
  const style = doc.createElement('style')
  style.id = id
  style.textContent = CSS
  doc.head.appendChild(style)
}
