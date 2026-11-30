/** @jsxImportSource react */
import { useState } from "react";
import { useMcpToggle, type McpControls } from "@/providers/connect/mcp";
import { useLanguage } from "@/runtime/i18n/language";
import { useServerSDK } from "@/runtime/server/client";
import { useServer } from "@/runtime/server/current";
import { useTabs } from "@/shell/tabs/tabs";
import { showToast } from "@/shell/notifications/toast";
import { useWorkspaceLocation } from "@/workspaces/location";
export function createDraftMcpControls(input: {
  draftID: string;
  worktree: () => string;
  preparing: () => boolean;
}) {
  const tabs = useTabs();
  const location = useWorkspaceLocation();
  const server = useServer();
  const sdk = useServerSDK();
  const language = useLanguage();
  const [store, setStore] = useState<{
    pending: Record<string, Promise<boolean> | undefined>;
  }>({
    pending: {}
  });
  const key = (worktree: string) => JSON.stringify([server.key, location().directory, worktree]);
  // Read live: the chosen worktree changes while the draft is open.
  const target = key(input.worktree());
  const preview = () => input.worktree() === "create";
  const selected = input.worktree();
  const directory = selected === "main" || selected === "create" ? location().directory : selected;
  // 草稿的 MCP 选择随持久化恢复异步到位，tabs.store 是响应式代理；冻结首帧会让开关全部读成未选。
  const states = (() => {
    const draft = tabs.store.find(tab => tab.type === "draft" && tab.draftID === input.draftID);
    return draft?.type === "draft" && draft.mcp?.target === target ? draft.mcp.states : {};
  })();
  const toggle = useMcpToggle(() => directory);
  const controls: McpControls = {
    get preview() {
      return preview();
    },
    get states() {
      return states;
    },
    get pending() {
      return input.preparing() || !preview() && store.pending[directory] !== undefined;
    },
    change(name, enabled) {
      if (controls.pending) return;
      tabs.updateDraft(input.draftID, {
        mcp: {
          target: target,
          states: {
            ...states,
            [name]: enabled
          }
        }
      });
      if (preview()) return;
      const current = directory;
      const request = toggle.mutateAsync({
        name,
        enabled,
        directory: current
      }).then(() => true, () => false);
      // A promise is not draftable state, so the pending map is replaced whole.
      setStore(__prev => ({ pending: { ...__prev.pending, [current]: request } }));
      void request.finally(() => setStore(__prev => {
        const pending = { ...__prev.pending };
        delete pending[current];
        return { pending };
      }));
    }
  };
  const apply = async (directory: string, states: Readonly<Record<string, boolean>>) => {
    const pending = store.pending[directory];
    if (pending && !(await pending)) return false;
    const entries = Object.entries(states);
    if (entries.length === 0) return true;
    const catalog = await sdk.api.mcp.list({
      location: {
        directory
      }
    });
    const missing = entries.find(([name, enabled]) => enabled && !catalog.data.some(server => server.name === name));
    if (missing) throw new Error(language.t("session.summary.mcp.unavailable", {
      name: missing[0]
    }));
    const results = await Promise.all(entries.filter(([name, enabled]) => {
      const server = catalog.data.find(server => server.name === name);
      return server && (enabled ? server.status.status !== "connected" : server.status.status !== "disabled");
    }).map(([name, enabled]) => toggle.mutateAsync({
      name,
      enabled,
      directory
    }).then(() => true, () => false)));
    if (results.some(success => !success)) return false;
    const current = await sdk.api.mcp.list({
      location: {
        directory
      }
    });
    const unresolved = entries.find(([name, enabled]) => {
      const status = current.data.find(server => server.name === name)?.status.status;
      return enabled ? status !== "connected" : status !== undefined && status !== "disabled";
    });
    if (!unresolved) return true;
    const status = current.data.find(server => server.name === unresolved[0])?.status.status;
    throw new Error(language.t(status === "needs_auth" ? "session.summary.mcp.signInBeforeSend" : "session.summary.mcp.notReady", {
      name: unresolved[0]
    }));
  };
  return {
    controls,
    directory,
    capture: () => ({
      ...states
    }),
    toggling: (directory: string) => store.pending[directory] !== undefined,
    remember(directory: string, states: Readonly<Record<string, boolean>>) {
      tabs.updateDraft(input.draftID, {
        mcp: {
          target: key(directory),
          states: {
            ...states
          }
        }
      });
    },
    prepare(directory: string, states: Readonly<Record<string, boolean>>) {
      return apply(directory, states).catch(error => {
        showToast({
          variant: "error",
          title: language.t("session.summary.mcp.prepareFailed"),
          description: error instanceof Error ? error.message : String(error)
        });
        return false;
      });
    }
  };
}
export type DraftMcpControls = ReturnType<typeof createDraftMcpControls>;