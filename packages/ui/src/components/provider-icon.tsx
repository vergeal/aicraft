/** @jsxImportSource react */
import { clsx } from "clsx"
import { JSX } from "react"
import { Component } from "@aicraft/ui/react"
import { useMemo } from "react"
import sprite from "./provider-icons/sprite.svg"
import { iconNames, type IconName } from "./provider-icons/types"
export type ProviderIconProps = JSX.SVGElementTags["svg"] & {
  id: string
}
export const ProviderIcon: Component<ProviderIconProps> = ({ id, className, classList, ...rest }) => {
  const resolved = useMemo(() => (iconNames.includes(id as IconName) ? id : "synthetic"), [])
  return (
    <svg
      data-component="provider-icon"
      {...rest}
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
    >
      <use href={`${sprite}#${resolved}`} />
    </svg>
  )
}
