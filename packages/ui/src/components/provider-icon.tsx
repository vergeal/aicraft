/** @jsxImportSource react */
import { clsx } from "clsx"
import { ComponentProps, useMemo } from "react"
import sprite from "./provider-icons/sprite.svg"
import { iconNames, type IconName } from "./provider-icons/types"
export type ProviderIconProps = ComponentProps<"svg"> & {
  id: string
}
export const ProviderIcon = ({ id, className, ...rest }: ProviderIconProps) => {
  const resolved = useMemo(() => (iconNames.includes(id as IconName) ? id : "synthetic"), [id])
  return (
    <svg data-component="provider-icon" {...rest} className={clsx(className)}>
      <use href={`${sprite}#${resolved}`} />
    </svg>
  )
}
