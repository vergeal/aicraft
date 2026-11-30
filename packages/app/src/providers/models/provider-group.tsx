/** @jsxImportSource react */
import { clsx } from "clsx";
import { Badge } from "@aicraft/ui/badge";
import { Icon } from "@aicraft/ui/icon";
import { IconButton } from "@aicraft/ui/icon-button";
import { iconNames, type IconName } from "@aicraft/ui/icons/provider";
import { Menu } from "@aicraft/ui/menu";
import { ProviderIcon } from "@aicraft/ui/provider-icon";
import { JSX, useMemo, ReactNode } from "react";
import { consoleProviderGroup, consoleProviderName } from "@/providers/catalog/console";
import { AicraftLogo } from "@/providers/aicraft-logo";
import { useLanguage } from "@/runtime/i18n/language";
import customManagedProvider from "@/providers/custom-managed-provider.svg";
import "@/settings/settings.css"
type ModelProvider = {
  id: string;
  canonical?: string;
  name: string;
};
type ModelItem = {
  provider: ModelProvider & {
    integrationID?: string;
  };
  cost?: {
    input: number;
  };
};
type ModelGroup<T> = {
  category: string;
  items: T[];
};
export const CONSOLE_GROUP_KEY = "console:aicraft";
function CustomManagedProviderIcon(props: {
  className?: string;
}) {
  return <img data-component="custom-managed-provider-icon" src={customManagedProvider} alt="" className={props.className} />;
}
export function ProviderModelIcon(props: {
  provider: ModelProvider;
  className?: string;
}) {
  const icon = [props.provider.canonical, props.provider.canonical?.replace(/-token-plan$/, ""), props.provider.id.replace(/^console-/, "")].find((id): id is IconName => !!id && id !== "synthetic" && iconNames.includes(id as IconName));
  if (props.provider.id === "opencode") return <AicraftLogo className={`size-4 ${props.className ?? ""}`} />;
  if (!icon) return <CustomManagedProviderIcon className={`size-4 ${props.className ?? ""}`} />;
  return <ProviderIcon id={icon} width={16} height={16} className={props.className} />;
}

/** Detects the Console workspace from every listed model, so a search that hides some providers keeps the group. */
export function consoleModelGroup<T extends ModelItem>(items: readonly T[]) {
  return consoleProviderGroup([...new Map(items.map(item => [item.provider.id, item.provider])).values()]);
}

