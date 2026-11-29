/** @jsxImportSource react */
import style from "./content-error.module.css"
import { HTMLAttributes } from "react"
import { createOverflow, useShareMessages } from "./common"
interface Props extends HTMLAttributes<HTMLDivElement> {
  expand?: boolean
}
export function ContentError(props: Props) {
  const [expanded, setExpanded] = createSignal(false)
  const overflow = createOverflow()
  const messages = useShareMessages()
  return (
    <div className={style.root} data-expanded={expanded || props.expand === true ? true : undefined}>
      <div data-section="content" ref={overflow.ref}>
        {props.children}
      </div>
      {((!props.expand && overflow.status) || expanded) && (
        <button type="button" data-element-button-text onClick={() => setExpanded((e) => !e)}>
          {expanded ? messages.show_less : messages.show_more}
        </button>
      )}
    </div>
  )
}
