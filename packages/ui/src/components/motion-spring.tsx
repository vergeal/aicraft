/** @jsxImportSource react */
import { attachSpring, motionValue } from "@aicraft/ui/react"
import { useEffect } from "react"
type Opt = Partial<Pick<SpringOptions, "visualDuration" | "bounce" | "stiffness" | "damping" | "mass" | "velocity">>
const eq = (a: Opt | undefined, b: Opt | undefined) =>
  a?.visualDuration === b?.visualDuration &&
  a?.bounce === b?.bounce &&
  a?.stiffness === b?.stiffness &&
  a?.damping === b?.damping &&
  a?.mass === b?.mass &&
  a?.velocity === b?.velocity
export function useSpring<K>(target: () => number, options?: Opt | (() => Opt), snapKey?: () => K) {
  const read = () => (options instanceof Function ? options() : options)
  const [value, setValue] = useState(target())
  const source = useRef(value)
  const spring = useRef(value)
  let config = read()
  let snapValue = snapKey?.()
  let stop = attachSpring(spring, source, config)
  let off = spring.on("change", (next: number) => setValue(next))
  useEffect(() => {
    const next = target()
    const nextSnap = snapKey?.()
    if (snapKey && nextSnap !== snapValue) {
      // State boundaries should adopt their target without animating from the previous context.
      snapValue = nextSnap
      stop()
      spring.jump(next)
      source.jump(next)
      stop = attachSpring(spring, source, config)
      setValue(next)
      return
    }
    source.set(next)
  }, [])
  useEffect(() => {
    if (!options) return
    const next = read()
    if (eq(config, next)) return
    config = next
    stop()
    // attachSpring's cleanup only unsubscribes from the source; the running animation keeps ticking until stopped.
    spring.stop()
    stop = attachSpring(spring, source, next)
    spring.set(source.get())
    setValue(spring.get())
  }, [])
  useEffect(() => {
    return () => {
      off()
      stop()
      spring.destroy()
      source.destroy()
    }
  }, [])
  return value
}
