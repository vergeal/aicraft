/** @jsxImportSource react */
export function SessionHeaderSpacer(props: { visible: boolean }) {
  const isDesktop = createMediaQuery("(min-width: 768px)")
  return isDesktop() && props.visible && <div className="size-7 shrink-0" aria-hidden />
}
