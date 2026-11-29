/** @jsxImportSource react */
import type { ElementType } from "react"
import { createSimpleContext } from "./helper"
const ctx = createSimpleContext<
  ElementType,
  {
    component: ElementType
  }
>({
  name: "FileComponent",
  init: (props) => props.component,
})
export const FileComponentProvider = ctx.provider
export const useFileComponent = ctx.use
