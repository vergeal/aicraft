/** @jsxImportSource react */
import { Icon } from "@aicraft/ui/icon"
import { Loader } from "@aicraft/ui/loader"
import { useLanguage } from "@/runtime/i18n/language"
import { selectServerIndicator, type ServerHealth } from "@/runtime/server/health-machine"
export function ServerHealthIndicator(props: { health?: ServerHealth }) {
  const language = useLanguage()
  const indicator = selectServerIndicator(props.health)
  // The dot alone cannot carry the state: keep the same five outcomes readable without color or sight.
  return indicator === "auth" ? (
    <span
      role="status"
      aria-label={language.t("server.status.authentication")}
      title={language.t("server.status.authentication")}
      className="inline-flex h-[18px] w-4 shrink-0 self-start items-center justify-center text-v2-icon-icon-muted"
    >
      <Icon name="lock" size="small" className="shrink-0" />
    </span>
  ) : indicator === "connecting" ? (
    <span
      role="status"
      aria-label={language.t("server.status.connecting")}
      title={language.t("server.status.connecting")}
      className="inline-flex h-[18px] w-4 shrink-0 self-start items-center justify-center text-v2-icon-icon-muted"
    >
      <Loader className="size-3 shrink-0" />
    </span>
  ) : indicator === "incompatible" ? (
    <span
      role="status"
      aria-label={language.t("server.status.incompatible")}
      title={language.t("server.status.incompatible")}
      className="inline-flex h-[18px] w-4 shrink-0 self-start items-center justify-center"
    >
      <Icon name="warning" size="small" className="shrink-0 text-icon-warning-base" />
    </span>
  ) : null
}
