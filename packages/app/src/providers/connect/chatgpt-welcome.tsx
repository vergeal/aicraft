import { Button } from "@aicraft/ui/button"
import { useDialog } from "@aicraft/ui/context/dialog"
import { Dialog, DialogTitle } from "@aicraft/ui/dialog"
import { ProviderIcon } from "@aicraft/ui/provider-icon"
import { useLanguage } from "@/runtime/i18n/language"
import { ExternalLink } from "@/runtime/platform/external-link"

export function DialogChatGPTPlanWelcome() {
  const dialog = useDialog()
  const language = useLanguage()

  return (
    <Dialog fit containerClass="!w-[min(calc(100vw_-_32px),390px)] !rounded-xl">
      <div className="flex w-full flex-col items-center px-8 pb-8 pt-9 text-center [font-family:var(--v2-font-family-sans)]">
        <ProviderIcon id="openai" className="!size-12 text-v2-icon-icon-base" aria-hidden="true" />
        <div className="mt-6 max-w-[270px] text-[22px] font-[530] leading-7 tracking-[-0.3px] text-v2-text-text-base">
          <DialogTitle>
            <bdi dir="auto">{language.t("provider.connect.chatgptWelcome.title")}</bdi>
          </DialogTitle>
        </div>
        <p className="mt-3 text-[15px] leading-5 text-v2-text-text-muted">
          <bdi dir="auto">{language.t("provider.connect.chatgptWelcome.description")}</bdi>
        </p>
        <ExternalLink
          href="https://chatgpt.com/settings/usage"
          dir="auto"
          className="mt-1 rounded-sm text-[15px] leading-5 text-v2-text-text-muted underline-offset-2 hover:text-v2-text-text-base focus-visible:outline focus-visible:outline-2"
        >
          {language.t("provider.connect.chatgptWelcome.usage")}
        </ExternalLink>
        <Button variant="contrast" size="large" className="mt-8 w-full" autoFocus onClick={() => dialog.close()}>
          {language.t("provider.connect.chatgptWelcome.confirm")}
        </Button>
      </div>
    </Dialog>
  )
}
