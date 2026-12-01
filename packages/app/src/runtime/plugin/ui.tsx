/** @jsxImportSource react */
import { createPortal } from "react-dom"
import { clsx } from "clsx"
import type { Ui, UiMenuItem } from "@aicraft/aix/gui"
import { Markdown } from "@aicraft/session-ui/markdown"
import { MarkdownProvider } from "@aicraft/session-ui/context/markdown"
import { Button } from "@aicraft/ui/button"
import { Dialog, DialogBody, DialogFooter, DialogHeader, DialogTitleGroup } from "@aicraft/ui/dialog"
import { Icon } from "@aicraft/ui/icon"
import { IconButton } from "@aicraft/ui/icon-button"
import { Keybind } from "@aicraft/ui/keybind"
import { Loader } from "@aicraft/ui/loader"
import { Menu } from "@aicraft/ui/menu"
import { Select } from "@aicraft/ui/select"
import { Switch } from "@aicraft/ui/switch"
import { TextInput } from "@aicraft/ui/text-input"
import { Tooltip } from "@aicraft/ui/tooltip"

const loaderSize = {
  small: 14,
  normal: 16,
  large: 20,
}

/**
 * `Ui`: the app's components behind the SDK's small, stable props. Each maps those props onto the real component, so
 * a plugin renders exactly what the app renders. The components keep no state of their own.
 */
