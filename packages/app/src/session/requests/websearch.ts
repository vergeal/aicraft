/** @jsxImportSource react */
import { useEffect, useRef, useState } from "react"
import type { FormInfo, FormOption, SessionFormReplyInput, FormStringField } from "@aicraft/client/promise"
import { abort } from "@aicraft/util/abort"
import type { AicraftEventStream } from "@/runtime/server/client"

function webSearchProviderField(form: FormInfo) {
  return form.fields.find(
    (field): field is FormStringField => field.type === "string" && field.key === "provider" && !!field.options,
  )
}

type Sending = { form: FormInfo; abort: AbortController }

/**
 * The web-search provider prompt: which provider the user picked, and the reply that is in flight. It is read by the
 * dock and by the request model, and its reply path outlives a render, so the in-flight reply lives in a ref while the
 * values the dock renders live in state.
 */
export function useWebSearchRequest(input: {
  owner: () => string | undefined
  connected: () => boolean
  request: () => FormInfo | undefined
  providers: (sessionID: string) => Promise<FormOption[]>
  reply: (input: SessionFormReplyInput) => Promise<unknown>
  events: Pick<AicraftEventStream, "listen">
}) {
  const [selected, setSelected] = useState("random")
  const [failed, setFailed] = useState(false)
  const [sending, setSending] = useState<Sending | undefined>(undefined)
  // Handlers read the in-flight reply right after starting it, before React re-renders.
  const inFlight = useRef<Sending | undefined>(undefined)
  inFlight.current = sending

  // The provider list is fetched once per form; a failed fetch leaves the prompt asking the user to choose one.
  const form = input.request()
  const [loaded, setLoaded] = useState<{ formID: string; options: FormOption[] } | undefined>(undefined)
  const [loadFailed, setLoadFailed] = useState(false)
  useEffect(() => {
    if (!form) return
    let cancelled = false
    setLoadFailed(false)
    const field = webSearchProviderField(form)
    const load = field ? Promise.resolve(field.options ?? []) : input.providers(form.sessionID)
    void load.then(
      (options) => {
        if (!cancelled) setLoaded({ formID: form.id, options })
      },
      () => {
        if (!cancelled) setLoadFailed(true)
      },
    )
    return () => {
      cancelled = true
    }
  }, [form?.id])

  const options = loadFailed ? [] : loaded && form && loaded.formID === form.id ? loaded.options : []
  const specific = !!form && !!webSearchProviderField(form)
  const current = specific
    ? options.some((option) => option.value === selected)
      ? selected
      : options[0]?.value
    : selected

  // Another session, or a lost connection, abandons whatever this prompt was sending.
  useEffect(() => {
    abort(inFlight.current?.abort)
    inFlight.current = undefined
    setSelected("random")
    setFailed(false)
    setSending(undefined)
  }, [input.owner, input.connected])

  // A new prompt of the same kind starts from the default choice again.
  useEffect(() => {
    if (!form || inFlight.current || webSearchProviderField(form)) return
    setSelected("random")
    setFailed(false)
  }, [form?.id])

  useEffect(
    () => () => abort(inFlight.current?.abort),
    [],
  )

  const submit = async (selection: string | false) => {
    const target = input.request()
    if (!target || inFlight.current || !input.connected()) return
    if (selection === false && webSearchProviderField(target)) return
    const current = {
      form: target,
      abort: new AbortController(),
    }
    inFlight.current = current
    setSending(current)
    setFailed(false)
    await replyWebSearch({
      ...input,
      form: target,
      selection,
      signal: current.abort.signal,
    })
      .catch(() => {
        if (!current.abort.signal.aborted) setFailed(true)
      })
      .finally(() => {
        if (inFlight.current?.abort !== current.abort) return
        inFlight.current = undefined
        setSending(undefined)
      })
  }
  return {
    request: sending?.form ?? form,
    options,
    selected: current,
    specific,
    loading: !!form && !loaded && !loadFailed,
    loadFailed,
    failed,
    sending: !!sending,
    connected: input.connected(),
    select: (value: string) => {
      setSelected(value)
      setFailed(false)
    },
    retry: () => {
      // Re-run the provider fetch for the current form.
      setLoaded(undefined)
      setLoadFailed(false)
    },
    submit,
  }
}
export type WebSearchRequestModel = ReturnType<typeof useWebSearchRequest>

export async function replyWebSearch(input: {
  form: FormInfo
  selection: string | false
  signal: AbortSignal
  reply: (input: SessionFormReplyInput) => Promise<unknown>
  events: Pick<AicraftEventStream, "listen">
}) {
  if (input.signal.aborted) return
  if (webSearchProviderField(input.form)) {
    if (input.selection === false) return
    return input.reply({
      sessionID: input.form.sessionID,
      formID: input.form.id,
      answer: {
        provider: input.selection,
      },
    })
  }
  if (input.selection === false || input.selection === "random") {
    return input.reply({
      sessionID: input.form.sessionID,
      formID: input.form.id,
      answer: {
        choice: input.selection === false ? "disable" : "allow",
      },
    })
  }
  const next = Promise.withResolvers<FormInfo | undefined>()
  const stop = input.events.listen((event) => {
    if (event.type === "form.created") {
      const form = event.data.form
      if (
        form.sessionID !== input.form.sessionID ||
        form.id === input.form.id ||
        form.metadata?.kind !== "websearch.provider" ||
        !webSearchProviderField(form)
      )
        return
      next.resolve(form)
    }
    if (event.type === "form.cancelled" && event.data.id === input.form.id) next.resolve(undefined)
    if (event.type === "form.replied" && event.data.id === input.form.id && event.data.answer.choice !== "choose")
      next.resolve(undefined)
  })
  const cancel = () => next.resolve(undefined)
  input.signal.addEventListener("abort", cancel, {
    once: true,
  })
  return Promise.all([
    input.reply({
      sessionID: input.form.sessionID,
      formID: input.form.id,
      answer: {
        choice: "choose",
      },
    }),
    next.promise,
  ])
    .then(([, form]) => {
      if (!form || input.signal.aborted) return
      const field = webSearchProviderField(form)
      if (!field?.options?.some((option) => option.value === input.selection)) return
      return input.reply({
        sessionID: form.sessionID,
        formID: form.id,
        answer: {
          provider: input.selection,
        },
      })
    })
    .finally(() => {
      stop()
      input.signal.removeEventListener("abort", cancel)
    })
}
