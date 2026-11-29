/** @jsxImportSource react */
import { clsx } from "clsx"
import { ComponentProps } from "react"
import { Icon } from "../../icons/icon/icon"
export interface ProjectFolderProps extends ComponentProps<"div"> {
  unread?: boolean
}

/**
 * The mark for a project: one folder glyph, identical for every project. Projects carry no avatar of their own, so a
 * row is identified by its name and path instead of by a generated or uploaded image.
 */
export function ProjectFolder({ unread, className, classList, style, ...rest }: ProjectFolderProps) {
  return (
    <div
      {...rest}
      data-component="project-folder"
      data-unread={unread ? "" : undefined}
      className={clsx({
        ...classList,
        [className ?? ""]: !!className,
      })}
      style={style}
    >
      <Icon name="folder" />
      {unread && <span data-slot="project-folder-unread-dot" aria-hidden="true" />}
    </div>
  )
}
