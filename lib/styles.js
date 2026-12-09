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
/* 分组头不做 hover 底色（2026-11-26 Leo 拍板）：
   常显的「+」已经让分组头比会话行更有存在感，再叠一层行底色变化只会更吵。 */
.wsb-group-folder { flex: none; display: inline-flex; align-items: center; }
.wsb-group-name {
  flex: none;
  max-width: 55%;
  font-size: 12px;
  line-height: 18px;
  font-weight: 650;
  /* 回到 secondary（#cfd3d6）：组头是结构性导航，压暗它等于让分组结构消失
     （半粗+暗灰读起来像禁用态）。组头靠「加粗 + 文件夹图标 + 计数」维持
     结构感，不需要靠亮度跟当前会话抢 —— 当前会话有底块，两者已经分得开。 */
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
/* 分组头的「+」：常显，无 hover 效果。
   原先是 hover-only（组头悬停才 opacity:1），触屏用户根本看不到这个入口
   （2026-11-26 手机端报障）。现在任何时候都在，且按钮自身不再有悬停反馈 ——
   十行分组各挂一个灰「+」已经够密，再叠一层底色变化只会更吵。
   （2026-11-26 Leo 拍板：去掉 hover 效果） */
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
  opacity: 1;
}

/* ---- 新建会话图标按钮（单工作区区段头 + 主界面标题栏） ---- */
.wsb-icon-new {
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
  box-sizing: border-box;
  padding: 0;
}
/* 新建会话按钮不做 hover 反馈（2026-11-26 Leo 拍板）：
   与分组头的「+」保持一致 —— 一排新建入口若各有各的悬停反应，视觉很碎。 */
.wsb-icon-new svg { width: 16px; height: 16px; }
/* 主界面标题栏：web 端的侧栏开关绝对定位在 left:12px、宽 28（x=12..40），
   而 conversation.header.leading 槽位从 x=20 起 —— 不让位就会压住开关。
   留 28px 让开，实测新按钮落在 x=48..76，与开关间隙 8px。 */
.wsb-title-new { margin-left: 28px; }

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
  /* hover 降到白 6%：出厂的 interactive-bg-hover 是白 8%，与当前会话的 12% 太近，
     「卡住的 hover」和「当前会话」分不开。选中态是持久状态，必须明显强于 hover。 */
  .wsb-row:hover { background: color-mix(in srgb, var(--dsw-alias-label-primary) 6%, transparent); }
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
/* 当前会话：卡片化高亮。
   设计原则 —— 用「结构差异」而不是「强度差异」表达选中：
   强度差异（底色深一点、字重加一点）在深色底上很难被眼睛捕捉；
   结构差异（实心块 + 内描边 + 圆头竖条）是一眼可辨的「另一个东西」。

   1) 左缘 3px 圆头竖条（中性白）：品牌蓝已专属「进行中」状态图标，
      两个语义用同一颜色会互相稀释。
   2) 底色白 16% + 内描边 rgba(255,255,255,0.10)：形成卡片边界，
      和 hover（白 8%、无描边）拉开一个量级。
   3) 竖条用 border-left 实现（inset box-shadow 的直边是方的、贴死边缘），
      配合行本身的 12px 圆角会切掉左角，所以单独画一个绝对定位的伪元素。 */
/* 当前会话：一层底色 + 一根细竖条，两个信号，不再叠第三个。
   上一版是「白 26% 底块 + 1px 描边 + 3px 纯白竖条」三重装饰，问题：
   - 描边是 border 的肌肉记忆，零信息量，删掉无损
   - 26% 底色接近「新会话」CTA 按钮的亮度，两块灰板互相抢
   - 3px 纯白竖条是全侧栏最亮的元素，比 logo 还亮，层级颠倒
   - 直竖条撞 12px 圆角药丸，内缩后留一条说不清用途的缝
   现在：白 12% 底（参考 VS Code 10% / ChatGPT 12–15%，且低于 CTA）+
   2px 竖条白 65%、上下各缩进 6px 不顶圆角。 */
