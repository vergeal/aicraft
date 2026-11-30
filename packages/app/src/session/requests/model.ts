/** @jsxImportSource react */
import { useEffect, useMemo, useState } from "react";

import type { FormInfo, PermissionRequest } from "@aicraft/client/promise";
import { useParams } from "react-router";
import { showToast } from "@/shell/notifications/toast";
import { useServerSDK } from "@/runtime/server/client";
import { useLanguage } from "@/runtime/i18n/language";
import { projectSettingsKey, useSettings } from "@/settings/model";
import { useWorkspaceLocation } from "@/workspaces/location";
import { sessionPermissionRequest, sessionFormRequest, sessionTreeIDs } from "@/session/requests/session-request-tree";
import { useWebSearchRequest } from "./websearch";
import { useSessionBackground } from "@/session/requests/background";
import { createSteerBackground } from "@/session/requests/steer-background";
import { useData, useServer } from "@/runtime/server/current";
import { needsUser } from "./auto-approve-machine";
export function useSessionRequestModel() {
  const params = useParams();
  const sdk = useWorkspaceLocation();
  const serverSDK = useServerSDK();
  const data = useData();
  const autoApprove = useServer().ctx.autoApprove;
  const language = useLanguage();
  const settings = useSettings();
  // Reads wait for creation. A 404 on these side reads is read by the data layer as deletion and evicts the
  // whole cached session, so a session the store has not projected yet — a promoted draft whose create is
  // still in flight, or a cached detached view whose route moved on — must not be asked for permissions.
  // 会话要先被投影、连接要先建立才允许同步；依赖写空会在首帧就放弃，之后再也不会重试。
  // 投影与连接状态本身每次读都是新值，所以用布尔/字符串键把它们钉成可比较的依赖。
  const sessionLoaded = !!params.id && !!data.session.get(params.id)
  const connectionStatus = serverSDK.connection.status()
  useEffect(() => {
    const id = params.id;
    if (!id || !sessionLoaded || connectionStatus !== "connected") return;
    void Promise.all([data.shell.sync({
      directory: sdk().directory
    }), data.session.permission.sync(id)]).catch(() => undefined);
  }, [params.id, sessionLoaded, connectionStatus]);

  // 会话树、表单、位置与权限都从 data 快照读，每次渲染重新求值；冻结首渲染的值会让这些请求永远不出现。
  // Only a running Session can hold a pending form, and events keep loaded forms current. Comparing by value
  // keeps every session update in a large subagent tree from re-requesting forms.
  const ids = sessionTreeIDs(data.session.list(), params.id);
  const formSessions = ids.filter(id => data.session.get(id) && (id === params.id || data.session.status(id) === "running"));
  const formKey = formSessions.join("\u0000");
  useEffect(() => {
    if (serverSDK.connection.status() !== "connected") return;
    void Promise.all(formSessions.map(sessionID => data.session.form.sync(sessionID))).catch(() => undefined);
  }, [formKey]);
  const formRequest: FormInfo | undefined = sessionFormRequest(data.session.list(), data.session.form.list, params.id);

  // MCP elicitations are owned by the Location rather than a Session, so they are listed per Location.
  const location = params.id ? data.session.get(params.id)?.location : undefined;
  // 位置对象每次读取都是新引用，用目录做稳定键，避免 effect 每渲染重跑。
  const locationKey = location?.directory ?? "";
  useEffect(() => {
    const ref = location;
    if (!ref || serverSDK.connection.status() !== "connected") return;
    void data.session.form.sync("global", ref).catch(() => undefined);
  }, [locationKey]);
  const websearch = useWebSearchRequest({
    owner: () => params.id,
    connected: () => serverSDK.connection.status() === "connected",
    request: () => {
      const form = formRequest;
      return form?.metadata?.kind === "websearch.provider" ? form : undefined;
    },
    providers: async sessionID => {
      const session = data.session.get(sessionID) ?? (await serverSDK.api.session.get({
        sessionID
      }));
      const result = await serverSDK.api.websearch.providers({
        location: {
          directory: session.location.directory
        }
      });
      return result.data.map(provider => ({
        value: provider.id,
        label: provider.name
      }));
    },
    reply: input => data.session.form.reply(input),
    events: serverSDK.event
  });
  const questionRequest = (() => {
    if (websearch.request) return;
    const form = formRequest;
    return form?.metadata?.kind === "question" ? form : undefined;
  })();
  const elicitationRequest = (() => {
    if (websearch.request || questionRequest) return;
    const form = formRequest;
    if (form?.metadata?.kind === "mcp-elicitation") return form;
    const ref = location;
    if (!ref) return;
    return data.session.form.list("global", ref)?.find(item => item.metadata?.kind === "mcp-elicitation");
  })();
  // 权限请求同样来自 data 快照，并且随自动批准设置变化，冻结首渲染会让它一直缺席。
  const permissionEnabled = settings.permissions.autoApproves(projectSettingsKey(serverSDK.scope, params.id ? data.session.get(params.id)?.projectID : undefined));
  const permissionRequest: PermissionRequest | undefined = sessionPermissionRequest(data.session.list(), data.session.permission.list, params.id, item => needsUser(autoApprove.state(item.id), permissionEnabled));
  const blocked = !!params.id && (!!permissionRequest || !!questionRequest || !!elicitationRequest || !!websearch.request);

  // Only a top-level session owns the titlebar's background list; an internal child agent reports under its parent.
  // A session made with `create` has a parent for lineage only, so it keeps its own list.
  const primary = () => {
    const id = params.id;
    return !!id && !data.session.get(id)?.subagent;
  };
  const running = useSessionBackground({
    sessionID: () => params.id,
    messages: data.session.message.list,
    sessions: data.session.list,
    status: data.session.status,
    shells: () => data.shell.list({
      directory: sdk().directory
    })
  });

  // Moving to the background and the plugins' background list stay with the primary session's own work.
  const blocking = primary() ? running.blocking : [];
  const subagents = primary() ? running.subagents : [];
  const tasks = primary() ? running.tasks : [];
  const moveToBackground = async () => {
    if (!primary()) return;
    const sessionID = params.id;
    if (!sessionID) return;
    await serverSDK.api.session.background({
      sessionID
    }).catch(error => {
      showToast({
        title: language.t("common.requestFailed"),
        description: error instanceof Error ? error.message : String(error)
      });
    });
  };
  const steer = createSteerBackground({
    sessionID: () => params.id,
    blocking: () => blocking,
    move: sessionID => serverSDK.api.session.background({
      sessionID
    })
  });
  const [responding, setResponding] = useState<string | undefined>(undefined);
  const permissionResponding = useMemo(() => {
    const perm = permissionRequest;
    if (!perm) return false;
    return responding === perm.id;
  }, [permissionRequest]);
  const decide = (response: "once" | "always" | "reject") => {
    const perm = permissionRequest;
    if (!perm) return;
    if (responding === perm.id) return;
    setResponding(perm.id);
    serverSDK.api.permission.reply({
      sessionID: perm.sessionID,
      requestID: perm.id,
      decision: response
    }).catch(error => {
      showToast({
        title: language.t("common.requestFailed"),
        description: error instanceof Error ? error.message : String(error)
      });
    }).finally(() => {
      setResponding(current => current === perm.id ? undefined : current);
    });
  };
  return {
    blocked,
    questionRequest,
    elicitationRequest,
    websearch,
    permissionRequest,
    permissionResponding,
    background: {
      blocking,
      subagents,
      tasks,
      move: moveToBackground,
      steer
    },
    decide
  };
}
export type SessionRequestModel = ReturnType<typeof useSessionRequestModel>;