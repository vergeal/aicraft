export * as LayerSplit from "./layer-split.js"

/**
 * Which L3/L7 band a transcript message belongs to.
 *
 * L6–L8 are the non-cached region and L3 is the cached prefix, so the split follows what the model has
 * already read rather than the shape of a turn: every message a request has carried is cached, and only
 * the newest one is what the next request reads for the first time.
 *
 * Splitting per turn instead put a whole running turn under L7, including the steps it had already sent,
 * so a long turn read as if none of it were cached.
 */

/** One message as the panel orders it: durable order, oldest first. */
export type Entry = { readonly id: string; readonly type: string; readonly text: string }

/**
 * The newest message is the one still waiting to be read. Everything before it has been sent, so it is
 * cached prefix.
 */
export const split = <T extends Entry>(messages: ReadonlyArray<T>) => ({
  settled: messages.slice(0, -1),
  latest: messages.slice(-1),
})

/**
 * One group per user message, mirroring the server's grouping so the two never disagree. A message before
 * any user message (a checkpoint, a system notice) forms its own group.
 *
 * Grouping is a reading aid only: the L3/L7 split above is decided per message, because that is the
 * granularity the model reads at.
 */
export const group = <T extends Entry>(messages: ReadonlyArray<T>) =>
  messages.reduce<Array<{ id: string; label: string; messages: Array<T> }>>((groups, message) => {
    if (message.type === "user") {
      groups.push({ id: message.id, label: message.text, messages: [message] })
      return groups
    }
    const current = groups.at(-1)
    if (!current) {
      groups.push({ id: message.id, label: message.text, messages: [message] })
      return groups
    }
    current.messages.push(message)
    return groups
  }, [])
