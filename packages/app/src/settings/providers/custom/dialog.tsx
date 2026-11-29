/** @jsxImportSource react */
import { Button } from "@aicraft/ui/button"
import { Checkbox } from "@aicraft/ui/checkbox"
import { Dialog, DialogBody, DialogFooter, DialogHeader, DialogTitleGroup } from "@aicraft/ui/dialog"
import { useDialog } from "@aicraft/ui/context/dialog"
import { Icon } from "@aicraft/ui/icon"
import { Loader } from "@aicraft/ui/loader"
import { MenuScroll } from "@aicraft/ui/menu-scroll"
import { TextField } from "@aicraft/ui/text-field"
import { Predicate } from "effect"
import { useEffect, useMemo } from "react"
import { createStore } from "@aicraft/ui/react"
import { useLanguage } from "@/runtime/i18n/language"
import { useServerSDK } from "@/runtime/server/client"
import { formatServerError } from "@/runtime/server/errors"
import { showToast } from "@/shell/notifications/toast"
import type { ExperimentalConfigUpdateInput } from "@aicraft/client/promise"
import { ProviderAccountList } from "../account-list"
import { useProviderAccountActions } from "../account-actions"
import type { ProviderAccount } from "../accounts"
import { baseURLError, detailsValid, idError, modelsError, providerConfig, type CustomProviderDraft } from "./draft"
import {
  busy,
  canSubmit,
  closed,
  transition,
  type CustomProviderEffect,
  type CustomProviderEvent,
  type CustomProviderState,
} from "./machine"

// oxlint-disable anti-slop/no-unsafe-dictionary-type -- the config JSON owns these provider maps; the editor
// forwards them untouched and reads only baseURL and the model ids.
type CustomProviderInfo = {
  id: string
  name?: string
  baseURL?: string
  models: readonly string[]
  info?: {
    settings?: Readonly<Record<string, unknown>>
    models?: Readonly<Record<string, unknown>>
  }
}
type ProviderPatch = NonNullable<NonNullable<ExperimentalConfigUpdateInput["providers"]>[string]>

/**
 * Creates or edits one custom OpenAI-compatible provider. The endpoint is written to the global configuration and the
 * key to the credential store, so the two never mix.
 */
