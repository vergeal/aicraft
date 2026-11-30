/** @jsxImportSource react */
import QrScanner from "qr-scanner"
import { useEffect, useReducer, useRef } from "react"
import { Button } from "@aicraft/ui/button"
import { useLanguage } from "@/runtime/i18n/language"
import { pairingLink } from "./pairing"
import type { RedeemPairing } from "./redeem"
import "./scanner.css"

type ScannerState = {
  error: string
  ready: boolean
  redeeming: boolean
}

type ScannerEvent =
  | { type: "redeeming" }
  | { type: "ready" }
  | { type: "failed"; message: string }
  | { type: "rejected"; message: string }

function scannerReducer(state: ScannerState, event: ScannerEvent): ScannerState {
  if (event.type === "redeeming") return { ...state, redeeming: true, error: "" }
  if (event.type === "ready") return { ...state, ready: true }
  if (event.type === "rejected") return { ...state, redeeming: false, error: event.message }
  return { ...state, redeeming: false, error: event.message }
}

// Redeems with the form's own redeem, so the form keeps the token and a failed connection check retries without the
// spent code; the form gets back a link it can show, and fills it in.
export function PairingScanner(props: { redeem: RedeemPairing; onScan: (link: string) => void; onCancel: () => void }) {
  const language = useLanguage()
  const [state, setState] = useReducer(scannerReducer, { error: "", ready: false, redeeming: false })

  // The video element is the scanner's target, so it is owned by this component and never rebuilt on a render.
  const video = useRef<HTMLVideoElement>(null)

  // The scanner runs for the component's lifetime. Its callbacks read the newest props and state through refs,
  // because the instance is created once and outlives every render.
  const latest = useRef({ props, redeeming: false })
  latest.current = { props, redeeming: state.redeeming }
  useEffect(() => {
    const element = video.current
    if (!element) return

    // A code that failed usually stays in view, so skip it for a few seconds instead of redeeming it on every frame.
    // It is tried again afterwards: a code the server could not be reached for still works once the network is back.
    const rejected = new Map<string, number>()
    let disposed = false
    const scanner = new QrScanner(
      element,
      (result) => {
        const current = latest.current
        if (current.redeeming || Date.now() < (rejected.get(result.data) ?? 0)) return
        setState({ type: "redeeming" })
        void current.props.redeem(result.data).then((redeemed) => {
          if (disposed) return
          if (redeemed && "pairing" in redeemed) {
            scanner.stop()
            // A QR code carries {"code","urls"} JSON; the form shows the link for the address that paired instead.
            const code = pairingLink(result.data)?.code
            current.props.onScan(code ? new URL(`/auth/connect/${code}`, redeemed.pairing.url).href : result.data)
            return
          }
          rejected.set(result.data, Date.now() + 3000)
          setState({
            type: "rejected",
            message: redeemed?.error ?? language.t("server.connect.scan.invalid"),
          })
        })
      },
      {
        preferredCamera: "environment",
        maxScansPerSecond: 10,
        returnDetailedScanResult: true,
        // QrScanner only logs a decoder that fails (for example, a worker the page may not start), so the preview
        // would look like it is still scanning.
        onDecodeError: (error) => {
          // The native BarcodeDetector engine reports an empty frame as "Scanner error: No QR code found".
          if (String(error).includes(QrScanner.NO_QR_CODE_FOUND) || latest.current.redeeming) return
          setState({ type: "failed", message: language.t("server.connect.scan.failed") })
        },
      },
    )

    // Terminal QR codes can be light-on-dark depending on the terminal theme.
    scanner.setInversionMode("both")
    void scanner.start().then(
      () => {
        if (!disposed) setState({ type: "ready" })
      },
      () => {
        if (!disposed) setState({ type: "failed", message: language.t("server.connect.camera.error") })
      },
    )
    return () => {
      disposed = true
      scanner.destroy()
    }
  }, [])
  return (
    <section className="server-connect-scanner" aria-label={language.t("server.connect.scan")}>
      <p>{language.t("server.connect.scan.description")}</p>
      <div className="server-connect-video">
        <video ref={video} aria-label={language.t("server.connect.camera")} playsInline muted />
        {((!state.ready && !state.error) || state.redeeming) && (
          <span role="status" data-busy={state.redeeming ? "" : undefined}>
            {language.t(state.redeeming ? "dialog.server.add.checking" : "server.connect.camera.starting")}
          </span>
        )}
      </div>
      {state.error && (
        <p className="server-connect-error" role="alert">
          {state.error}
        </p>
      )}
      <Button variant="neutral" size="large" onClick={props.onCancel}>
        {language.t("common.cancel")}
      </Button>
    </section>
  )
}
