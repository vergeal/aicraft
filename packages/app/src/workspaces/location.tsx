/** @jsxImportSource react */
import { createSimpleContext } from "@aicraft/ui/context";
import { isLocationNotFoundError, type LocationGetOutput, type LocationRef } from "@aicraft/client/promise";
import { retry } from "@aicraft/util/retry";
import { useEffect, useMemo } from "react";
import { Accessor } from "@aicraft/ui/react";
import { type LocationContext, useServerSDK } from "@/runtime/server/client";
import { useData, useServer } from "@/runtime/server/current";
import { useStoreState } from "@/runtime/persistence/set-store";
export type WorkspaceLocation = LocationContext & {
  readonly ref: LocationRef;
  readonly current: LocationGetOutput | undefined;
  /** Set only when the server reports that this exact Location's folder does not exist. */
  readonly missing: LocationRef | undefined;
};
const context = createSimpleContext({
  name: "Location",
  init: (props: {
    directory: string;
    workspaceID?: string;
  }) => {
    const serverSDK = useServerSDK();
    const server = useServer();
    const data = useData();
    const ref = useMemo(() => ({
      directory: props.directory,
      workspaceID: props.workspaceID
    }), []);
    const current = useMemo(() => data.location.info(ref), [ref]);
    const [state, setState] = useStoreState<{
      missing?: LocationRef;
    }>({});
    useEffect(() => {
      const location = ref;
      let stale = false;
      useEffect(() => {
        return () => {
          stale = true;
        };
      }, []);
      setState("missing", undefined);
      if (serverSDK.connection.status() !== "connected") return;
      // Generic sync failures do not prove the directory is missing; only the server's typed
      // LocationNotFoundError does, and retrying it cannot succeed until the folder changes.
      void retry(() => stale ? Promise.resolve() : data.location.sync(location), {
        retryIf: error => !stale && !isLocationNotFoundError(error)
      }).catch(error => {
        if (stale || !isLocationNotFoundError(error)) return;
        setState("missing", location);
      });
    }, [ref]);
    useEffect(() => {
      const id = current?.project.id;
      if (!id || serverSDK.connection.status() !== "connected") return;
      // Showing a Location is the demand for its project's worktree inventory (workspace styling, picker).
      void server.ctx.sync.worktrees.list(id).then(() => server.ctx.sync.worktrees.refresh(id));
    }, [current]);
    const location = useMemo(() => serverSDK.ensureDirSdkContext(current?.directory ?? ref.directory), [current, ref]);
    return useMemo(() => ({
      ...location,
      ref: ref,
      current: current,
      missing: state.missing
    }), [location, ref, current]);
  }
});
export const useWorkspaceLocation: () => Accessor<WorkspaceLocation> = context.use;
export const LocationProvider = context.provider;

/** Provides a resolved Location without syncing it, e.g. the one a detached view keeps while another is selected. */
export const WorkspaceLocationContext = context.context;