export function DialogCustomProvider(props: {
  directory?: string
  /** Omitted for a new provider. */
  provider?: CustomProviderInfo
  /**
   * The key an edited provider already stores. Discovery borrows it while the key field stays empty, the same way an
   * unchanged field keeps the stored key on save. It is never written into the draft or shown in the field.
   */
  existingApiKey?: string
  /**
   * True while the credential list that supplies `existingApiKey` is still loading. Discovery would otherwise go out
   * without the stored key and come back as an invalid key, which is the wrong thing to tell the user.
   */
  existingKeyLoading?: boolean
  /** Every provider ID the configuration already declares. */
  taken: readonly string[]
  /**
   * The accounts this provider already stores. Accounts belong to the provider, not to the form: they are listed and
   * changed here so the row's menu does not have to hold a second, denser account surface.
   */
  accounts?: {
    integrationID: string
    activeID?: string
    items: readonly ProviderAccount[]
  }
  /** The stored secret per account, so each row can mask it and reveal it on request. */
  accountSecret?: (account: ProviderAccount) => string | undefined
  /** Adds an account with a name and a key without leaving the sheet. */
  onCreateAccount?: (input: { label: string; key: string }) => Promise<boolean>
  /** A credential change makes the list that supplies `existingApiKey` stale, so the caller reloads it. */
  onAccountChanged?: () => void
}) {
  const language = useLanguage()
  const dialog = useDialog()
  const server = useServerSDK()
  const context = {
    taken: props.taken,
  }
  const mode = props.provider ? "edit" : "create"

  // A signal, not a store: the machine returns a whole new state for each event, and a store write would merge the
  // previous variant's keys into the next one.
  const [state, setState] = createSignal<CustomProviderState>(
    transition(
      closed,
      props.provider
        ? {
            type: "open.edit",
            attempt: 1,
            provider: {
              id: props.provider.id,
              name: props.provider.name ?? props.provider.id,
              baseURL: props.provider.baseURL ?? "",
              models: props.provider.models,
            },
          }
        : {
            type: "open.create",
            attempt: 1,
          },
      context,
    ).state,
  )
  const dispatch = (event: CustomProviderEvent) => {
    const result = transition(state, event, context)
    setState(result.state)
    result.effects.forEach(run)
  }
  const draft = () => {
    const current = state
    return current.type === "editing" || current.type === "saving" ? current.draft : undefined
  }
  const error = () => {
    const current = state
    return current.type === "editing" ? current.error : undefined
  }

  // A save keeps what discovery already fetched: the model list stays on screen while the request runs instead of
  // collapsing to the empty state and jumping the sheet's height.
  const discovery = () => {
    const current = state
    return current.type === "editing" || current.type === "saving"
      ? current.discovery
      : ({
          type: "idle",
        } as const)
  }

  // The machine only records that discovery failed; the reason belongs to the request that produced it.
  const [discoveryError, setDiscoveryError] = createStore<{
    message?: string
  }>({})

  // An edit borrows the stored key for discovery, so a fetch started before that key loads would go out anonymous and
  // be reported as a bad key. A key the user already typed needs no wait.
  const keyPending = () => mode === "edit" && props.existingKeyLoading === true && !draft()?.apiKey
  const run = (effect: CustomProviderEffect) => {
    if (effect.type === "discover.run") {
      const attempt = effect.attempt
      setDiscoveryError("message", undefined)
      void server.api.experimental.provider
        .models({
          baseURL: effect.baseURL,
          apiKey: effect.apiKey ?? props.existingApiKey,
        })
        .then((models) =>
          dispatch({
            type: "discover.succeeded",
            attempt,
            models,
          }),
        )
        .catch((cause: unknown) => {
          const message = discoveryFailure(cause, language)
          setDiscoveryError("message", message)
          dispatch({
            type: "discover.failed",
            attempt,
            message,
          })
        })
      return
    }
    if (effect.type === "save.run") {
      const attempt = effect.attempt
      const saved = effect.draft
      void server.api.experimental.config
        .update({
          providers: {
            // SAFETY: providerConfig builds the entry from the validated draft plus the untouched config maps, in
            // the shape the config update endpoint declares for a custom provider.
            [saved.id]: providerConfig(saved, props.provider?.info) as ProviderPatch,
          },
        })
        .then(() => {
          if (!saved.apiKey) return
          return connectKey(server, props.directory, saved.id, saved.apiKey)
        })
        .then(
          () =>
            dispatch({
              type: "submit.succeeded",
              attempt,
            }),
          (cause: unknown) =>
            dispatch({
              type: "submit.failed",
              attempt,
              message: formatServerError(cause, language.t),
            }),
        )
      return
    }

    // This dialog cannot produce a delete effect; the delete confirmation owns that lifecycle.
    if (effect.type === "delete.run") return
    const name = effect.providerName
    if (effect.type === "toast.created")
      showToast({
        variant: "success",
        icon: "circle-check",
        title: language.t("settings.providers.custom.toast.created.title", {
          provider: name,
        }),
        description: language.t("settings.providers.custom.toast.created.description"),
      })
    if (effect.type === "toast.saved")
      showToast({
        variant: "success",
        icon: "circle-check",
        title: language.t("settings.providers.custom.toast.saved", {
          provider: name,
        }),
      })
    if (effect.type === "toast.deleted")
      showToast({
        variant: "success",
        icon: "circle-check",
        title: language.t("settings.providers.custom.toast.deleted", {
          provider: name,
        }),
      })
    dialog.close()
  }
  const set = (patch: Partial<CustomProviderDraft>) =>
    dispatch({
      type: "draft.changed",
      patch,
    })

  // Accounts save as they are changed: they are not part of the form, whose Cancel leaves them untouched.
  const accountActions = useProviderAccountActions(() => props.directory)
  const [accountBusy, setAccountBusy] = createSignal<string>()
  const [closeWhenEmpty, setCloseWhenEmpty] = createSignal(false)
  const providerName = () => props.provider?.name ?? props.provider?.id ?? ""
  useEffect(() => {
    if (!closeWhenEmpty) return

    // Removing the last account deletes the provider, so the accounts prop can disappear instead of becoming empty.
    if (!props.accounts || props.accounts.items.length === 0) dialog.close()
  }, [closeWhenEmpty])
  const switchAccount = async (account: ProviderAccount) => {
    const accounts = props.accounts
    if (!accounts || accounts.activeID === account.id || accountBusy) return
    setAccountBusy(account.id)
    await accountActions.activate({
      integrationID: accounts.integrationID,
      provider: providerName(),
      account,
    })
    props.onAccountChanged?.()
    setAccountBusy(undefined)
  }
  const removeAccount = async (account: ProviderAccount) => {
    const accounts = props.accounts
    if (!accounts) return
    const final = accounts.items.length === 1
    setAccountBusy(account.id)
    if (final) setCloseWhenEmpty(true)
    await accountActions.remove({
      integrationID: accounts.integrationID,
      provider: providerName(),
      account,
      final,
    })
    props.onAccountChanged?.()
    setAccountBusy(undefined)
  }
  const [manual, setManual] = createSignal("")
  // A field only complains after the user leaves it: an empty form on open is not an error yet.
  const [touched, setTouched] = createStore({
    id: false,
    baseURL: false,
  })
  const models = useMemo(() => draft()?.models ?? [], [])
  const discovered = useMemo(() => {
    const result = discovery()
    return result.type === "ready" ? result.models : []
  }, [])

  // The search only narrows what the endpoint returned; it never hides a selection the user already made.
  const [query, setQuery] = createSignal("")
  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return discovered
    return discovered.filter(
      (model) => model.id.toLowerCase().includes(needle) || model.name?.toLowerCase().includes(needle),
    )
  }, [query, discovered])
  const toggleModel = (id: string, checked: boolean) => {
    const value = draft()
    if (!value) return
    set({
      models: checked ? [...value.models, id] : value.models.filter((item) => item !== id),
    })
  }

  // Select all speaks about the list the user can see, so a search narrows what one click selects and a manual model
  // that the endpoint never returned is never removed by it. Kobalte keeps the third state on its own prop.
  const pickedVisible = useMemo(() => visible.filter((model) => models.includes(model.id)).length, [visible, models])
  const allSelected = () => visible.length > 0 && pickedVisible === visible.length
  const someSelected = () => pickedVisible > 0 && pickedVisible < visible.length
  const setAllModels = (checked: boolean) => {
    const value = draft()
    if (!value) return
    const ids = visible.map((model) => model.id)
    set({
      models: checked ? [...new Set([...value.models, ...ids])] : value.models.filter((id) => !ids.includes(id)),
    })
  }
  const addManual = () => {
    const id = manual.trim()
    const value = draft()
    if (!id || !value || value.models.includes(id)) return
    set({
      models: [...value.models, id],
    })
    setManual("")
  }

  // The validators return key names, so the field shows the message the specific failure asks for.
  const fieldError = (
    key:
      | "settings.providers.custom.id.required"
      | "settings.providers.custom.id.invalid"
      | "settings.providers.custom.id.taken"
      | "settings.providers.custom.baseURL.invalid"
      | undefined,
  ) => (key ? language.t(key) : undefined)
  return (
    <Dialog
      className="settings-provider-custom-dialog"
      containerClass="settings-provider-custom-dialog"
      variant="settings"
      size="large"
      fit
    >
      <DialogHeader closeLabel={language.t("common.close")}>
        <span className="settings-provider-custom-mark" aria-hidden="true">
          {mode === "edit" ? props.provider?.name?.trim().charAt(0).toUpperCase() : <Icon name="plus" size="small" />}
        </span>
        <div className="settings-provider-custom-heading">
          <DialogTitleGroup
            title={
              mode === "edit"
                ? language.t("settings.providers.custom.title.edit")
                : language.t("settings.providers.custom.title.create")
            }
            description={language.t("settings.providers.custom.description")}
          />
        </div>
      </DialogHeader>
      <DialogBody className="min-h-0 flex-1 overflow-y-auto" data-scrollable>
        {draft() && (
          <>
            <section className="settings-provider-custom-section">
              <div className="settings-provider-custom-section-head">
                <h2 className="settings-provider-custom-section-title">
                  {language.t("settings.providers.custom.section.details")}
                </h2>
              </div>
              <div
                className="settings-provider-custom-fields"
                onKeyDown={(event: KeyboardEvent) => {
                  if (event.key !== "Enter" || event.isComposing) return

                  // One screen has one action: Enter submits the form the footer's button submits.
                  if (!canSubmit(state, context)) return
                  event.preventDefault()
                  dispatch({
                    type: "submit.requested",
                  })
                }}
              >
                <div className="settings-provider-custom-grid">
                  <TextField
                    label={language.t("settings.providers.custom.name")}
                    placeholder={language.t("settings.providers.custom.name.placeholder")}
                    value={draft().name}
                    onInput={(event) =>
                      set({
                        name: event.currentTarget.draft(),
                      })
                    }
                  />
                  <TextField
                    id="settings-provider-custom-id"
                    label={language.t("settings.providers.custom.id")}
                    placeholder={language.t("settings.providers.custom.id.placeholder")}
                    description={
                      mode === "edit"
                        ? language.t("settings.providers.custom.id.locked")
                        : language.t("settings.providers.custom.id.hint")
                    }
                    error={touched.id ? fieldError(idError(draft(), props.taken, mode)) : undefined}
                    validationState={touched.id && idError(draft(), props.taken, mode) ? "invalid" : undefined}
                    value={draft().id}
                    readOnly={mode === "edit"}
                    className="settings-provider-custom-mono"
                    onInput={(event) =>
                      set({
                        id: event.currentTarget.draft(),
                      })
                    }
                    onBlur={() => setTouched("id", true)}
                  />
                </div>
                <TextField
                  id="settings-provider-custom-base-url"
                  label={language.t("settings.providers.custom.baseURL")}
                  placeholder={language.t("settings.providers.custom.baseURL.placeholder")}
                  description={language.t("settings.providers.custom.baseURL.hint")}
                  error={touched.baseURL ? fieldError(baseURLError(draft())) : undefined}
                  validationState={touched.baseURL && baseURLError(draft()) ? "invalid" : undefined}
                  value={draft().baseURL}
                  className="settings-provider-custom-mono"
                  onInput={(event) =>
                    set({
                      baseURL: event.currentTarget.draft(),
                    })
                  }
                  onBlur={() => setTouched("baseURL", true)}
                />
                {/* A saved provider's key belongs to its accounts, which the section below edits directly. Keeping the
                      field here as well would leave two places to change one credential, one of them behind a Cancel
                      button that cannot undo it. */}
                {mode === "create" && (
                  <TextField
                    label={language.t("settings.providers.custom.apiKey")}
                    type="password"
                    placeholder={language.t("settings.providers.custom.apiKey.placeholder")}
                    description={language.t("settings.providers.custom.apiKey.hint")}
                    value={draft().apiKey}
                    onInput={(event) =>
                      set({
                        apiKey: event.currentTarget.draft(),
                      })
                    }
                  />
                )}
              </div>
            </section>

            {(props.accounts && props.accounts.items.length > 0 ? props.accounts : undefined) && (
              <section className="settings-provider-custom-section">
                <div className="settings-provider-custom-section-head">
                  <h2 className="settings-provider-custom-section-title">
                    {language.t("settings.providers.account.group")}
                  </h2>
                  <span className="settings-provider-custom-section-note">
                    {language.t("settings.providers.account.instant")}
                  </span>
                </div>
                <ProviderAccountList
                  accounts={(props.accounts && props.accounts.items.length > 0 ? props.accounts : undefined).items}
                  activeID={(props.accounts && props.accounts.items.length > 0 ? props.accounts : undefined).activeID}
                  size="compact"
                  disabled={accountBusy !== undefined}
                  removeConfirm={(account, final) =>
                    language.t(
                      final
                        ? "settings.providers.account.removeLast.confirm"
                        : "settings.providers.account.remove.confirm",
                      {
                        account: account.label,
                      },
                    )
                  }
                  onActivate={(account) => void switchAccount(account)}
                  onRename={async (account, label) => {
                    const renamed = await accountActions.rename(account, label)
                    if (renamed) props.onAccountChanged?.()
                    return renamed
                  }}
                  onRemove={(account) => void removeAccount(account)}
                  secret={props.accountSecret}
                  create={props.onCreateAccount}
                />
              </section>
            )}

            <section className="settings-provider-custom-section">
              <div className="settings-provider-custom-section-head">
                <h2 className="settings-provider-custom-section-title">
                  {language.t("settings.providers.custom.models")}
                </h2>
                {(discovered.length > 0 || models.length > 0) && (
                  <span className="settings-provider-custom-section-count">
                    {language.t("settings.providers.custom.models.summary", {
                      selected: models.length,
                      total: new Set([...discovered.map((model) => model.id), ...models]).size,
                    })}
                  </span>
                )}
              </div>
              <div className="settings-provider-custom-models">
                {models.length > 0 && (
                  <div className="settings-provider-custom-selected">
                    {models.map((id) => (
                      <span className="settings-provider-custom-chip">
                        <span className="settings-provider-custom-model-id">{id}</span>
                        <button
                          type="button"
                          aria-label={language.t("settings.providers.custom.models.remove")}
                          onClick={() => toggleModel(id, false)}
                        >
                          <Icon name="outline-xmark" size="small" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
                <div className="settings-provider-custom-toolbar">
                  {visible.length > 0 && (
                    <Checkbox
                      appearance="compact"
                      className="settings-provider-custom-select-all"
                      checked={allSelected()}
                      indeterminate={someSelected()}
                      onChange={setAllModels}
                    >
                      {language.t("settings.providers.custom.models.selectAll")}
                    </Checkbox>
                  )}
                  <div className="settings-provider-custom-search">
                    <TextField
                      hideLabel
                      label={language.t("settings.providers.custom.models.search")}
                      placeholder={language.t("settings.providers.custom.models.search")}
                      value={query}
                      onInput={(event) => setQuery(event.currentTarget.draft())}
                    />
                  </div>
                  <Button
                    size="small"
                    variant="outline"
                    className="settings-provider-custom-fetch"
                    disabled={discovery().type === "loading" || keyPending()}
                    onClick={() =>
                      dispatch({
                        type: "discover.start",
                      })
                    }
                  >
                    {discovery().type === "loading" ? (
                      <span className="settings-provider-custom-spinner" aria-hidden="true" />
                    ) : (
                      <Icon name="refresh" size="small" />
                    )}
                    {discovery().type === "loading"
                      ? language.t("settings.providers.custom.models.fetching")
                      : discovered.length > 0
                        ? language.t("settings.providers.custom.models.refetch")
                        : language.t("settings.providers.custom.models.fetch")}
                  </Button>
                </div>
                {keyPending() && (
                  <p className="settings-provider-custom-empty">
                    {language.t("settings.providers.custom.models.keyPending")}
                  </p>
                )}
                {discovery().type === "failed" && (
                  <p className="settings-provider-custom-alert" role="alert">
                    <Icon name="circle-exclamation" size="small" />
                    <span>{discoveryError.message ?? language.t("settings.providers.custom.models.fetchFailed")}</span>
                  </p>
                )}
                {visible.length > 0 && (
                  <MenuScroll className="settings-provider-custom-model-list" viewportClass="max-h-[300px] p-1.5">
                    {visible.map((model) => (
                      <Checkbox
                        className="settings-provider-custom-model"
                        checked={models.includes(model.id)}
                        onChange={(checked) => toggleModel(model.id, checked)}
                      >
                        <span className="settings-provider-custom-model-id">{model.name ?? model.id}</span>
                      </Checkbox>
                    ))}
                  </MenuScroll>
                )}
                {discovered.length > 0 && visible.length === 0 && (
                  <p className="settings-provider-custom-empty">
                    {language.t("settings.providers.custom.models.noMatch")}
                  </p>
                )}
                <div className="settings-provider-custom-manual">
                  <TextField
                    hideLabel
                    label={language.t("settings.providers.custom.models.manual")}
                    placeholder={language.t("settings.providers.custom.models.manual")}
                    value={manual}
                    className="settings-provider-custom-mono"
                    onInput={(event) => setManual(event.currentTarget.draft())}
                    onKeyDown={(event: KeyboardEvent) => {
                      if (event.key !== "Enter" || event.isComposing) return
                      event.preventDefault()
                      addManual()
                    }}
                  />
                  <Button
                    size="small"
                    variant="outline"
                    className="settings-provider-custom-add"
                    aria-label={language.t("settings.providers.custom.models.manual")}
                    onClick={addManual}
                  >
                    {language.t("settings.providers.custom.models.manual.add")}
                  </Button>
                </div>
              </div>
              <p className="settings-provider-custom-hint">
                {language.t(
                  detailsValid(draft(), props.taken, mode) && modelsError(draft())
                    ? "settings.providers.custom.models.required"
                    : "settings.providers.custom.models.hint",
                )}
              </p>
            </section>
          </>
        )}
      </DialogBody>
      <DialogFooter>
        {error() && (
          <p role="alert" className="settings-provider-custom-error">
            {error()}
          </p>
        )}
        {/* Cancel never waits on the request: the machine closes from any state, and a save that lands afterwards
            refreshes the list through the server's `config.updated` event. */}
        <Button size="normal" variant="outline" onClick={() => dialog.close()}>
          {language.t("common.cancel")}
        </Button>
        <Button
          size="normal"
          variant="submit"
          disabled={busy(state) || !canSubmit(state, context)}
          onClick={() =>
            dispatch({
              type: "submit.requested",
            })
          }
        >
          {busy(state) && <Loader className="size-4" />}
          {mode === "edit"
            ? language.t("settings.providers.custom.save.config")
            : language.t("settings.providers.custom.create")}
        </Button>
      </DialogFooter>
    </Dialog>
  )
}

/**
 * The server names which kind of discovery failure it hit, so the dialog can say the same thing in the user's
 * language instead of showing the English message the route carries for other clients. A cause without a known kind
 * keeps that message, then the dialog's own line.
 */
function discoveryFailure(cause: unknown, language: ReturnType<typeof useLanguage>) {
  if (Predicate.hasProperty(cause, "kind") && Predicate.isString(cause.kind)) {
    if (cause.kind === "provider.models.auth") return language.t("settings.providers.custom.models.failed.auth")
    if (cause.kind === "provider.models.address") return language.t("settings.providers.custom.models.failed.address")
    if (cause.kind === "provider.models.timeout") return language.t("settings.providers.custom.models.failed.timeout")
    if (cause.kind === "provider.models.connection")
      return language.t("settings.providers.custom.models.failed.connection")
  }
  return formatServerError(cause, language.t, language.t("settings.providers.custom.models.fetchFailed"))
}

/**
 * Stores the key once the server has registered the provider's integration. `connect.key` dies when the integration
 * is unknown, and the integration only appears after the configuration reload lands, so this waits for it briefly.
 */
async function connectKey(
  server: ReturnType<typeof useServerSDK>,
  directory: string | undefined,
  providerID: string,
  key: string,
) {
  const location = directory
    ? {
        directory,
      }
    : undefined

  // 20 attempts with a short pause is long enough for a reload and still bounded, so the dialog cannot hang.
  for (let attempt = 0; attempt < 20; attempt++) {
    const integration = await server.api.integration
      .get({
        integrationID: providerID,
        location,
      })
      .catch(() => undefined)
    if (integration?.data) {
      await server.api.integration.connect.key({
        integrationID: providerID,
        location,
        key,
      })
      return
    }
    await new Promise((resolve) => setTimeout(resolve, 150))
  }
  throw new Error(`The provider integration did not register: ${providerID}`)
}

/**
 * The `config.get` JSON view of one entry. The provider maps are free-form documents the server owns; only
 * `baseURL`, `name` and the model ids are read here, the rest is forwarded back untouched.
 */
type ConfigProviderEntry = {
  type?: string
  writable?: boolean
  info?: {
    providers?: Record<
      string,
      {
        name?: string
        settings?: Record<string, unknown>
        models?: Record<string, unknown>
      }
    >
  }
}

/** Reads the custom providers the editor may change: those declared in a global document the server writes. */
export function customProvidersFrom(entries: readonly unknown[]) {
  // SAFETY: `entries` is the `config.get` JSON view of `Config.Entry[]`; only the document fields read here exist on
  // it, and a directory entry simply has neither `writable` nor `info.providers`.
  return (entries as ConfigProviderEntry[]).flatMap((entry) => {
    if (entry.type !== "document" || !entry.writable) return []
    return Object.entries(entry.info?.providers ?? {}).map(([id, provider]) => {
      const baseURL = provider.settings?.baseURL
      return {
        id,
        name: provider.name ?? id,
        // oxlint-disable-next-line anti-slop/no-runtime-typeof -- config JSON carries the endpoint untyped; only a string can name one
        baseURL: typeof baseURL === "string" ? baseURL : undefined,
        models: Object.keys(provider.models ?? {}),
        info: provider,
      }
    })
  })
}

/** Providers a document declares but the editor cannot change: a project file, a managed policy. */
export function readOnlyProvidersFrom(entries: readonly unknown[]) {
  return new Set(
    // SAFETY: `entries` is the `config.get` JSON view of `Config.Entry[]`; only the document fields read here exist on
    // it, and a directory entry simply has neither `writable` nor `info.providers`.
    (entries as ConfigProviderEntry[]).flatMap((entry) =>
      entry.type !== "document" || entry.writable ? [] : Object.keys(entry.info?.providers ?? {}),
    ),
  )
}
export type CustomProvider = ReturnType<typeof customProvidersFrom>[number]
