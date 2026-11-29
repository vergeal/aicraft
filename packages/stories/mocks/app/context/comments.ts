import { useState } from "react"
/** @jsxImportSource react */
type Comment = {
  id: string
  file: string
  selection: {
    start: number
    end: number
  }
  comment: string
  time: number
}
const [list, setList] = useState<Comment[]>([])
const [focus, setFocus] = useState<{
  file: string
  id: string
} | null>(null)
const [active, setActive] = useState<{
  file: string
  id: string
} | null>(null)
export function useComments() {
  return {
    all: list,
    replace(next: Comment[]) {
      setList(next)
    },
    remove(file: string, id: string) {
      setList((current) => current.filter((item) => !(item.file === file && item.id === id)))
    },
    clear() {
      setList([])
      setFocus(null)
      setActive(null)
    },
    focus,
    setFocus,
    active,
    setActive,
  }
}
