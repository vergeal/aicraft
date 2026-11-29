/** @jsxImportSource react */
import { clsx } from "clsx"
import { JSX } from "react"
import { FileIcon } from "@aicraft/ui/file-icon"
import { getFilename } from "@aicraft/util/path"

/** A file tab's trigger content. The selected tab's icon colour comes from the tab CSS. */
export function FileVisual(props: { path: string; temporary?: boolean; notFound?: boolean }): JSX.Element {
  return (
    <div className="flex items-center gap-x-2 min-w-0">
      <span className="relative inline-flex size-4 shrink-0">
        <FileIcon
          node={{
            path: props.path,
            type: "file",
          }}
          className="absolute inset-0 size-4 tab-fileicon-color"
        />
        <FileIcon
          node={{
            path: props.path,
            type: "file",
          }}
          mono
          className="absolute inset-0 size-4 tab-fileicon-mono"
        />
      </span>
      <span
        className="font-sans font-medium leading-[calc(var(--font-size-base)*1.5)] tracking-normal truncate"
        className={clsx({
          italic: props.temporary,
          "line-through": props.notFound,
        })}
        data-file-not-found={props.notFound ? "" : undefined}
      >
        {getFilename(props.path)}
      </span>
    </div>
  )
}