/* 当前会话：只留一层底色，单信号。
   整行底块是选中态最成熟的惯例（VS Code / Linear / ChatGPT 都是），
   不需要再加竖条 —— 竖条+底块是双信号冗余，每个在稀释另一个。
   白 9%：单看很淡，但配合「标题纯白 + 时间戳提亮」已是三重视觉信号。 */
.wsb-row.wsb-current {
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 9%, transparent);
}
.wsb-row.wsb-current::before { display: none; }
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
  /* 静态柔光（橙 55%）：观感基线不变，但不再参与动画。
     原实现在 keyframes 里动 box-shadow —— 每帧都要 paint 一小块区域，
     是侧栏里唯一的高频重绘源。 */
  box-shadow: 0 0 4px 1px color-mix(in srgb, var(--dsw-static-amber-500) 55%, transparent);
}
/* 呼吸光晕：独立伪元素，只动 opacity / transform（合成器即可完成，不触发 paint）。
   视觉上仍是被压暗的橙色柔光在 0.28→0.62 之间脉动，与原 45%→60% 的观感等效。 */
.wsb-status-pending::after {
  content: '';
  position: absolute;
  inset: 0;
  margin: auto;
  width: 11px;
  height: 11px;
  border-radius: 50%;
  background: color-mix(in srgb, var(--dsw-static-amber-500) 55%, transparent);
  opacity: 0.4;
  transform: scale(0.9);
  animation: wsb-pulse 2.2s ease-in-out infinite;
  pointer-events: none;
}
@keyframes wsb-breathe {
  0%, 100% { opacity: 0.28; }
  50% { opacity: 0.55; }
}
@keyframes wsb-pulse {
  0%, 100% { opacity: 0.28; transform: scale(0.85); }
  50% { opacity: 0.62; transform: scale(1.3); }
}
@media (prefers-reduced-motion: reduce) {
  .wsb-status-running::before,
  .wsb-status-pending::after { animation: none; }
  .wsb-status-pending::after { opacity: 0.5; transform: none; }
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
  /* 「粗」这一档留给组头（650）独占 —— 组头是结构性元素，当前会话是状态元素。
     当前会话靠「纯白 + 卡片化底色 + 竖条」三个信号表达选中，
     不靠字重，避免和组头撞成同一档（会话名与组名同名时尤其明显）。 */
  font-weight: 500;
  color: var(--dsw-alias-label-primary);
}
/* 当前会话的时间戳也从 tertiary 提到 secondary —— 时间戳是判断
   「这条有多旧」的关键信息，激活行里它不该是列表里最弱的元素。 */
.wsb-row.wsb-current .wsb-time { color: var(--dsw-alias-label-secondary); }
.wsb-row.wsb-current .wsb-sub { color: var(--dsw-alias-label-secondary); }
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
  background: color-mix(in srgb, var(--dsw-alias-brand-primary-new-colorprimary-new-color) 20%, var(--dsw-menu-surface-fill));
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
  box-shadow: var(--dsw-elevation-panel);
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
  background: color-mix(in srgb, var(--dsw-alias-brand-primary-new-colorprimary-new-color) 20%, var(--dsw-menu-surface-fill));
  color: var(--dsw-alias-label-primary);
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
/* 菜单里的「+」同样不带 hover 反馈（与分组头一致，2026-11-26 Leo 拍板） */

