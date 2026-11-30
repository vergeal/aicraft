import { useEventListener } from "@aicraft/ui/react";
import { useStoreState } from "@/runtime/persistence/set-store";
/**
 * Whether Alt is being held, for lists that reveal extra detail while it is.
 *
 * Every hook runs unconditionally: `enabled` follows the window width, and a conditional early return between the
 * state and the listeners changed the hook count when the window was resized, which React rejects. A disabled
 * hold listens to nothing and always reports false.
 */
export function createAltHold(enabled: boolean, onPress: () => void) {
  const [state, setState] = useStoreState({
    active: false
  });
  const target = enabled ? window : undefined;
  useEventListener(target, "keydown", event => {
    if (event.key !== "Alt" || state.active) return;
    setState("active", true);
    onPress();
  });
  useEventListener(target, "keyup", event => {
    if (event.key === "Alt") setState("active", false);
  });
  useEventListener(target, "blur", () => setState("active", false));
  return () => enabled && state.active;
}
