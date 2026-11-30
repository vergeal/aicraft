/** @jsxImportSource react */
import { useEffect } from "react"
import { mountGoUpsellHero } from "./go-upsell-hero-art"
export function GoUpsellHero() {
  let canvas!: HTMLCanvasElement
  useEffect(() => {
    // The mount function already returns its own cleanup and asks the canvas for a 2d context without a render, so
    // it can be called straight from this effect; the nested effect was an invalid hook call.
    return mountGoUpsellHero(canvas)
  }, [])
  return (
    <div className="relative -mb-6 h-[176px] w-full shrink-0" aria-hidden="true">
      <canvas
        ref={(el) => { if (el) canvas = el }}
        data-slot="go-upsell-hero"
        className="absolute inset-0 block size-full [mask-image:linear-gradient(to_bottom,#000_58%,transparent_100%)]"
      />
    </div>
  )
}
