/** @jsxImportSource react */
import { clsx } from "clsx"
import { Icon } from "@aicraft/ui/icon"
import type { IconName } from "@aicraft/ui/icons/catalog"
import { useLanguage } from "@/runtime/i18n/language"
import type { ModelUsageLabel } from "@/usage/model"
import type { ModelSelection } from "./selection"
import { ProviderModelIcon } from "./provider-group"
type ModelInfo = NonNullable<ReturnType<ModelSelection["current"]>>
type Input = keyof ModelInfo["capabilities"]["input"]
const inputs: Input[] = ["text", "image", "pdf", "audio", "video"]
const inputIcons: Record<Input, IconName> = {
  text: "outline-text",
  image: "outline-photo",
  pdf: "file-document",
  audio: "outline-audio",
  video: "outline-video",
}
export function ModelDetails(props: {
  model: ModelInfo
  provider: string
  compact?: boolean
  standalone?: boolean
  /** What the member's Console budgets leave for the model. */
  usage?: ModelUsageLabel
}) {
  const language = useLanguage()
  const input = () => inputs.filter((type) => props.model.capabilities.input[type])
  const modalities = () =>
    inputs.filter((type) => props.model.capabilities.input[type] || props.model.capabilities.output[type])
  const label = (type: Input) => language.t(`model.details.input.${type}`)
  const summary = () =>
    new Intl.ListFormat(language.intl(), {
      style: "short",
      type: "unit",
    }).format([
      ...input().map(label),
      ...(props.model.capabilities.toolcall ? [language.t("model.details.tools")] : []),
    ])
  return props.compact ? (
    <div
      className="px-3 py-2 text-[13px] font-[400] leading-5 text-v2-text-text-muted"
      className={clsx({
        "border-t border-v2-border-border-muted": !props.standalone,
      })}
    >
      <bdi className="block">
        {language.t("model.details.summary", {
          provider: props.provider,
          context: new Intl.NumberFormat(language.intl(), {
            notation: "compact",
            maximumFractionDigits: 0,
            roundingMode: "trunc",
          }).format(props.model.limit.context),
        })}
      </bdi>
      {summary() && <div>{summary()}</div>}
      {props.usage && (
        <div
          className={clsx({
            "text-v2-state-fg-danger": props.usage.reached,
          })}
        >
          {language.t("model.details.usage", {
            label: props.usage.label,
            time: props.usage.resets,
          })}
        </div>
      )}
    </div>
  ) : (
    <div className="w-[188px] max-w-[calc(100vw-24px)] font-[400] text-v2-text-text-muted">
      <div className="border-b-[0.5px] border-v2-border-border-base py-0.5">
        <div className="flex h-6 min-w-0 items-center gap-1.5 px-2">
          <ProviderModelIcon provider={props.model.provider} className="!size-3.5 shrink-0" />
          <bdi className="min-w-0 truncate font-[530]">{props.model.name}</bdi>
        </div>
      </div>
      <div className="flex flex-col gap-1.5 py-1">
        <dl>
          <div className="flex h-6 min-w-0 items-center gap-2 px-2">
            <dt className="min-w-0 flex-1 truncate font-[530] text-v2-text-text-faint">
              {language.t("model.tooltip.provider")}
            </dt>
            <dd className="min-w-0 truncate text-end">
              <bdi>{props.provider}</bdi>
            </dd>
          </div>
          <div className="flex h-6 min-w-0 items-center gap-2 px-2">
            <dt className="min-w-0 flex-1 truncate font-[530] text-v2-text-text-faint">
              {language.t("model.tooltip.context.label")}
            </dt>
            <dd className="shrink-0">{props.model.limit.context.toLocaleString(language.intl())}</dd>
          </div>
        </dl>
        {props.usage && (
          <>
            <div className="mx-2 border-t-[0.5px] border-v2-border-border-base" />
            <dl>
              <div className="flex h-6 min-w-0 items-center gap-2 px-2">
                <dt className="min-w-0 flex-1 truncate font-[530] text-v2-text-text-faint">
                  {language.t("model.details.left")}
                </dt>
                <dd
                  className="shrink-0 tabular-nums"
                  className={clsx({
                    "text-v2-state-fg-danger": props.usage.reached,
                  })}
                >
                  {props.usage.reached ? props.usage.label : props.usage.left}
                </dd>
              </div>
              <div className="flex h-6 min-w-0 items-center gap-2 px-2">
                <dt className="min-w-0 flex-1 truncate font-[530] text-v2-text-text-faint">
                  {language.t("model.details.resets")}
                </dt>
                <dd className="min-w-0 truncate text-end">{props.usage.resets}</dd>
              </div>
            </dl>
          </>
        )}
        <div className="mx-2 border-t-[0.5px] border-v2-border-border-base" />
        <dl>
          {modalities().map((type) => (
            <div className="flex h-6 min-w-0 items-center gap-1.5 px-2">
              <Icon name={inputIcons[type]} size="small" className="shrink-0 text-v2-icon-icon-muted" />
              <dt className="min-w-0 flex-1 truncate font-[530] text-v2-text-text-faint">{label(type)}</dt>
              <dd className="shrink-0">
                {props.model.capabilities.input[type] && props.model.capabilities.output[type]
                  ? language.t("model.details.inputOutput")
                  : props.model.capabilities.input[type]
                    ? language.t("model.details.input")
                    : language.t("model.details.output")}
              </dd>
            </div>
          ))}
          {props.model.capabilities.reasoning && (
            <div className="flex h-6 min-w-0 items-center gap-1.5 px-2">
              <Icon name="outline-brain" size="small" className="shrink-0 text-v2-icon-icon-muted" />
              <dt className="min-w-0 flex-1 truncate font-[530] text-v2-text-text-faint">
                {language.t("model.tooltip.reasoning")}
              </dt>
              <dd className="flex shrink-0">
                <Icon
                  name="check"
                  className="text-v2-icon-icon-muted"
                  aria-label={language.t("model.details.supported")}
                  aria-hidden={false}
                />
              </dd>
            </div>
          )}
          {props.model.capabilities.toolcall && (
            <div className="flex h-6 min-w-0 items-center gap-1.5 px-2">
              <Icon name="outline-console" size="small" className="shrink-0 text-v2-icon-icon-muted" />
              <dt className="min-w-0 flex-1 truncate font-[530] text-v2-text-text-faint">
                {language.t("model.details.tools")}
              </dt>
              <dd className="flex shrink-0">
                <Icon
                  name="check"
                  className="text-v2-icon-icon-muted"
                  aria-label={language.t("model.details.supported")}
                  aria-hidden={false}
                />
              </dd>
            </div>
          )}
        </dl>
      </div>
    </div>
  )
}
