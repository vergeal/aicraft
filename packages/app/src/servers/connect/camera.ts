/** @jsxImportSource react */
import { useCallback, useEffect, useState } from "react"
import { usePlatform } from "@/runtime/platform/platform"
export function createCameraAvailability() {
  const platform = usePlatform()
  const supported = platform.platform === "web" && window.isSecureContext && !!navigator.mediaDevices?.getUserMedia
  const [available, setAvailable] = useState(false)

  // A camera exists only if the page may use one and the device list names a video input. A
  // denied permission is not a failure to report: it simply means no camera is available here.
  const detect = useCallback(async () => {
    if (!supported || !navigator.mediaDevices.enumerateDevices) return false
    const denied = await navigator.permissions
      ?.query({
        name: "camera",
      })
      .then(
        (permission) => permission.state === "denied",
        () => false,
      )
    if (denied) return false
    return navigator.mediaDevices.enumerateDevices().then(
      (devices) => devices.some((device) => device.kind === "videoinput"),
      () => false,
    )
  }, [supported])
  useEffect(() => {
    let cancelled = false
    void detect().then((next) => {
      if (!cancelled) setAvailable(next)
    })
    return () => {
      cancelled = true
    }
  }, [detect])
  return {
    supported,
    available,
    refetch: async () => setAvailable(await detect()),
  }
}

// Pages served over plain HTTP cannot open the camera. QR codes carry JSON, not a link, so the pasted link is the way in.
export function cameraHint() {
  return window.isSecureContext ? "server.connect.camera.unavailable" : "server.connect.camera.native"
}
