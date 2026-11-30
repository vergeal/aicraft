/** @jsxImportSource react */
import { clsx } from "clsx"
import { ComponentProps, createContext, useContext, useEffect, useMemo, useRef, useState } from "react"
import { flushSync } from "react-dom"
import { motionTuning } from "../../motion-tuning"
import { attachGeneratedAvatar } from "./animation"
import { generateProjectIcon, GENERATED_PROJECT_ICON_STYLE, type GeneratedProjectIcon } from "./generated"
import "./project-avatar.css"
export { generateProjectIcon, GENERATED_PROJECT_ICON_STYLE, type GeneratedProjectIcon } from "./generated"
const avatarChoice = motionTuning.choice("projectAvatar.style", {
  label: "Style",
  group: "Projects",
  subsection: "Avatars",
  description: "Marks for projects without an icon",
  target: '[data-component="project-avatar-v2"]',
  experiment: true,
  value: "letters",
  labels: {
    letters: "Letters",
    generated: "Generated",
  },
})
/**
 * The avatar style the tuning panel selects, kept in step with it.
 *
 * `motionTuning` is an external store, so a component subscribes rather than a module holding the value: a module-level
 * `useState` is not a hook at all, and it froze the style at import time. A live switch crossfades through a view
 * transition, which has to wrap the commit, hence `flushSync` inside it.
 */
function useAvatarStyle() {
  const [style, setStyle] = useState(avatarChoice)
  const current = useRef(style)
  current.current = style
  useEffect(
    () =>
      motionTuning.subscribe(() => {
        const next = avatarChoice()
        if (next === current.current) return
        if (typeof document === "undefined" || !document.startViewTransition) {
          current.current = next
          setStyle(next)
          return
        }
        document.startViewTransition(() =>
          flushSync(() => {
            current.current = next
            setStyle(next)
          }),
        )
      }),
    [],
  )
  return style
}
const segmenter =
  typeof Intl !== "undefined" && "Segmenter" in Intl
    ? new Intl.Segmenter(undefined, {
        granularity: "grapheme",
      })
    : undefined
function first(value: string) {
  if (!value) return ""
  if (!segmenter) return Array.from(value)[0] ?? ""
  return segmenter.segment(value)[Symbol.iterator]().next().value?.segment ?? Array.from(value)[0] ?? ""
}
export const PROJECT_AVATAR_VARIANTS = [
  "orange",
  "yellow",
  "cyan",
  "green",
  "red",
  "pink",
  "blue",
  "purple",
  "gray",
] as const
export type ProjectAvatarVariant = (typeof PROJECT_AVATAR_VARIANTS)[number]

// "outline" is a neutral, muted style (e.g. recently closed projects) and is not part of the color rotation.
export type ProjectAvatarStyle = ProjectAvatarVariant | "outline"

// Project IDs hash the normalized origin remote (`git-remote:github.com/anomalyco/opencode`); V1 used the root commit.
const AICRAFT_PROJECT_IDS = new Set([
  "012780c4098d08caa4ea8c479ed0a4690489f38d",
  "476fbfe6befa9e63ddd7f9ae71655999a0104256",
  "4b0ea68d7af9a6031a7ffda7ad66e0cb83315750",
])
export function getProjectAvatarSource(
  id?: string,
  icon?: {
    color?: string
    url?: string
    override?: string
  },
) {
  if (icon?.override) return icon.override
  if (icon?.color) return undefined
  if (id && AICRAFT_PROJECT_IDS.has(id)) return "/favicon.svg"
  return icon?.url
}
export function getProjectAvatarVariant(key?: string): ProjectAvatarVariant {
  if (key === "mint") return "cyan"
  if (key === "lime") return "green"
  if (
    key === "orange" ||
    key === "yellow" ||
    key === "cyan" ||
    key === "green" ||
    key === "red" ||
    key === "pink" ||
    key === "blue" ||
    key === "purple" ||
    key === "gray"
  )
    return key
  return "gray"
}

