/** @jsxImportSource react */
import { useEffect } from "react"
import { mountGoUpsellHero } from "./go-upsell-hero-art"
export function GoUpsellHero() {
  let canvas!: HTMLCanvasElement
  useEffect(
    () =>
      useEffect(() => {
        return mountGoUpsellHero(canvas)
      }, []),
    [],
  )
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