/* ---- 设置面板 ---- */
.wsb-panel {
  position: absolute;
  top: 38px;
  right: 8px;
  z-index: 30;
  width: 232px;
  padding: 8px;
  border-radius: var(--dsw-radius-lg, 8px);
  /* --dsw-menu-surface-fill / --dsw-elevation-panel / --dsw-alias-border-l1
     这三个 token 在 DSH 的深浅两套调色板里都有定义且值会自动翻转。
     之前用的 --dsw-alias-surface-raised / --dsw-alias-surface-default /
     --dsw-alias-border-subtle 根本不存在，fallback 写死了深灰，
     于是亮色模式下弹窗仍是深色。 */
  /* --dsw-menu-surface-fill 亮色下只有 70% 不透明，底下的会话列表会透出来，
     文字和控件叠在一起看不清。
     C14：12px 模糊每帧要采样大片区域，降到 6px；损失的通透用更高一档的底色
     补偿（与 bg-layer-2 混合后约 80% 不透明），观感更实、开销更低。 */
  background: color-mix(in srgb, var(--dsw-menu-surface-fill) 65%, var(--dsw-alias-bg-layer-2));
  backdrop-filter: blur(6px) saturate(1.4);
  -webkit-backdrop-filter: blur(6px) saturate(1.4);
  box-shadow: var(--dsw-elevation-panel);
  border: 1px solid var(--dsw-alias-border-l1);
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
  /* 用 secondary 而不是 tertiary：亮色主题下 tertiary 是 #81858c，在近白面板上
     只有 3.64:1，低于 AA 的 4.5:1（实测）。secondary 是 #61666b → 5.69:1。
     两套主题都由 token 自动翻转。 */
  color: var(--dsw-alias-label-secondary);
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
  border: 1px solid var(--dsw-alias-border-l2);
  background: color-mix(in srgb, var(--dsw-menu-surface-fill) 65%, var(--dsw-alias-bg-layer-2));
  backdrop-filter: blur(6px) saturate(1.4);
  -webkit-backdrop-filter: blur(6px) saturate(1.4);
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
  /* off 态轨道要有边界：亮色主题下 interactive-bg-hover 是 #2631480f（几乎透明），
     白滑块在浅底上看不出开关状态。用 border-l2 描边，两套主题都会翻转。 */
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 9px;
  /* off 态用 border-l2 做底色（在两套主题里都会翻成可见的中性灰），
     比 interactive-bg-hover 稳 —— 后者亮色主题下几乎透明。 */
  background: var(--dsw-alias-border-l2);
  cursor: pointer;
}
.wsb-switch.is-on {
  background: var(--dsw-alias-brand-primary-new-colorprimary-new-color);
  border-color: transparent;
}
.wsb-switch-knob {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 13px;
  height: 13px;
  border-radius: 50%;
  /* 开关滑块叠在品牌蓝底上，两套主题都应是白色 —— 这里不能用
     label-primary（亮色主题下它是深色，蓝底上会看不见）。 */
  background: #fff;
  /* 一点投影把滑块从轨道上「抬」起来：亮色主题下白滑块压在近白的
     浅灰轨道上，不加阴影会糊成一片、看不出开关状态。 */
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.28);
  transition: transform 0.14s ease;
}
.wsb-switch.is-on .wsb-switch-knob { transform: translateX(13px); }
@media (prefers-reduced-motion: reduce) {
  .wsb-switch-knob { transition: none; }
}
.wsb-icon-btn.is-on { color: var(--dsw-alias-label-primary); }

/* ---- 添加工作区对话框 ----
   用原生 <dialog> + showModal 放进 top layer：侧栏的 .scrollRegion 带
   container-type: size（布局包含），普通 position: fixed 会被它当成包含块、
   再被侧栏宽度裁掉，420px 的对话框必须走 top layer 才能真居中。
   紧凑密度：行高 28px、字号 12.5px；颜色全部走现有 --dsw-* token。 */
