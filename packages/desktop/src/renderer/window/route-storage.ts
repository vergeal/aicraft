export function getLastActiveUrl(windowID: string) {
  if (typeof localStorage !== "object") return "/"

  try {
    return acceptedLastActiveUrl(localStorage.getItem(windowLastActiveUrlKey(windowID)))
  } catch {
    return "/"
  }
}

export function setLastActiveUrl(windowID: string, value: string) {
  if (typeof localStorage !== "object") return

  try {
    localStorage.setItem(windowLastActiveUrlKey(windowID), value)
  } catch {}
}

/**
 * The remembered URL, if the router can actually enter it.
 *
 * This is the boundary that owns an untrusted value: localStorage survives reinstalls, downgrades and hand edits, so
 * whatever sits there is unknown input. The shape of a session route is not enough — the router resolves the server
 * segment by URL-safe-base64 decoding it and requiring an exact round trip, and throws when that fails. A stored
 * route that passes the shape check but fails that round trip therefore blanked the window on boot, above every
 * error boundary. Checking the round trip here keeps this the only place that has to know the rule.
 */
export function acceptedLastActiveUrl(value: string | null | undefined) {
  if (value === "/") return value
  const path = value?.split(/[?#]/, 1)[0]

  if (path === "/settings") return value ?? "/"

  if (path === "/new-session") return value ?? "/"

  const [, segment] = path?.match(/^\/server\/([^/]+)\/session\/[^/]+$/) ?? []
  if (segment && encodesBack(segment)) return value ?? "/"

  return "/"
}

/**
 * Whether this segment decodes to a key that encodes back to it byte for byte, which is the test the router applies.
 *
 * The encoder is the app's URL-safe base64: `+` and `/` become `-` and `_`, and the padding is dropped. Decoding is
 * done by hand because this package does not depend on `@aicraft/util`, and a wrong answer only costs the window its
 * remembered route.
 */
function encodesBack(segment: string) {
  if (!/^[A-Za-z0-9_-]+$/.test(segment)) return false

  try {
    const padded = segment.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(segment.length / 4) * 4, "=")
    const decoded = atob(padded)
    const encoded = btoa(decoded).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "")

    return encoded === segment
  } catch {
    return false
  }
}

function windowLastActiveUrlKey(windowID: string) {
  return `aicraft.desktop.window.${windowID}.last-active-url`
}
