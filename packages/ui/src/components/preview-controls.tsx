/** @jsxImportSource react */
import { Icon } from "@aicraft/ui/icon"
import { IconButton } from "@aicraft/ui/icon-button"
import { Tooltip } from "@aicraft/ui/tooltip"
import { useI18n } from "../context/i18n"
import "./preview-controls.css"

export function PreviewControls(props: {
  onZoomIn: () => void
  onZoomOut: () => void
  onFit: () => void
  disabled?: boolean
  zoomInDisabled?: boolean
  zoomOutDisabled?: boolean
}) {
  const i18n = useI18n()

  return (
    <div data-component="preview-controls" role="group" aria-label={i18n.t("ui.preview.controls")}>
      <Tooltip value={<span>{i18n.t("ui.preview.zoomIn")}</span>} placement="top">
        <IconButton
          variant="ghost-muted"
          size="large"
          aria-label={i18n.t("ui.preview.zoomIn")}
          disabled={props.disabled || props.zoomInDisabled}
          onClick={props.onZoomIn}
          icon={<Icon name="outline-magnifier-plus" size="normal" />}
        />
      </Tooltip>
      <span data-slot="preview-controls-divider" aria-hidden />
      <Tooltip value={<span>{i18n.t("ui.preview.zoomOut")}</span>} placement="top">
        <IconButton
          variant="ghost-muted"
          size="large"
          aria-label={i18n.t("ui.preview.zoomOut")}
          disabled={props.disabled || props.zoomOutDisabled}
          onClick={props.onZoomOut}
          icon={<Icon name="outline-magnifier-minus" size="normal" />}
        />
      </Tooltip>
      <span data-slot="preview-controls-divider" aria-hidden />
      <Tooltip value={<span>{i18n.t("ui.preview.fit")}</span>} placement="top">
        <IconButton
          variant="ghost-muted"
          size="large"
          aria-label={i18n.t("ui.preview.fit")}
          disabled={props.disabled}
          onClick={props.onFit}
          icon={<Icon name="outline-expand" size="normal" />}
        />
      </Tooltip>
    </div>
  )
}