.wsb-add {
  position: fixed;
  inset: 0;
  margin: auto;
  z-index: 40;
  width: 420px;
  max-width: calc(100vw - 32px);
  height: fit-content;
  max-height: 70vh;
  box-sizing: border-box;
  padding: 8px;
  border-radius: var(--dsw-radius-lg, 8px);
  border: 1px solid var(--dsw-alias-border-l1);
  /* 底色比设置面板更实：420px 的浮层横跨主区域，80% 不透明会让后面的
     输入框和消息文字透上来（实测截图里目录行被后方内容糊掉）。
     menu-surface-fill 亮色本身只有 70% alpha，与不透明的 bg-layer-2 按
     20:80 混合后约 94% 不透明（实测 0.87 时仍能看到后方输入框文字）。 */
  background: color-mix(in srgb, var(--dsw-menu-surface-fill) 20%, var(--dsw-alias-bg-layer-2));
  backdrop-filter: blur(8px) saturate(1.2);
  -webkit-backdrop-filter: blur(8px) saturate(1.2);
  box-shadow: var(--dsw-elevation-panel);
  color: var(--dsw-alias-label-primary);
  font-size: 12.5px;
  line-height: 1.4;
}
/* 只有 open（含 showModal）时才 flex；否则交给 UA 的 dialog:not([open]) 隐藏，
   避免挂载到 showModal 之间闪一帧内联对话框。 */
.wsb-add[open] {
  display: flex;
  flex-direction: column;
}
.wsb-add::backdrop { background: rgba(0, 0, 0, 0.62); }
.wsb-add-head {
  flex: none;
  display: flex;
  align-items: center;
  gap: 6px;
  height: 28px;
}
.wsb-add-title {
  flex: 1;
  min-width: 0;
  font-size: 13px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.wsb-add-close {
  flex: none;
  width: 24px;
  height: 24px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 0;
  border-radius: var(--dsw-radius-sm);
  background: transparent;
  color: var(--dsw-alias-label-tertiary);
  font: 400 15px/1 inherit;
  font-family: inherit;
  cursor: pointer;
}
.wsb-add-close:hover {
  background: var(--dsw-alias-interactive-bg-hover);
  color: var(--dsw-alias-label-primary);
}
.wsb-add-crumbs {
  flex: none;
  display: flex;
  align-items: center;
  gap: 2px;
  height: 28px;
  min-width: 0;
  overflow: hidden;
}
.wsb-add-crumb {
  flex: 0 1 auto;
  min-width: 0;
  max-width: 140px;
  height: 22px;
  padding: 0 6px;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: var(--dsw-alias-label-tertiary);
  font: 500 11.5px/1 inherit;
  font-family: inherit;
  cursor: pointer;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.wsb-add-crumb:hover:not(:disabled) {
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 7%, transparent);
  color: var(--dsw-alias-label-primary);
}
.wsb-add-crumb.is-current {
  color: var(--dsw-alias-label-secondary);
  cursor: default;
  font-weight: 600;
}
.wsb-add-crumb-sep {
  flex: none;
  color: var(--dsw-alias-label-tertiary);
  font-size: 10px;
}
.wsb-add-new {
  flex: none;
  display: flex;
  align-items: center;
  gap: 6px;
  height: 28px;
}
.wsb-add-input {
  flex: 1;
  min-width: 0;
  height: 24px;
  padding: 0 7px;
  box-sizing: border-box;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-sm);
  background: var(--dsw-alias-interactive-bg-default);
  color: var(--dsw-alias-label-primary);
  font: 400 12.5px/1 inherit;
  font-family: inherit;
  outline: none;
}
.wsb-add-input::placeholder { color: var(--dsw-alias-label-tertiary); }
.wsb-add-create {
  flex: none;
  height: 24px;
  padding: 0 9px;
  border: 0;
  border-radius: var(--dsw-radius-sm);
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 8%, transparent);
  color: var(--dsw-alias-label-secondary);
  font: 500 11.5px/1 inherit;
  font-family: inherit;
  cursor: pointer;
}
.wsb-add-create:hover { background: color-mix(in srgb, var(--dsw-alias-label-primary) 13%, transparent); }
.wsb-add-list {
  flex: 1 1 auto;
  min-height: 0;
  max-height: 44vh;
  overflow-y: auto;
  margin: 4px 0;
  padding: 2px 0;
  border-top: 1px solid var(--dsw-alias-border-l2);
  border-bottom: 1px solid var(--dsw-alias-border-l2);
  scrollbar-width: none;
  -ms-overflow-style: none;
}
/* 侧栏列表隐藏滚动条是既有风格；对话框里反过来要露出细滚动条 ——
   420px 的目录列表能滚但没有任何提示，用户不知道下面还有内容。 */
