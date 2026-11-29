/** @jsxImportSource react */
import { Button } from "@aicraft/ui/button";
import { TextShimmer } from "@aicraft/ui/text-shimmer";
import { useLanguage } from "@/runtime/i18n/language";
export function ConsoleAuthorization(props: {
  /** Undefined until the server returns the sign-in attempt. */
  code: string | undefined;
  browserFailed: boolean;
  copied: boolean;
  copyFailed: boolean;
  onOpen: () => void;
  onCopy: () => void;
}) {
  const language = useLanguage();
  return <div data-component="console-authorization" className="flex flex-col gap-5 text-[15px] leading-5 text-v2-text-text-muted">
      <p>
        {language.t(props.browserFailed ? "provider.connect.console.browserFailed" : "provider.connect.console.instructions")}
      </p>
      <div className="flex flex-col gap-2">
        <div className="font-medium text-v2-text-text-base">{language.t("provider.connect.console.deviceCode")}</div>
        {props.code ? <>
              <div dir="ltr" role="group" aria-label={language.t("provider.connect.console.deviceCode.label", {
          props.code: props.code
        })} className="flex max-w-full gap-1 self-start font-mono text-xl font-[530] text-v2-text-text-base tabular-nums">
                {props.code.split("").map(character => <span aria-hidden="true" className={character === "-" ? "mx-1 flex h-12 items-center text-v2-text-text-muted" : "flex h-12 w-8 items-center justify-center rounded-md border border-v2-border-border-base bg-v2-background-bg-layer-02"}>
                      {character}
                    </span>)}
              </div>
              <p role="status">
                <TextShimmer text={language.t("provider.connect.console.waiting")} active />
              </p>
            </> : <p role="status" className="flex h-12 items-center">
              <TextShimmer text={language.t("provider.connect.console.openingBrowser")} active />
            </p>}
      </div>
      <div data-component="console-browser-fallback" className="flex min-h-7 flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-v2-text-text-faint">{language.t("provider.connect.console.browserHint")}</span>
        <Button variant="ghost-muted" disabled={!props.code} onClick={props.onCopy}>
          {language.t(props.copied ? "provider.connect.console.linkCopied" : "provider.connect.console.copyLink")}
        </Button>
        {(props.browserFailed || props.copyFailed) && <Button variant="ghost" onClick={props.onOpen}>
            {language.t("provider.connect.console.openAgain")}
          </Button>}
      </div>
      {props.copyFailed && <p role="alert">{language.t("provider.connect.console.copyFailed")}</p>}
    </div>;
}
