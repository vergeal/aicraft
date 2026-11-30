/** @jsxImportSource react */
import { createStore, mutate } from "@aicraft/ui/state";
import { useStore, useStoreOnce } from "@aicraft/ui/state/react";
import type { SessionInfo } from "@aicraft/client/promise";
import { useDialog } from "@aicraft/ui/context/dialog";
import { Button } from "@aicraft/ui/button";
import { Dialog, DialogBody, DialogFooter, DialogHeader, DialogTitleGroup } from "@aicraft/ui/dialog";
import { Textarea } from "@aicraft/ui/textarea";
import { getFilename } from "@aicraft/util/path";
import { useQueryClient } from "@tanstack/react-query";

import { useLanguage } from "@/runtime/i18n/language";
import { useGlobal } from "@/runtime/server/runtime";
import { ServerConnection, useServers } from "@/runtime/server/registry";
import { sessionTitle } from "@/session/title";
import { errorMessage } from "@/shell/layout/helpers";
import { showToast } from "@/shell/notifications/toast";
import "./settings-dialog.css"
export function SessionSettingsDialog(props: {
  server: ServerConnection.Key;
  session: SessionInfo;
}) {
  const dialog = useDialog();
  const language = useLanguage();
  const global = useGlobal();
  const servers = useServers();
  const queryClient = useQueryClient();
  const store = useStoreOnce(() => createStore({
    prompt: props.session.prompt ?? "",
    saving: false
  }));
  // The store is external, so every rendered field is read through a subscription.
  const prompt = useStore(store, (state) => state.prompt);
  const saving = useStore(store, (state) => state.saving);
  const identity = () => sessionTitle(props.session.title) || language.t("session.settings.identity.untitled");
  const project = () => getFilename(props.session.location.directory);
  const model = () => {
    const value = props.session.model;
    return value ? `${value.providerID}/${value.id}` : undefined;
  };
  const save = () => {
    if (saving) return;
    const conn = servers.visible.find(item => ServerConnection.key(item) === props.server);
    const ctx = conn ? global.serverCtx(ServerConnection.key(conn)) : undefined;
    if (!conn || !ctx) return;
    const value = prompt.trim();
    mutate(store, d => {
      d.saving = true;
    });
    void ctx.sdk.api.session.update({
      sessionID: props.session.id,
      prompt: value
    }).then(() => {
      const current = ctx.data.session.get(props.session.id) ?? props.session;
      ctx.data.session.remember({
        ...current,
        prompt: value || undefined
      });
      ctx.data.session.invalidate(props.session.id);
      void ctx.data.session.sync(props.session.id).catch(() => {});
      queryClient.setQueryData<SessionInfo[]>(["home-sessions", conn], current => current?.map(item => item.id === props.session.id ? {
        ...item,
        prompt: value || undefined
      } : item));
      dialog.close();
    }).catch((cause: unknown) => showToast({
      title: language.t("common.requestFailed"),
      description: errorMessage(cause, language.t("common.requestFailed"))
    })).finally(() => mutate(store, d => {
      d.saving = false;
    }));
  };
  return <Dialog fit containerClass="session-settings-dialog">
      <DialogHeader>
        <DialogTitleGroup title={language.t("session.settings.title")} />
      </DialogHeader>
      <DialogBody className="session-settings-body">
        <div data-slot="session-settings-identity">
          <bdi data-slot="session-settings-identity-title" dir="auto">
            {identity()}
          </bdi>
          <div data-slot="session-settings-identity-meta">
            {project() && <bdi data-slot="session-settings-identity-project" dir="auto" title={props.session.location.directory}>
                {project()}
              </bdi>}
            {project() && model() && <span data-slot="session-settings-identity-separator" aria-hidden="true" />}
            {model() && <bdi data-slot="session-settings-identity-model" dir="ltr">
                {model()}
              </bdi>}
          </div>
        </div>
        <div data-slot="session-settings-field">
          <div data-slot="session-settings-field-meta">
            <label data-slot="session-settings-label" htmlFor="session-settings-prompt">
              {language.t("session.settings.prompt.title")}
            </label>
          </div>
          <Textarea id="session-settings-prompt" data-action="session-settings-prompt" aria-describedby="session-settings-prompt-note" rows={7} autoFocus spellCheck={false} value={prompt} placeholder={language.t("session.settings.prompt.placeholder")} onInput={event => mutate(store, d => {
          d.prompt = event.currentTarget.value;
        })} />
          <p data-slot="session-settings-note" id="session-settings-prompt-note">
            {language.t("session.settings.prompt.description")}
          </p>
        </div>
      </DialogBody>
      <DialogFooter>
        <Button variant="neutral" onClick={() => dialog.close()}>
          {language.t("common.cancel")}
        </Button>
        <Button variant="submit" disabled={saving} onClick={save}>
          {language.t("common.save")}
        </Button>
      </DialogFooter>
    </Dialog>;
}