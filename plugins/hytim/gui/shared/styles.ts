/**
 * 插件自己画的少数部件：状态点、场景卡、标签与引导层。
 * 颜色、字号、间距、圆角全部走产品已有的语义变量，深浅色由变量自己跟随主题。
 */
export const css = `
.hytim-status {
  display: inline-flex;
  align-items: center;
  gap: calc(var(--spacing) * 1.5);
  font-size: var(--font-size-small);
  color: var(--v2-text-text-muted);
}
.hytim-status[data-state="ready"] { color: var(--v2-text-text-base); }
.hytim-status[data-state="failed"] { color: var(--v2-state-fg-danger); }
.hytim-status-dot {
  width: calc(var(--spacing) * 1.5);
  height: calc(var(--spacing) * 1.5);
  border-radius: 999px;
  background: var(--v2-icon-icon-muted);
}
.hytim-status[data-state="ready"] .hytim-status-dot { background: var(--v2-system-accent); }
.hytim-status[data-state="failed"] .hytim-status-dot { background: var(--v2-state-fg-danger); }
.hytim-status[data-state="connecting"] .hytim-status-dot,
.hytim-status[data-state="restarting"] .hytim-status-dot {
  background: var(--v2-system-accent);
  animation: hytim-pulse 1.4s ease-in-out infinite;
}
@keyframes hytim-pulse {
  0%, 100% { opacity: 0.35; }
  50% { opacity: 1; }
}

.hytim-chips {
  display: flex;
  flex-wrap: wrap;
  gap: calc(var(--spacing) * 1.5);
  justify-content: flex-end;
}
.hytim-chip {
  display: inline-flex;
  align-items: center;
  gap: calc(var(--spacing) * 1);
  max-width: 22rem;
  padding: calc(var(--spacing) * 1) calc(var(--spacing) * 2);
  border: 1px solid var(--v2-border-border-base);
  border-radius: 999px;
  background: var(--v2-background-bg-layer-02);
  color: var(--v2-text-text-base);
  font-size: var(--font-size-x-small);
  line-height: var(--line-height-compact);
}
.hytim-chip[data-muted="true"] {
  border-color: var(--v2-border-border-muted);
  background: transparent;
  color: var(--v2-text-text-muted);
}
.hytim-chip-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.hytim-chip-remove {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: calc(var(--spacing) * 3.5);
  height: calc(var(--spacing) * 3.5);
  border: 0;
  padding: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--v2-icon-icon-muted);
  cursor: pointer;
}
.hytim-chip-remove:hover {
  background: var(--v2-overlay-simple-overlay-hover);
  color: var(--v2-text-text-base);
}
.hytim-chip-remove:focus-visible {
  outline: 2px solid var(--v2-border-border-focus);
  outline-offset: 1px;
}

.hytim-summary {
  display: flex;
  flex-direction: column;
  gap: calc(var(--spacing) * 0.5);
  max-width: 34rem;
  color: var(--v2-text-text-muted);
  font-size: var(--font-size-x-small);
  line-height: var(--line-height-base);
  white-space: pre-wrap;
}
.hytim-summary-line { color: var(--v2-text-text-muted); }
.hytim-inline-note {
  color: var(--v2-text-text-faint);
  font-size: var(--font-size-x-small);
  line-height: var(--line-height-compact);
}
.hytim-error {
  margin-bottom: calc(var(--spacing) * 3);
  padding: calc(var(--spacing) * 2) calc(var(--spacing) * 3);
  border: 1px solid color-mix(in srgb, var(--v2-state-fg-danger) 40%, transparent);
  border-radius: var(--radius-md);
  background: color-mix(in srgb, var(--v2-state-fg-danger) 8%, transparent);
  color: var(--v2-state-fg-danger);
  font-size: var(--font-size-x-small);
  line-height: var(--line-height-base);
}

.hytim-cards {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: calc(var(--spacing) * 2);
  width: 100%;
}
.hytim-card {
  display: flex;
  flex-direction: column;
  gap: calc(var(--spacing) * 1);
  padding: calc(var(--spacing) * 3);
  border: 1px solid var(--v2-border-border-muted);
  border-radius: var(--radius-lg);
  background: var(--v2-background-bg-layer-01);
  color: var(--v2-text-text-base);
  text-align: left;
  cursor: pointer;
  transition: border-color 120ms ease, background-color 120ms ease;
}
.hytim-card:hover {
  border-color: var(--v2-border-border-base);
  background: var(--v2-background-bg-layer-02);
}
.hytim-card:focus-visible {
  outline: 2px solid var(--v2-border-border-focus);
  outline-offset: 1px;
}
.hytim-card[aria-pressed="true"] {
  border-color: var(--v2-system-accent);
  background: color-mix(in srgb, var(--v2-system-accent) 8%, var(--v2-background-bg-layer-01));
}
.hytim-card-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: calc(var(--spacing) * 2);
  font-size: var(--font-size-base);
  line-height: var(--line-height-compact);
}
.hytim-card-body {
  color: var(--v2-text-text-muted);
  font-size: var(--font-size-x-small);
  line-height: var(--line-height-base);
}
.hytim-card-mark {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: calc(var(--spacing) * 4.5);
  height: calc(var(--spacing) * 4.5);
  flex: none;
  border: 1px solid var(--v2-border-border-base);
  border-radius: 999px;
  color: var(--v2-system-accent);
}
.hytim-card[aria-pressed="true"] .hytim-card-mark {
  border-color: var(--v2-system-accent);
  background: var(--v2-system-accent);
  color: var(--v2-background-bg-base);
}

.hytim-onboarding {
  position: fixed;
  inset: 0;
  z-index: 60;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: calc(var(--spacing) * 6);
  background: color-mix(in srgb, var(--v2-background-bg-base) 84%, transparent);
  backdrop-filter: blur(10px);
  font-family: var(--font-family-sans);
}
.hytim-onboarding-panel {
  display: flex;
  flex-direction: column;
  width: min(880px, 100%);
  max-height: min(720px, calc(100vh - calc(var(--spacing) * 12)));
  overflow: hidden;
  border: 1px solid var(--v2-border-border-base);
  border-radius: var(--radius-popover);
  background: var(--v2-background-bg-layer-01);
  box-shadow: var(--v2-elevation-overlay);
}
.hytim-onboarding-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: calc(var(--spacing) * 4);
  padding: calc(var(--spacing) * 6) calc(var(--spacing) * 6) calc(var(--spacing) * 3);
}
.hytim-onboarding-eyebrow {
  color: var(--v2-text-text-faint);
  font-size: var(--font-size-xx-small);
  letter-spacing: 0.04em;
  text-transform: uppercase;
}
.hytim-onboarding-title {
  margin: calc(var(--spacing) * 1) 0 0;
  color: var(--v2-text-text-base);
  font-size: var(--font-size-x-large);
  font-weight: 600;
  line-height: var(--line-height-tight);
}
.hytim-onboarding-lede {
  margin: calc(var(--spacing) * 1.5) 0 0;
  color: var(--v2-text-text-muted);
  font-size: var(--font-size-small);
  line-height: var(--line-height-base);
  max-width: 34rem;
}
.hytim-onboarding-steps {
  display: flex;
  gap: calc(var(--spacing) * 1.5);
  padding: 0 calc(var(--spacing) * 6);
}
.hytim-onboarding-step {
  height: calc(var(--spacing) * 0.75);
  flex: 1;
  border-radius: 999px;
  background: var(--v2-border-border-muted);
}
.hytim-onboarding-step[data-active="true"] { background: var(--v2-system-accent); }
.hytim-onboarding-body {
  flex: 1;
  overflow-y: auto;
  padding: calc(var(--spacing) * 5) calc(var(--spacing) * 6);
  display: flex;
  flex-direction: column;
  gap: calc(var(--spacing) * 4);
}
.hytim-onboarding-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: calc(var(--spacing) * 3);
  padding: calc(var(--spacing) * 4) calc(var(--spacing) * 6);
  border-top: 1px solid var(--v2-border-border-muted);
  background: var(--v2-background-bg-layer-02);
}
.hytim-onboarding-foot-group {
  display: flex;
  align-items: center;
  gap: calc(var(--spacing) * 2);
}
.hytim-onboarding-link {
  border: 0;
  padding: 0;
  background: transparent;
  color: var(--v2-text-text-faint);
  font-family: var(--font-family-sans);
  font-size: var(--font-size-x-small);
  cursor: pointer;
}
.hytim-onboarding-link:hover { color: var(--v2-text-text-muted); }
.hytim-onboarding-link:focus-visible {
  outline: 2px solid var(--v2-border-border-focus);
  outline-offset: 2px;
  border-radius: var(--radius-xs);
}
.hytim-field {
  display: flex;
  flex-direction: column;
  gap: calc(var(--spacing) * 1.5);
}
.hytim-field-label {
  color: var(--v2-text-text-base);
  font-size: var(--font-size-small);
  line-height: var(--line-height-compact);
}
.hytim-field-help {
  color: var(--v2-text-text-faint);
  font-size: var(--font-size-x-small);
  line-height: var(--line-height-compact);
}
.hytim-identity {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: calc(var(--spacing) * 3);
  padding: calc(var(--spacing) * 4);
  border: 1px solid var(--v2-border-border-muted);
  border-radius: var(--radius-lg);
  background: var(--v2-background-bg-layer-02);
}
.hytim-identity-value {
  color: var(--v2-text-text-base);
  font-size: var(--font-size-base);
  line-height: var(--line-height-compact);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.hytim-identity-label {
  color: var(--v2-text-text-faint);
  font-size: var(--font-size-xx-small);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
.hytim-list {
  display: flex;
  flex-direction: column;
  gap: calc(var(--spacing) * 2);
}
.hytim-list-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: calc(var(--spacing) * 3);
  padding: calc(var(--spacing) * 2.5) calc(var(--spacing) * 3);
  border: 1px solid var(--v2-border-border-muted);
  border-radius: var(--radius-md);
  background: var(--v2-background-bg-layer-02);
}
.hytim-list-text {
  display: flex;
  flex-direction: column;
  gap: calc(var(--spacing) * 0.5);
  min-width: 0;
}
.hytim-list-title {
  color: var(--v2-text-text-base);
  font-size: var(--font-size-small);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.hytim-list-detail {
  color: var(--v2-text-text-muted);
  font-size: var(--font-size-x-small);
}
.hytim-trial {
  display: flex;
  flex-direction: column;
  gap: calc(var(--spacing) * 2);
  padding: calc(var(--spacing) * 3);
  border: 1px solid var(--v2-border-border-muted);
  border-radius: var(--radius-md);
  background: var(--v2-background-bg-layer-02);
}
.hytim-trial-line {
  display: grid;
  grid-template-columns: 6rem minmax(0, 1fr);
  gap: calc(var(--spacing) * 2);
  color: var(--v2-text-text-muted);
  font-size: var(--font-size-x-small);
  line-height: var(--line-height-compact);
}
.hytim-trial-sender {
  color: var(--v2-text-text-base);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.hytim-preview {
  display: grid;
  grid-template-columns: 7rem minmax(0, 1fr);
  gap: calc(var(--spacing) * 2);
  font-size: var(--font-size-small);
  line-height: var(--line-height-base);
}
.hytim-preview-key { color: var(--v2-text-text-muted); }
.hytim-preview-value { color: var(--v2-text-text-base); }
`