/** Provider sections for a model list, with Console workspace providers nested under one AI Craft Console section. */
export function ProviderModelSections<T extends ModelItem>(props: {
  groups: ModelGroup<T>[];
  managed: ReturnType<typeof consoleModelGroup<T>>;
  expanded: (key: string) => boolean;
  disabled: boolean;
  onExpandedChange: (key: string, expanded: boolean) => void;
  rows: (items: T[]) => JSX.Element;
  /** Trailing control in a direct provider's header. */
  action?: (group: ModelGroup<T>) => JSX.Element;
  onSetVisibility?: (providerID: string, visible: boolean) => void;
  ref?: (providerID: string, element: HTMLElement) => void;
}) {
  type Section = {
    group?: ModelGroup<T>;
    managed?: {
      group: NonNullable<ReturnType<typeof consoleModelGroup<T>>>;
      providers: ModelGroup<T>[];
    };
  };
  const language = useLanguage();
  const sections = useMemo((): Section[] => {
    const managed = props.managed;
    const ids = new Set(managed?.providers.map(provider => provider.id));
    const nested = props.groups.filter(group => ids.has(group.category));
    if (!managed || nested.length === 0) return props.groups.map(group => ({ group }));
    const first = props.groups.findIndex(group => ids.has(group.category));
    return props.groups.flatMap((group, index): Section[] => {
      if (!ids.has(group.category)) return [{ group }];
      if (index !== first) return [];
      return [{ managed: { group: managed, providers: nested } }];
    });
  }, [props.groups, props.managed]);

  // Only the keyless catalog is free; a Zen key or Console account keeps the provider's own name.
  const name = (group: ModelGroup<T>) => group.category === "opencode" && group.items.every(item => !item.cost?.input) ? language.t("provider.connect.aicraft.freeName") : group.items[0].provider.name;
  function Header(input: {
    id: string;
    icon: ReactNode;
    title: ReactNode;
    /** The title's plain text, for the native tooltip a truncated title needs. */
    titleText: string;
    badge?: string;
    /** Omitted where the caller shows no model count, such as the connect dialog's provider list. */
    count?: number;
    action?: ReactNode;
  }) {
    return <h3 className={clsx("settings-models-group-header", {
      "justify-between": !!input.action
    })}>
        <button type="button" className="settings-models-group-trigger" aria-expanded={props.expanded(input.id)} disabled={props.disabled} onClick={() => props.onExpandedChange(input.id, !props.expanded(input.id))}>
          <span className="settings-models-group-chevron">
            <Icon name="chevron-down" size="small" className={clsx({
            collapsed: !props.expanded(input.id)
          })} />
          </span>
          <span className="settings-models-group-label">
            {input.icon}
            <bdi className="settings-models-group-title" title={input.titleText}>
              {input.title}
            </bdi>
            {input.badge && <Badge>{input.badge}</Badge>}
            {input.count && <span className="settings-models-group-count">
                {language.plural("settings.models.count", input.count)}
              </span>}
          </span>
        </button>
        {input.action}
      </h3>;
  }
  const setProviderVisibility = props.onSetVisibility;
  return sections.map(section => {
    const managed = section.managed;
    if (managed) return <section className="settings-section" data-component="settings-models-console" data-expanded={props.expanded(CONSOLE_GROUP_KEY) ? "" : undefined}>
        <Header id={CONSOLE_GROUP_KEY} icon={<AicraftLogo className="size-4 shrink-0" />} title={language.t("provider.connect.aicraft.name")} titleText={language.t("provider.connect.aicraft.name")} badge={managed.group.workspace} count={managed.providers.reduce((total, group) => total + group.items.length, 0)} />
        {props.expanded(CONSOLE_GROUP_KEY) && <div className="provider-model-groups settings-models-console-groups">
            {managed.providers.map(group => <ProviderModelGroup ref={element => {
          if (element) props.ref?.(group.category, element);
        }} provider={group.items[0].provider} name={consoleProviderName(managed.group, group.items[0].provider.name)} count={group.items.length} expanded={props.expanded(group.category)} disabled={props.disabled} onSetVisibility={setProviderVisibility ? visible => setProviderVisibility(group.category, visible) : undefined} onExpandedChange={value => props.onExpandedChange(group.category, value)}>
                {props.rows(group.items)}
              </ProviderModelGroup>)}
          </div>}
      </section>;

    const group = section.group;
    if (!group) return null;
    return <section ref={element => {
      if (element) props.ref?.(group.category, element);
    }} className="settings-section" data-component="settings-models-provider" data-expanded={props.expanded(group.category) ? "" : undefined}>
          <Header id={group.category} icon={<ProviderModelIcon provider={group.items[0].provider} className="shrink-0" />} title={name(group)} titleText={name(group)} count={group.items.length} action={props.action?.(group)} />
          {props.expanded(group.category) && props.rows(group.items)}
        </section>;
  });
}
export function ProviderModelGroup(props: {
  provider: ModelProvider;
  name?: string;
  /** Omitted where the caller shows no model count, such as the connect dialog's provider list. */
  count?: number;
  expanded: boolean;
  disabled?: boolean;
  onSetVisibility?: (visible: boolean) => void;
  children: ReactNode;
  ref?: (element: HTMLElement) => void;
  onExpandedChange: (expanded: boolean) => void;
}) {
  const language = useLanguage();
  // Radix's Content already portals, so the extra `createPortal` the Kobalte version needed is gone.
  const setVisibility = props.onSetVisibility;
  return <section ref={props.ref} className="provider-model-group" data-component="provider-model-group" data-provider={props.provider.id} data-expanded={props.expanded ? "" : undefined}>
      <h3 className="provider-model-group-header">
        <button type="button" className="provider-model-group-trigger" aria-expanded={props.expanded} disabled={props.disabled} onClick={() => props.onExpandedChange(!props.expanded)}>
          <span className="provider-model-group-label">
            <ProviderModelIcon provider={props.provider} className="shrink-0" />
            <bdi className="provider-model-group-title" title={props.name ?? props.provider.name}>
              {props.name ?? props.provider.name}
            </bdi>
            {props.count && <span className="provider-model-group-count">
                {language.plural("settings.models.count", props.count)}
              </span>}
            <Icon name="chevron-down" size="small" className={clsx({
            "provider-model-group-chevron": true,
            collapsed: !props.expanded
          })} />
          </span>
        </button>
        {setVisibility && <div className="provider-model-group-actions">
            <Menu gutter={4} modal={false} placement="bottom-end">
              <Menu.Trigger as={IconButton} variant="ghost-muted" size="small" icon={<Icon name="outline-dots" />} disabled={props.disabled} aria-label={language.t("common.moreOptions")} />
              <Menu.Content>
                <Menu.Item onSelect={() => setVisibility(true)}>
                  {language.t("settings.models.enableAll")}
                </Menu.Item>
                <Menu.Item onSelect={() => setVisibility(false)}>
                  {language.t("settings.models.disableAll")}
                </Menu.Item>
              </Menu.Content>
            </Menu>
          </div>}
      </h3>
      {props.expanded && <div className="provider-model-group-models">{props.children}</div>}
    </section>;
}