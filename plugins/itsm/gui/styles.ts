/**
 * 空骨架的样式：只有版式、层级与占位块，不含任何颜色倾向。
 * 表面、描边、占位块全部取产品已有的中性语义变量，等文案定稿后再上视觉。
 */
export const css = `
.itsm-page {
  height: 100%;
  overflow-y: auto;
  box-sizing: border-box;
  color: var(--v2-text-text-base);
  font-size: var(--font-size-small);
  line-height: var(--line-height-base);
  background: var(--v2-background-bg-base);
}

.itsm-shell {
  display: flex;
  max-width: 1200px;
  margin: 0 auto;
  flex-direction: column;
  gap: 20px;
  padding: 36px 32px 72px;
  box-sizing: border-box;
}

/* ---------- 顶部：标记、两行标题、一个动作 ---------- */
.itsm-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}
.itsm-id {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 16px;
}
.itsm-mark {
  display: grid;
  width: 52px;
  height: 52px;
  flex: none;
  place-items: center;
  border-radius: var(--radius-lg);
  background: var(--v2-background-bg-layer-02);
  color: var(--v2-icon-icon-muted);
  box-shadow: inset 0 0 0 0.5px var(--v2-border-border-muted);
}
.itsm-hello {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 8px;
}

/* ---------- 主卡：左边四行，右边三步 ---------- */
.itsm-task {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 268px;
  align-items: center;
  gap: 28px;
  padding: 28px;
  border-radius: var(--radius-2xl);
  background: var(--v2-background-bg-layer-01);
  box-shadow:
    var(--v2-elevation-raised),
    inset 0 0 0 0.5px var(--v2-border-border-muted);
}
.itsm-task-copy {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 10px;
}
.itsm-ribbon {
  display: flex;
  margin: 0;
  padding: 0;
  list-style: none;
}
.itsm-ribbon-step {
  position: relative;
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: center;
  gap: 8px;
}
.itsm-ribbon-step:not(:last-child)::after {
  content: "";
  position: absolute;
  top: 15px;
  left: calc(50% + 20px);
  right: calc(-50% + 20px);
  height: 1px;
  background: var(--v2-background-bg-layer-03);
}
.itsm-ribbon-dot {
  width: 30px;
  height: 30px;
  border-radius: var(--radius-pill);
  background: var(--v2-background-bg-layer-03);
}

/* ---------- 确认卡 ---------- */
.itsm-sheet {
  display: flex;
  flex-direction: column;
  border-radius: var(--radius-2xl);
  background: var(--v2-background-bg-layer-01);
  box-shadow:
    var(--v2-elevation-raised),
    inset 0 0 0 0.5px var(--v2-border-border-muted);
  overflow: hidden;
}
.itsm-sheet-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 24px 24px 0;
}
.itsm-sheet-body {
  display: flex;
  flex-direction: column;
  gap: 18px;
  padding: 20px 24px 8px;
}
.itsm-field {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 8px;
}
.itsm-person {
  display: flex;
  width: fit-content;
  min-width: 0;
  align-items: center;
  gap: 10px;
  padding: 8px 12px 8px 8px;
  border-radius: var(--radius-pill);
  background: var(--v2-background-bg-layer-02);
  box-shadow: inset 0 0 0 0.5px var(--v2-border-border-muted);
}
.itsm-person-avatar {
  width: 32px;
  height: 32px;
  flex: none;
  border-radius: var(--radius-pill);
  background: var(--v2-background-bg-layer-03);
}
.itsm-person-lines {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 5px;
}
.itsm-person-check {
  width: 16px;
  height: 16px;
  flex: none;
  border-radius: var(--radius-pill);
  background: var(--v2-background-bg-layer-03);
}
.itsm-more {
  display: flex;
  align-items: center;
  padding: 12px;
  border-radius: var(--radius-lg);
  background: var(--v2-background-bg-layer-02);
  box-shadow: inset 0 0 0 0.5px var(--v2-border-border-muted);
}
.itsm-sheet-foot {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 20px 24px 24px;
}

/* ---------- 记录 ---------- */
.itsm-history {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.itsm-history-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.itsm-history-list {
  display: flex;
  flex-direction: column;
  border-radius: var(--radius-2xl);
  background: var(--v2-background-bg-layer-01);
  box-shadow:
    var(--v2-elevation-raised),
    inset 0 0 0 0.5px var(--v2-border-border-muted);
  overflow: hidden;
}
.itsm-history-row {
  display: grid;
  grid-template-columns: 6px minmax(0, 1fr) auto;
  align-items: center;
  gap: 12px;
  padding: 14px 16px;
}
.itsm-history-row + .itsm-history-row {
  box-shadow: inset 0 0.5px 0 var(--v2-border-border-muted);
}
.itsm-history-dot {
  width: 6px;
  height: 6px;
  border-radius: var(--radius-pill);
  background: var(--v2-background-bg-layer-03);
}
.itsm-history-main {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 5px;
}

/* ---------- 占位块：只表达文字/控件占的位置与量级 ---------- */
.itsm-skeleton {
  display: block;
  flex: none;
  max-width: 100%;
  border-radius: var(--radius-pill);
  background: var(--v2-background-bg-layer-03);
}
.itsm-skeleton[data-shape="title"] { width: 180px; height: 22px; border-radius: 6px; }
.itsm-skeleton[data-shape="heading"] { width: 300px; height: 24px; border-radius: 6px; }
.itsm-skeleton[data-shape="line"] { width: 260px; height: 12px; }
.itsm-skeleton[data-shape="note"] { width: 200px; height: 10px; }
.itsm-skeleton[data-shape="kicker"] { width: 72px; height: 16px; }
.itsm-skeleton[data-shape="label"] { width: 72px; height: 10px; }
.itsm-skeleton[data-shape="meta"] { width: 120px; height: 10px; }
.itsm-skeleton[data-shape="hint"] { width: 220px; height: 10px; }
.itsm-skeleton[data-shape="count"] { width: 16px; height: 12px; }
.itsm-skeleton[data-shape="chip"] { width: 64px; height: 22px; }
.itsm-skeleton[data-shape="action"] { width: 76px; height: 28px; }
.itsm-skeleton[data-shape="input"] { width: 100%; height: 36px; border-radius: var(--radius-md); }
.itsm-skeleton[data-shape="cta"] { width: 136px; height: 40px; }

/* ---------- 窄窗口 ---------- */
@media (max-width: 900px) {
  .itsm-task {
    grid-template-columns: minmax(0, 1fr);
    gap: 24px;
  }
  .itsm-ribbon { max-width: 360px; }
}
@media (max-width: 720px) {
  .itsm-shell { padding: 24px 20px 56px; }
  .itsm-sheet-foot { flex-direction: column; align-items: flex-start; gap: 10px; }
  .itsm-skeleton[data-shape="heading"] { width: 220px; }
}
`
