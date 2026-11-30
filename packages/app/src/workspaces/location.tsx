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
    const ref = useMemo(
      () => ({
        directory: props.directory,
        workspaceID: props.workspaceID,
      }),
      [props.directory, props.workspaceID],
    );
    // Read during render rather than in a memo: the Location's info arrives after this provider mounts, and a memo over
    // `ref` alone would freeze the first, empty read. `useData` subscribes, so the arrival re-renders this provider.
    const current = data.location.info(ref);
    const [state, setState] = useStoreState<{
      missing?: LocationRef;
    }>({});
    const { directory, workspaceID } = ref;
    useEffect(() => {
      const controller = new AbortController();
      setState("missing", undefined);
      if (serverSDK.connection.status() !== "connected") return () => controller.abort();
      // Generic sync failures do not prove the directory is missing; only the server's typed
      // LocationNotFoundError does, and retrying it cannot succeed until the folder changes.
      const location = { directory, workspaceID };
      void retry(() => (controller.signal.aborted ? Promise.resolve() : data.location.sync(location)), {
        retryIf: (error) => !controller.signal.aborted && !isLocationNotFoundError(error),
      }).catch((error) => {
        if (controller.signal.aborted || !isLocationNotFoundError(error)) return;
        setState("missing", location);
      });
      return () => controller.abort();
    }, [directory, workspaceID]);
    const projectID = current?.project.id;
    useEffect(() => {
      if (!projectID || serverSDK.connection.status() !== "connected") return;
      // Showing a Location is the demand for its project's worktree inventory (workspace styling, picker).
      void server.ctx.sync.worktrees.list(projectID).then(() => server.ctx.sync.worktrees.refresh(projectID));
    }, [projectID]);
    // Called during render, not inside a memo: it registers a ref-counted effect and so is a hook itself.
    const location = serverSDK.ensureDirSdkContext(current?.directory ?? directory);
    // The context value is the accessor itself, as the readers call `location()`; re-rendering this provider
    // (on data, `current` or `missing`) is what produces the next value.
    return useMemo(
      () => () => ({
        ...location,
        ref,
        current,
        missing: state.missing,
      }),
      [location, ref, current, state.missing],
    );
  },
});
export const useWorkspaceLocation: () => Accessor<WorkspaceLocation> = context.use;
export const LocationProvider = context.provider;

/** Provides a resolved Location without syncing it, e.g. the one a detached view keeps while another is selected. */
export const WorkspaceLocationContext = context.context;
