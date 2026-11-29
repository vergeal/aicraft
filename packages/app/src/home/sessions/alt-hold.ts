import { useEventListener } from "@aicraft/ui/react";
import { createStore } from "@aicraft/ui/state";
export function createAltHold(enabled: boolean, onPress: () => void) {
  const [state, setState] = createStore({
    active: false
  });
  if (!enabled) return () => false;
  useEventListener(window, "keydown", event => {
    if (event.key !== "Alt" || state.active) return;
    setState("active", true);
    onPress();
  });
  useEventListener(window, "keyup", event => {
    if (event.key === "Alt") setState("active", false);
  });
  useEventListener(window, "blur", () => setState("active", false));
  return () => state.active;
}