/**
 * Keeps each project's generated avatar once it has been drawn, so it stays identical after restarts and after the
 * generator's defaults change. Without a store, avatars are derived from their key every time.
 */
export type ProjectIconStore = {
  get: (key: string) => GeneratedProjectIcon | undefined
  remember: (key: string, icon: GeneratedProjectIcon) => void
}
const ProjectIconStoreContext = createContext<ProjectIconStore | undefined>(undefined)
export const ProjectIconStoreProvider = ProjectIconStoreContext.Provider

/**
 * The key that seeds the generated default avatar: the project ID, or the directory for projects without one. There
 * is none when the project shows a chosen or discovered image or a chosen color.
 */
export function getProjectAvatarGenerated(project?: {
  id?: string
  worktree?: string
  icon?: {
    color?: string
    url?: string
    override?: string
  }
}) {
  if (!project || getProjectAvatarSource(project.id, project.icon) || project.icon?.color) return
  return project.id && project.id !== "global" ? project.id : project.worktree || undefined
}
export const displayName = (project: { name?: string; worktree: string }) => {
  const trimmed = project.worktree.replace(/[/\\]+$/, "")
  const filename = trimmed.slice(Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\")) + 1)
  return project.name || filename || project.worktree
}
export interface ProjectAvatarProps extends ComponentProps<"div"> {
  fallback: string
  src?: string
  variant?: ProjectAvatarStyle
  unread?: boolean
  /** Seeds the generated default avatar shown when there is no image; see getProjectAvatarGenerated. */
  generated?: string
}
export function ProjectAvatar({
  fallback,
  src,
  variant,
  unread,
  generated,
  className,
  style,
  ...rest
}: ProjectAvatarProps) {
  // Unconditional, like every hook: the style is read even when this avatar shows an image or a chosen color.
  const avatarStyle = useAvatarStyle()
  const seed = src || variant === "outline" || avatarStyle === "letters" ? undefined : generated
  return (
    <div
      {...rest}
      data-component="project-avatar-v2"
      data-unread={unread ? "" : undefined}
      className={clsx(className)}
      style={style}
    >
      <div
        data-slot="project-avatar-surface"
        data-variant={variant ?? "gray"}
        data-has-image={src ? "" : undefined}
        data-generated={seed ? "" : undefined}
      >
        {src ? (
          <img src={src} draggable={false} data-slot="project-avatar-image" />
        ) : seed ? (
          <GeneratedAvatar seed={seed} />
        ) : (
          first(fallback)
        )}
      </div>
      {unread && <span data-slot="project-avatar-unread-dot" aria-hidden="true" />}
    </div>
  )
}
function GeneratedAvatar(props: { seed: string }) {
  const store = useContext(ProjectIconStoreContext)
  const stored = () => {
    const icon = store?.get(props.seed)

    // An icon from another generator style is replaced, so every project shows the current style.
    return icon?.style === GENERATED_PROJECT_ICON_STYLE ? icon : undefined
  }
  const icon = useMemo(() => stored() ?? generateProjectIcon(props.seed), [props.seed, store])
  const canvas = useRef<HTMLCanvasElement>(null)
  const avatar = useRef<ReturnType<typeof attachGeneratedAvatar> | undefined>(undefined)
  // The attach stays a getter so a repaint reads the icon current at that frame; the ref makes it stable across renders.
  const latest = useRef(icon)
  latest.current = icon
  useEffect(() => {
    if (!canvas.current) return
    avatar.current = attachGeneratedAvatar(canvas.current, () => latest.current)
    return () => avatar.current?.dispose()
  }, [icon])
  useEffect(() => {
    avatar.current?.refresh()
  }, [icon])
  useEffect(() => {
    if (store && !stored()) store.remember(props.seed, icon)
  }, [store, icon, props.seed])
  return <canvas ref={canvas} data-slot="project-avatar-generated" aria-hidden="true" />
}
