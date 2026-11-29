/** @jsxImportSource react */
import { useEffect, useState } from "react"
import { useResource } from "@aicraft/ui/use-resource";
import { useDialog } from "@aicraft/ui/context/dialog";
import { Tooltip } from "@aicraft/ui/tooltip";
import { Icon } from "@aicraft/ui/icon";
import { useLanguage } from "@/runtime/i18n/language";
import { usePlatform } from "@/runtime/platform/platform";
import { ExternalLink } from "@/runtime/platform/external-link";
import { useCommand } from "@/shell/commands/command";
import { showToast } from "@/shell/notifications/toast";
import legal from "./legal.svg";
import { AnimatedWordmark } from "./animated-wordmark";
import { FALLBACK_OTHER_CONTRIBUTORS, loadOtherContributorCount } from "./contributors";
const writers = ["thdxr", "adamdotdev", "rekram1-node", "kitlangton", "iamdavidhill", "jayair", "fwang", "brendonovich", "nexxeln", "hona", "kommander", "jlongster", "vimtor", "r44vcorp", "simonklee", "arvsrn"] as const;
const illustrators = ["usrnk1", "ludvigrask_", "arvsrn", "iamdavidhill"] as const;
export function SettingsAbout(props: {
  active: boolean;
}) {
  const language = useLanguage();
  const platform = usePlatform();
  const dialog = useDialog();
  const command = useCommand();
  const [copy, setCopy] = useState({
    pending: false,
    copied: false,
    forceCopied: false
  });
  // The build stamps its version in; a dev build has none and names itself instead.
  const version = platform.version ?? language.t("settings.about.devVersion");
  // `latest` is undefined until the first answer, so the fallback count stands
  // in for it: the credit line keeps a real number instead of an empty slot.
  const [otherContributors] = useResource(props.active ? true : undefined, () =>
    loadOtherContributorCount(platform.fetch ?? fetch),
  );
  const contributorCount = otherContributors.latest ?? FALLBACK_OTHER_CONTRIBUTORS;
  useEffect(() => {
    if (!copy.copied) return;
    const close = setTimeout(() => setCopy((d) => ({ ...d, forceCopied: false })), 2000);
    const reset = setTimeout(() => setCopy((d) => ({ ...d, copied: false })), 2120);
    useEffect(() => {
      return () => {
        clearTimeout(close);
        clearTimeout(reset);
      };
    }, []);
  }, []);
  const copyVersion = async () => {
    if (copy.pending) return;
    setCopy({ pending: true, copied: false, forceCopied: false });

    // The clipboard copies the raw version, so it can be pasted into an issue as is. On a plain-HTTP LAN
    // origin `navigator.clipboard` is undefined, so the write can be missing rather than failing; report
    // that through the same toast. Wrapping the call keeps a synchronous throw inside the chain.
    await Promise.resolve().then(() => {
      const written = platform.writeClipboardText?.(version) ?? navigator.clipboard?.writeText(version);
      if (!written) throw new Error("clipboard unavailable");
      return written;
    }).then(() => setCopy((d) => ({ ...d, copied: true, forceCopied: true }))).catch(() => showToast({
      variant: "error",
      title: language.t("settings.about.copyVersionFailed")
    })).finally(() => setCopy((d) => ({ ...d, pending: false })));
  };
  const credit = (name: string) => <bdi dir="ltr">
      <ExternalLink href={profile(name)}>{name}</ExternalLink>
    </bdi>;
  const writerCredits = () => [...writers.map(credit), <ExternalLink href="https://github.com/anomalyco/opencode/graphs/contributors">
      {language.plural("settings.about.otherContributor", contributorCount, {
      count: contributorCount
    })}
    </ExternalLink>];
  const showNotices = async () => {
    // The license texts load only when someone reads them.
    const loaded = await import("./notices/dialog").catch(() => undefined);
    if (!loaded) {
      showToast({
        variant: "error",
        title: language.t("settings.about.notices.loadFailed")
      });
      return;
    }
    void dialog.show(() => <loaded.default />);
  };
  return <div className="settings-about-content">
      <div className="settings-about-intro">
        <div className="settings-about-version-line">
          <Tooltip value={language.t(copy.copied ? "common.copied" : "ui.message.copy")} placement="top" forceOpen={copy.forceCopied ? true : undefined}>
            <button type="button" className="settings-about-version disabled:opacity-60" disabled={copy.pending} aria-label={language.t("settings.about.copyVersion", {
            version: version
          })} onClick={() => void copyVersion()}>
              <span>
                {language.rich("settings.about.version", {
                version: <bdi dir="ltr">{version}</bdi>
              })}
              </span>
              {/* Without a copy glyph the pill reads as static text rather than a button. */}
              <Icon name="outline-copy" size="small" className="size-3 shrink-0 opacity-60" aria-hidden="true" />
            </button>
          </Tooltip>
          <Tooltip value={language.t("settings.about.checkUpdates")} placement="top">
            <button type="button" className="settings-about-link" onClick={() => command.trigger("updater.check")}>
              {language.t("settings.about.checkUpdates")}
            </button>
          </Tooltip>
        </div>
        <p>{language.t("settings.about.license")}</p>
      </div>

      <AnimatedWordmark active={props.active} />

      <div className="settings-about-credits">
        <p>
          {language.rich("settings.about.writtenByNames", {
          names: language.list(writerCredits())
        })}
        </p>
        <p>
          {language.rich("settings.about.illustratedByNames", {
          names: language.list(illustrators.map(credit))
        })}
        </p>
      </div>

      <div className="settings-about-publication">
        <p>{language.t("settings.about.firstPublished")}</p>
        <p>{language.t("settings.about.firstIllustrated")}</p>
      </div>

      <p className="settings-about-faint">
        <ExternalLink href="https://opencode.ai">
          <bdi dir="ltr">{language.t("settings.about.website")}</bdi>
        </ExternalLink>
      </p>

      <div className="settings-about-details">
        <p>{language.t("settings.about.description")}</p>
        <p>{language.t("settings.about.trademark")}</p>
        <p>
          <button type="button" className="settings-about-link" onClick={() => void showNotices()}>
            {language.t("settings.about.notices.title")}
          </button>
        </p>
      </div>

      <p>{language.t("settings.about.tagline")}</p>
      <img className="settings-about-legal" src={legal} alt="" />
      <div className="settings-about-copyright">
        <p>{language.t("settings.about.copyright")}</p>
        {/* Masked rather than drawn: the brush's own ink is a fixed grey, which reads on one scheme only. */}
        <span className="settings-about-anomaly-brush" aria-hidden="true" />
      </div>
    </div>;
}
function profile(name: string) {
  if (name === "r44vcorp") return "https://github.com/R44VC0RP";
  if (name === "ludvigrask_") return "https://x.com/ludvigrask_";
  return `https://github.com/${name}`;
}