export const ui: Ui = {
  Icon: (props) => <Icon name={props.name} size={props.size} className={props.className} />,
  Button: (props) => (
    <Button
      type={props.type ?? "button"}
      variant={props.variant}
      size={props.size}
      icon={props.busy ? undefined : props.icon}
      disabled={props.disabled || props.busy}
      aria-busy={props.busy || undefined}
      autoFocus={props.autofocus}
      className={props.className}
      onClick={(event: React.MouseEvent<HTMLButtonElement>) => props.onClick?.(event.nativeEvent)}
    >
      {props.busy && <Loader width={14} height={14} />}
      {props.children}
    </Button>
  ),
  IconButton: (props) => (
    <IconButton
      type="button"
      variant={props.variant ?? "ghost-muted"}
      size={props.size}
      disabled={props.disabled || props.busy}
      state={props.pressed ? "pressed" : undefined}
      aria-label={props.label}
      aria-pressed={props.pressed}
      aria-busy={props.busy || undefined}
      className={props.className}
      onClick={(event: React.MouseEvent<HTMLButtonElement>) => props.onClick?.(event.nativeEvent)}
      icon={props.busy ? <Loader /> : <Icon name={props.icon} />}
    />
  ),
  Tooltip: (props) => (
    <Tooltip
      placement={props.placement ?? "top"}
      value={
        <div className="flex items-center gap-2">
          <span>{props.value}</span>
          {!!props.keys?.length && <Keybind keys={[...(props.keys ?? [])]} variant="neutral" />}
        </div>
      }
    >
      {props.children}
    </Tooltip>
  ),
  Menu: (props) => (
    <Menu gutter={4} modal={false} placement={props.placement ?? "bottom-end"}>
      {props.trigger === "button" ? (
        <Menu.Trigger as={Button} variant="neutral" icon={props.icon} disabled={props.disabled}>
          {props.label}
        </Menu.Trigger>
      ) : (
        <Menu.Trigger
          as={IconButton}
          variant="ghost-muted"
          disabled={props.disabled}
          icon={<Icon name={props.icon ?? "outline-dots"} />}
          aria-label={props.label}
        />
      )}
      {createPortal(
        <Menu.Content>
          {props.items.map((entry) => {
            if (entry.type === "separator") return <Menu.Separator />

            if (entry.type === "group")
              return (
                <Menu.Group>
                  <Menu.GroupLabel>{entry.label}</Menu.GroupLabel>
                  {entry.items.map((item) => (
                    <MenuItem {...item} />
                  ))}
                </Menu.Group>
              )

            return <MenuItem {...entry} />
          })}
        </Menu.Content>,
        document.body,
      )}
    </Menu>
  ),
  MenuItem,
  MenuSeparator: () => <Menu.Separator />,
  MenuGroup: (props) => (
    <Menu.Group>
      <Menu.GroupLabel>{props.label}</Menu.GroupLabel>
      {props.children}
    </Menu.Group>
  ),
  MenuSub: (props) => (
    <Menu.Sub gutter={4} overflowPadding={16} overlap onOpenChange={(open) => props.onOpenChange?.(open)}>
      <Menu.SubTrigger
        disabled={props.disabled}
        className="[&_[data-slot=menu-v2-item-chevron]]:text-v2-icon-icon-muted"
      >
        {props.icon && <Icon name={props.icon} className="text-v2-icon-icon-muted" />}
        <span className="min-w-0 truncate">{props.label}</span>
      </Menu.SubTrigger>
      {createPortal(
        <Menu.SubContent className="w-max min-w-[172px] max-w-[calc(100vw-32px)]" aria-label={props.label}>
          {props.children}
        </Menu.SubContent>,
        document.body,
      )}
    </Menu.Sub>
  ),
  Loader: (props) => (
    <Loader
      width={loaderSize[props.size ?? "normal"]}
      height={loaderSize[props.size ?? "normal"]}
      className={props.className}
    />
  ),
  Dialog: (props) => {
    const footer = props.footer

    return (
      <Dialog
        fit={(props.size ?? "fit") === "fit"}
        size={props.size === "large" || props.size === "x-large" ? props.size : "normal"}
        variant={props.variant}
      >
        <DialogHeader hideClose={props.closable === false}>
          <DialogTitleGroup title={props.title} description={props.description} />
        </DialogHeader>
        {/* The body is the scroll container, so it owns the inset once instead of nesting a second padded scroller. */}
        <DialogBody flush className="min-h-0">
          <div
            data-scrollable
            className={clsx("min-h-0 flex-1 overflow-y-auto px-4", {
              "pb-4": !footer,
            })}
          >
            {props.children}
          </div>
        </DialogBody>
        {footer && <DialogFooter>{footer}</DialogFooter>}
      </Dialog>
    )
  },
  Switch: (props) => (
    <Switch
      checked={props.checked}
      onChange={(checked) => props.onChange(checked)}
      disabled={props.disabled || props.busy}
      hideLabel={props.hideLabel}
      description={props.description}
      aria-busy={props.busy || undefined}
      /* The label renders as a sibling span, not a `<label>`, so Radix has no accessible name without this. */
      aria-label={props.label}
    >
      {props.label}
    </Switch>
  ),
  TextInput: (props) => (
    <TextInput
      type={props.type ?? "text"}
      appearance={props.size === "large" ? "large" : "base"}
      value={props.value}
      placeholder={props.placeholder}
      aria-label={props.label}
      disabled={props.disabled}
      invalid={props.invalid}
      autoFocus={props.autofocus}
      className={props.className}
      onInput={(event) => props.onInput(event.currentTarget.value)}
      onKeyDown={(event) => {
        if (event.key !== "Enter" || event.nativeEvent.isComposing || !props.onSubmit) return
        event.preventDefault()
        props.onSubmit(event.currentTarget.value)
      }}
    />
  ),
  Select: (props) => (
    <Select
      options={[...props.options]}
      current={props.options.find((option) => option.value === props.value)}
      value={(option) => option.value}
      label={(option) => option.label}
      placeholder={props.placeholder}
      aria-label={props.label}
      disabled={props.disabled}
      invalid={props.invalid}
      placement={props.placement ?? "bottom-end"}
      gutter={6}
      className={props.className}
      onSelect={(option) => option && props.onChange(option.value)}
    />
  ),
  Keybind: (props) =>
    props.keys.length > 0 ? <Keybind keys={[...props.keys]} variant="neutral" className={props.className} /> : <></>,
  Markdown: (props) => <Markdown text={props.text} className={props.className} />,
  // The timeline's code block: a fenced block in Markdown, highlighted by the same worker. It shows the code as it is,
  // never a plugin's code block content, so a CodeBlock render can show its own source through it.
  Code: (props) => (
    <MarkdownProvider codeBlocks={false}>
      <Markdown text={fence(props.content, props.language)} className={props.className} />
    </MarkdownProvider>
  ),
  // The settings screen's markup. Its stylesheet loads with that screen, where every `SettingsPage` renders, so the
  // startup chunk does not carry it.
  SettingsLayout: (props) => (
    <>
      <div className="settings-tab-header">
        <div className="settings-tab-header-row">
          <div className="flex min-w-0 flex-col gap-1">
            <h2 className="settings-tab-title">{props.title}</h2>
            {props.description && <span className="text-11-regular text-v2-text-text-muted">{props.description}</span>}
          </div>
          <div className="settings-tab-header-actions">{props.actions}</div>
        </div>
      </div>
      <div className="settings-tab-body settings-tab-body--sectioned">{props.children}</div>
    </>
  ),
  SettingsSection: (props) => (
    <section className="settings-section" aria-label={props.title}>
      {props.title && <h3 className="settings-section-title">{props.title}</h3>}
      <div data-component="settings-list">{props.children}</div>
      {props.footer}
    </section>
  ),
  SettingsRow: (props) => {
    const description = props.description

    // Settings search reveals the row whose `data-action` is the entry it picked.
    return (
      <div data-component="settings-row" data-action={props.id}>
        <div data-slot="settings-row-copy">
          <div data-slot="settings-row-title">{props.title}</div>
          {description && <div data-slot="settings-row-description">{description}</div>}
        </div>
        <div data-slot="settings-row-control">{props.children}</div>
      </div>
    )
  },
}

function MenuItem(props: UiMenuItem) {
  return (
    <Menu.Item
      disabled={props.disabled}
      onSelect={() => props.onSelect()}
      shortcut={props.keys?.length ? <Keybind keys={[...props.keys]} variant="neutral" /> : undefined}
    >
      {props.icon && <Icon name={props.icon} className="text-v2-icon-icon-muted" />}
      <span className="min-w-0 truncate">{props.label}</span>
    </Menu.Item>
  )
}

// A fence longer than any run of backticks in the code, so no line of the code can close it. The language keeps only
// the characters a fence's info string may hold.
function fence(content: string, language: string | undefined) {
  const longest = Array.from(content.matchAll(/`+/g)).reduce((most, run) => Math.max(most, run[0].length), 0)
  const ticks = "`".repeat(Math.max(3, longest + 1))
  const info = (language ?? "").replace(/[^\w#+.-]/g, "")

  return `${ticks}${info}\n${content.endsWith("\n") ? content : `${content}\n`}${ticks}`
}