.wsb-add-list { scrollbar-width: thin; }
.wsb-add-list::-webkit-scrollbar { width: 6px; height: 6px; }
.wsb-add-list::-webkit-scrollbar-thumb {
  border-radius: 3px;
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 22%, transparent);
}
.wsb-add-row {
  display: flex;
  align-items: center;
  gap: 7px;
  width: 100%;
  height: 28px;
  padding: 0 7px;
  box-sizing: border-box;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font: 400 12.5px/1 inherit;
  font-family: inherit;
  text-align: left;
  cursor: pointer;
}
.wsb-add-row:hover {
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 6%, transparent);
  color: var(--dsw-alias-label-primary);
}
.wsb-add-row-ico {
  flex: none;
  display: inline-flex;
  align-items: center;
  color: var(--dsw-alias-label-tertiary);
}
.wsb-add-row-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.wsb-add-note {
  padding: 4px 7px;
  color: var(--dsw-alias-label-tertiary);
  font-size: 11.5px;
  line-height: 18px;
}
.wsb-add-foot {
  flex: none;
  display: flex;
  align-items: center;
  gap: 6px;
  height: 28px;
}
.wsb-add-error {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--dsw-alias-label-tertiary);
  font-size: 11.5px;
  line-height: 18px;
}
.wsb-add-error.is-on { color: var(--dsw-alias-label-primary); }
.wsb-add-toggle {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 22px;
  padding: 0 6px;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: var(--dsw-alias-label-tertiary);
  font: 400 11.5px/1 inherit;
  font-family: inherit;
  cursor: pointer;
}
.wsb-add-toggle:hover { background: color-mix(in srgb, var(--dsw-alias-label-primary) 7%, transparent); }
.wsb-add-check {
  flex: none;
  width: 12px;
  height: 12px;
  box-sizing: border-box;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 3px;
}
.wsb-add-toggle.is-on { color: var(--dsw-alias-label-secondary); }
.wsb-add-toggle.is-on .wsb-add-check {
  background: var(--dsw-alias-brand-primary-new-colorprimary-new-color);
  border-color: transparent;
}
.wsb-add-btn {
  flex: none;
  height: 24px;
  padding: 0 10px;
  border: 0;
  border-radius: var(--dsw-radius-sm);
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 8%, transparent);
  color: var(--dsw-alias-label-secondary);
  font: 500 11.5px/1 inherit;
  font-family: inherit;
  cursor: pointer;
}
.wsb-add-btn:hover { background: color-mix(in srgb, var(--dsw-alias-label-primary) 13%, transparent); }
.wsb-add-btn.is-primary {
  background: color-mix(in srgb, var(--dsw-alias-brand-primary-new-colorprimary-new-color) 20%, var(--dsw-menu-surface-fill));
  color: var(--dsw-alias-label-on-color);
}
.wsb-add-btn:disabled {
  opacity: 0.5;
  cursor: default;
}
`


/**
 * 把样式表注入文档（幂等）。
 * @param {Document} doc - 目标文档
 */
export function installStyles(doc) {
  const id = 'dsh-workspace-board-styles'
  const existing = doc.getElementById(id)
  if (existing !== null) {
    // 插件升级 / HMR 重载时，旧样式表还挂在 head 里。只「存在就跳过」会让新加的类名
    // 全部裸奔 —— v1.4.0 的对话框就这样退化成 UA 默认样式的多列按钮、铺满整个视口
    // （iPad 上实测复现）。内容没变就不写 DOM，变了就地替换。
    if (existing.textContent !== CSS) existing.textContent = CSS
    return
  }
  const style = doc.createElement('style')
  style.id = id
  style.textContent = CSS
  doc.head.appendChild(style)
}
