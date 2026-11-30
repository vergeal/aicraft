import { Button } from "@aicraft/ui/button"
import { useDialog } from "@aicraft/ui/context/dialog"
import { Dialog, DialogTitle } from "@aicraft/ui/dialog"
import { ProviderIcon } from "@aicraft/ui/provider-icon"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"

export function DialogChatGPTUsageLimit() {
  const dialog = useDialog()
  const language = useLanguage()
  const platform = usePlatform()

  return (
    <Dialog fit containerClass="!w-[min(calc(100vw_-_32px),390px)] !rounded-xl">
      <div className="flex w-full flex-col items-center px-8 pb-8 pt-9 text-center [font-family:var(--v2-font-family-sans)]">
        <ProviderIcon id="openai" className="!size-12 text-v2-icon-icon-base" aria-hidden="true" />
        <div className="mt-6 max-w-[270px] text-[22px] font-[530] leading-7 tracking-[-0.3px] text-v2-text-text-base">
          <DialogTitle>
            <bdi dir="auto">{language.t("provider.connect.chatgptUsageLimit.title")}</bdi>
          </DialogTitle>
        </div>
        <p className="mt-3 text-[15px] leading-5 text-v2-text-text-muted">
          <bdi dir="auto">{language.t("provider.connect.chatgptUsageLimit.description")}</bdi>
        </p>
        <Button
          variant="contrast"
          size="large"
          className="mt-8 w-full"
          autoFocus
          onClick={() => {
            platform.openExternal("https://chatgpt.com/settings/usage")
            dialog.close()
          }}
        >
          {language.t("provider.connect.chatgptUsageLimit.manage")}
        </Button>
        <Button
          variant="ghost"
          size="large"
          className="mt-2 w-full"
          onClick={() => dialog.close()}
        >
          {language.t("provider.connect.chatgptUsageLimit.close")}
        </Button>
      </div>
    </Dialog>
  )
}
