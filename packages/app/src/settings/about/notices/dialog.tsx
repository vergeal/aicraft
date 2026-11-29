/** @jsxImportSource react */
import { Dialog, DialogBody, DialogHeader, DialogTitleGroup } from "@aicraft/ui/dialog"
import { useLanguage } from "@/runtime/i18n/language"
import { ExternalLink } from "@/runtime/platform/external-link"
import { fonts } from "./fonts"
import { crateNotices, notices } from "./notices"
const licenseOf = new Map(crateNotices.texts.map((text) => [text.id, text.license]))
const texts = crateNotices.texts.map((text) => ({
  ...text,
  // Two versions of one crate (hashbrown) read as one name.
  crates: [...new Set(crateNotices.crates.filter((crate) => crate.texts.includes(text.id)).map((crate) => crate.name))],
}))
export default function DialogThirdPartyNotices() {
  const language = useLanguage()
  return (
    <Dialog size="large">
      <DialogHeader>
        <DialogTitleGroup
          title={language.t("settings.about.notices.title")}
          description={language.t("settings.about.notices.description")}
        />
      </DialogHeader>
      <DialogBody flush>
        <div className="settings-notices-scroll" data-scrollable>
          <div className="settings-notices">
            {notices.map((entry) => (
              <section className="settings-notice">
                <div className="settings-notice-heading">
                  <ExternalLink href={entry.url}>{entry.name}</ExternalLink>
                  <span>{entry.license}</span>
                </div>
                <p>{entry.detailKey ? language.t(entry.detailKey) : entry.detail}</p>
                {entry.notice && <pre>{entry.notice}</pre>}
                <details>
                  <summary>{language.t("settings.about.notices.license")}</summary>
                  <pre>{entry.text}</pre>
                </details>
              </section>
            ))}
            <section className="settings-notice settings-crates">
              <h3 className="settings-notice-heading">{language.t("settings.about.notices.fonts.title")}</h3>
              <p>{language.t("settings.about.notices.fonts.description")}</p>
              <ul className="settings-crate-list">
                {fonts.families.map((family) => (
                  <li className="settings-crate">
                    <div className="settings-crate-heading">
                      <ExternalLink href={family.url}>{family.name}</ExternalLink>
                    </div>
                    <p>{family.copyright.join("\n")}</p>
                  </li>
                ))}
              </ul>
              <details>
                <summary>SIL Open Font License 1.1</summary>
                <pre>{fonts.license}</pre>
              </details>
            </section>
            <section className="settings-notice settings-crates">
              <h3 className="settings-notice-heading">{language.t("settings.about.notices.crates.title")}</h3>
              <p>{language.t("settings.about.notices.crates.description")}</p>
              <h4>{language.t("settings.about.notices.crates.licenses")}</h4>
              {texts.map((text) => (
                <details>
                  <summary>
                    {text.title}
                    <span>{language.plural("settings.about.notices.crates.count", text.crates.length)}</span>
                  </summary>
                  <p>
                    {language.rich("settings.about.notices.crates.appliesTo", {
                      names: language.list(text.crates),
                    })}
                  </p>
                  <pre>{text.text}</pre>
                </details>
              ))}
              {/* The crate rows are reference material: folded so the license texts above stay reachable. */}
              <details>
                <summary>{language.plural("settings.about.notices.crates.count", crateNotices.crates.length)}</summary>
                <ul className="settings-crate-list">
                  {crateNotices.crates.map((crate) => {
                    const applied = new Set(crate.texts.map((id) => licenseOf.get(id)))
                    return (
                      <li className="settings-crate">
                        <div className="settings-crate-heading">
                          <span>
                            <ExternalLink href={crate.repository}>{crate.name}</ExternalLink> {crate.version}
                          </span>
                          <span>
                            {crate.license
                              .split(/([\s()]+)/)
                              .map((part) => (applied.has(part) ? <strong>{part}</strong> : part))}
                          </span>
                        </div>
                        <p>{crate.copyright.join("\n")}</p>
                      </li>
                    )
                  })}
                </ul>
              </details>
            </section>
          </div>
        </div>
      </DialogBody>
    </Dialog>
  )
}
