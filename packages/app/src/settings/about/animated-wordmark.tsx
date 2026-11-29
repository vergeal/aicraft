/** @jsxImportSource react */
import { useEffect, useRef, useState } from "react"
import { prefersReducedMotion } from "@aicraft/ui/motion"

const target = ["o", "p", "e", "n", "c", "o", "d", "e"] as const
const choices = ["o", "p", "e", "n", "c", "d"] as const

export function AnimatedWordmark(props: { active: boolean }) {
  const [letters, setLetters] = useState<readonly string[]>(target)
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>())

  // Each activation scrambles the wordmark and then settles it letter by letter, left to right.
  useEffect(() => {
    const pending = timers.current
    pending.forEach(clearTimeout)
    pending.clear()
    if (!props.active || prefersReducedMotion()) {
      setLetters([...target])
      return
    }
    const starts = target.map(() => choices[Math.floor(Math.random() * choices.length)])
    const settles = target.map(() => 6 + Math.floor(Math.random() * 8))
    const last = Math.max(...settles)
    setLetters(starts)
    for (const tick of Array.from({ length: last }, (_, index) => index + 1)) {
      const timer = setTimeout(() => {
        setLetters(
          target.map((letter, index) =>
            tick >= settles[index] ? letter : choices[Math.floor(Math.random() * choices.length)],
          ),
        )
        pending.delete(timer)
      }, tick * 75)
      pending.add(timer)
    }
  }, [props.active])

  // Timers left running by a closing page would write state after unmount.
  useEffect(() => {
    const pending = timers.current
    return () => pending.forEach(clearTimeout)
  }, [])

  return (
    <svg className="settings-about-wordmark" viewBox="0 0 234 42" aria-hidden="true">
      <defs>
        <symbol id="settings-about-letter-o" viewBox="0 0 24 42">
          <path className="settings-about-letter-shadow" d="M18 30H6V18H18V30Z" />
          <path d="M18 12H6V30H18V12ZM24 36H0V6H24V36Z" />
        </symbol>
        <symbol id="settings-about-letter-p" viewBox="0 0 24 42">
          <path className="settings-about-letter-shadow" d="M18 30H6V18H18V30Z" />
          <path d="M6 30H18V12H6V30ZM24 36H6V42H0V6H24V36Z" />
        </symbol>
        <symbol id="settings-about-letter-e" viewBox="0 0 24 42">
          <path className="settings-about-letter-shadow" d="M24 24V30H6V24H24Z" />
          <path d="M24 24H6V30H24V36H0V6H24V24ZM6 18H18V12H6V18Z" />
        </symbol>
        <symbol id="settings-about-letter-n" viewBox="0 0 24 42">
          <path className="settings-about-letter-shadow" d="M18 36H6V18H18V36Z" />
          <path d="M18 12H6V36H0V6H18V12ZM24 36H18V12H24V36Z" />
        </symbol>
        <symbol id="settings-about-letter-c" viewBox="0 0 24 42">
          <path className="settings-about-letter-shadow" d="M24 30H6V18H24V30Z" />
          <path d="M24 12H6V30H24V36H0V6H24V12Z" />
        </symbol>
        <symbol id="settings-about-letter-d" viewBox="0 0 24 42">
          <path className="settings-about-letter-shadow" d="M18 30H6V18H18V30Z" />
          <path d="M18 12H6V30H18V12ZM24 36H0V6H18V0H24V36Z" />
        </symbol>
      </defs>
      {letters.map((letter, index) => (
        <use key={index} href={`#settings-about-letter-${letter}`} x={index * 30} width="24" height="42" />
      ))}
    </svg>
  )
}
