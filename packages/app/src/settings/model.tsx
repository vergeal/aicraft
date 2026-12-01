/** @jsxImportSource react */
import { useEffect } from "react";
import { useStore } from "@aicraft/ui/state/react";
import { useMediaQuery } from "@/settings/media-query";
import { mutate, type Store } from "@aicraft/ui/state";
import { Effect, Option, Predicate, Schema, SchemaGetter } from "effect";
import { createSimpleContext } from "@aicraft/ui/context";
import { setNewIcons } from "@aicraft/ui/icon";
import { timelinePresets, type TimelineCategory } from "@aicraft/session-ui/timeline/detail";
import { usePersisted } from "@/runtime/persistence/storage";
import { Persistence } from "@/runtime/persistence/schema";
import { ScopedKey, type ServerScope } from "@/runtime/server/scope";

export type Settings = typeof settingsSchema.Type;

export type WorkspaceDefaultDestination = Settings["workspaces"]["defaultDestination"];

export type FollowUpBehavior = Settings["general"]["followUpBehavior"];

export type TranscriptViewMode = Settings["general"]["transcriptView"];

export type CollapseTiming = Settings["general"]["collapseTiming"];

export type FoldedReplies = Settings["general"]["foldedReplies"];

export type BackgroundActivity = Settings["general"]["backgroundActivity"];

export type TimelineWidth = Settings["general"]["timelineWidth"];

export type TabLayout = Settings["appearance"]["tabLayout"];

export type ReduceMotion = Settings["appearance"]["reduceMotion"];

export type NotificationSettings = Settings["notifications"];

export type SoundSettings = Settings["sounds"];

// Names a project for per-project settings: project IDs are only unique within one server.
export function projectSettingsKey(scope: ServerScope, projectID: string | undefined) {
  return projectID ? ScopedKey.from(scope, projectID) : undefined;
}

// The app ships no font file: every role resolves to system-installed faces from the first frame.
const uiFamily = '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Helvetica Neue", Helvetica, Arial, sans-serif';

// No bare `monospace` tail: on Windows it resolves CJK to SimSun before the CJK faces below.
const codeFamily = '"SF Mono", "JetBrains Mono", "Fira Code", Consolas, "Liberation Mono", Menlo, Courier, "PingFang SC", "Microsoft YaHei"';

// The terminal draws fixed cells itself, so a bare `monospace` tail is safe and keeps a usable face on every OS.
const terminalFamily = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";

/** CSS Fonts generic and system family keywords, which must stay unquoted. */
const genericFamilies = new Set(["serif", "sans-serif", "monospace", "cursive", "fantasy", "system-ui", "ui-serif", "ui-sans-serif", "ui-monospace", "ui-rounded", "emoji", "math", "fangsong", "-apple-system", "blinkmacsystemfont"]);

/**
 * Normalize user input into a CSS font-family list. Names are comma separated; quotes, backslashes, angle
 * brackets, and control characters are dropped, and every non-generic name is double-quoted, so the result is
 * always a valid list safe to embed in inline CSS. Normalizing a result returns it unchanged.
 */
export function normalizeFontFamily(value: string) {
  return value.split(",").map(name => name.replace(/["'\\<>\u0000-\u001f\u007f]/gu, "").replace(/\s+/gu, " ").trim()).filter(name => name !== "").map(name => genericFamilies.has(name.toLowerCase()) ? name : `"${name}"`).join(", ");
}

function stack(font: string | undefined, base: string) {
  const list = normalizeFontFamily(font ?? "");

  // `system-ui` was the picker's "System" sentinel: an empty override, not a requested face.
  if (list === "" || list === "system-ui") return base;

  return `${list}, ${base}`;
}

export function monoFontFamily(font: string | undefined) {
  return stack(font, codeFamily);
}

export function sansFontFamily(font: string | undefined) {
  return stack(font, uiFamily);
}

export function terminalFontFamily(font: string | undefined) {
  return stack(font, terminalFamily);
}

const placementSchema = Schema.Literals(["separate", "grouped", "hidden"]);

const detailsSchema = Schema.Literals(["collapsed", "expanded"]);

const activitySchema = Persistence.struct({
  placement: placementSchema,
  details: detailsSchema
});

const placementOnlySchema = Persistence.struct({
  placement: placementSchema
});

const generalSchema = Persistence.struct({
  // Retired preferences without readers; kept so stored values still decode and round-trip.
  autoSave: Persistence.optional(Schema.Boolean),
  showFileTree: Persistence.optional(Schema.Boolean),
  showTurnNavigator: Persistence.optional(Schema.Boolean),
  // Owned by the updater plugin, which copies it out once; kept so settings rewrites cannot drop it first.
  releaseNotes: Persistence.optional(Schema.Boolean),
  showNavigation: Persistence.optional(Schema.Boolean),
  showSearch: Persistence.optional(Schema.Boolean),
  showTerminal: Persistence.optional(Schema.Boolean),
  timelineDetail: Persistence.struct({
    shell: activitySchema,
    edit: activitySchema,
    thinking: activitySchema,
    subagents: placementOnlySchema,
    notices: placementOnlySchema,
    tools: placementOnlySchema,
    commentary: placementOnlySchema
  }),
  showCustomAgents: Schema.Boolean,
  showTurnDiffs: Schema.Boolean,
  backgroundActivity: Schema.Literals(["off", "left", "center", "right"]),
  timelineWidth: Schema.Literals(["focused", "comfortable", "wide"]),
  // The "New icons" design experiment, off until it ships.
  newIcons: Schema.Boolean,
  // The "Fold long messages" experiment, off until it ships.
  foldUserMessages: Schema.Boolean,
  // The redesigned keyboard-first question dock, off until it ships.
  newQuestionUI: Schema.Boolean,
  mobileTitlebarPosition: Schema.Literals(["top", "bottom"]),
  // Owned by the review plugin, which copies it out once; kept so settings rewrites cannot drop it first.
  mobileDiffWrap: Persistence.optional(Schema.Boolean),
  followUpBehavior: Schema.Literals(["queue", "steer"]),
  transcriptView: Schema.Literals(["compact", "standard", "detailed", "verbose"]),
  collapseTiming: Schema.Literals(["completion", "next-input"]),
  foldedReplies: Schema.Literals(["all", "final"])
});

const appearanceSchema = Persistence.struct({
  fontSize: Schema.Number,
  mono: Schema.String,
  sans: Schema.String,
  terminal: Schema.String,
  // "inbox" is experimental: the vertical layout with a server-wide session inbox in place of tabs.
  tabLayout: Schema.Literals(["horizontal", "vertical", "inbox"]),
  sidebarOpen: Persistence.optional(Schema.Boolean),
  // The width the user pinned by dragging the navigation edge. Absent means the default column width.
  sidebarWidth: Persistence.optional(Schema.Number),
  // "always" and "never" replaced the old "on" and "off", which `settingsPersistence` still reads.
  reduceMotion: Schema.Literals(["system", "always", "never"])
});

const permissionsSchema = Persistence.struct({
  // The default for every project.
  autoApprove: Schema.Boolean,
  // Projects that override the default, keyed by server scope and project ID. Absent projects use the default.
  autoApproveProjects: Persistence.record(Schema.Boolean.pipe(Schema.catchDecoding(() => Effect.succeed(Option.none()))))
});

const workspacesSchema = Persistence.struct({
  defaultDestination: Schema.Literals(["local", "new"])
});

const notificationsSchema = Persistence.struct({
  agent: Schema.Boolean,
  permissions: Schema.Boolean,
  questions: Schema.Boolean,
  errors: Schema.Boolean
});

const soundsSchema = Persistence.struct({
  agentEnabled: Schema.Boolean,
  agent: Schema.String,
  permissionsEnabled: Schema.Boolean,
  permissions: Schema.String,
  questionsEnabled: Schema.Boolean,
  questions: Schema.String,
  errorsEnabled: Schema.Boolean,
  errors: Schema.String
});

export const settingsSchema = Persistence.struct({
  general: generalSchema,
  // Owned by the details plugin, which copies it out once; kept so settings rewrites cannot drop it first.
  sessionSummary: Schema.optional(Persistence.struct({
    projectExpanded: Schema.Boolean,
    serverExpanded: Schema.Boolean
  })),
  appearance: appearanceSchema,
  keybinds: Persistence.record(Schema.String.pipe(Schema.catchDecoding(() => Effect.succeed(Option.none())))),
  permissions: permissionsSchema,
  workspaces: workspacesSchema,
  notifications: notificationsSchema,
  sounds: soundsSchema
});

function storedTimelineCategory(category: TimelineCategory) {
  return Persistence.optional(Schema.Union([Persistence.legacy({
    placement: Persistence.optional(placementSchema),
    details: Persistence.optional(detailsSchema)
  }), Schema.Literals(["expanded", "collapsed", "hidden", "visible"])]).pipe(Schema.decode({
    decode: SchemaGetter.transform(value => {
      if (!Predicate.isString(value)) return value;

      return {
        placement: value === "hidden" ? "hidden" : category === "subagents" ? "separate" : category === "tools" ? "grouped" : value === "expanded" ? "separate" : value === "collapsed" ? "grouped" : undefined,
        details: value === "expanded" ? "expanded" : "collapsed"
      };
    }),
    encode: SchemaGetter.passthrough()
  })));
}

function legacyTimelineActivity(value: boolean | "hidden" | "compact" | "full" | null | undefined) {
  if (value === undefined || value === null) return;
  const expanded = value === true || value === "full";

  return {
    placement: value === "hidden" ? "hidden" : expanded ? "separate" : "grouped",
    details: expanded ? "expanded" : "collapsed"
  } as const;
}

// Reduce motion used to store "on" and "off", which read as the opposite of what they did.
// oxlint-disable-next-line anti-slop/no-unknown-parameters -- a migration reads any persisted value; unrecognized ones pass through untouched
function legacyReduceMotion(value: unknown) {
  if (value === "on") return "always";

  if (value === "off") return "never";

  return value;
}

export const settingsPersistence = Persistence.migrate(settingsSchema, Persistence.legacy({
  general: Persistence.optional(Persistence.legacy({
    // Keep invalid explicit values distinct from absent values so legacy preferences cannot replace them.
    timelineDetail: Schema.optional(Schema.NullOr(Persistence.legacy({
      shell: storedTimelineCategory("shell"),
      edit: storedTimelineCategory("edit"),
      thinking: storedTimelineCategory("thinking"),
      subagents: storedTimelineCategory("subagents"),
      notices: storedTimelineCategory("notices"),
      tools: storedTimelineCategory("tools")
    }))).pipe(Schema.catchDecoding(() => Effect.succeed(Option.some(null)))),
    reasoningMode: Schema.optional(Schema.NullOr(Schema.Literals(["hidden", "compact", "full"]))).pipe(Schema.catchDecoding(() => Effect.succeed(Option.some(null)))),
    showReasoningSummaries: Persistence.optional(Schema.Boolean),
    shellToolPartsExpanded: Persistence.optional(Schema.Boolean),
    editToolPartsExpanded: Persistence.optional(Schema.Boolean)
  }))
}).pipe(Schema.decode({
  decode: SchemaGetter.transform(value => {
    const general = value.general;
    const appearance = value.appearance;

    const mapped = Predicate.isObject(appearance) ? {
      ...appearance,
      // Inter shipped as the UI face until it was removed from the bundle; an empty value selects the default.
      sans: appearance.sans === "Inter" ? "" : appearance.sans,
      reduceMotion: legacyReduceMotion(appearance.reduceMotion)
    } : appearance;

    const base = {
      ...value,
      appearance: mapped
    };

    if (!general || general.timelineDetail !== undefined) return base;

    return {
      ...base,
      general: {
        ...general,
        timelineDetail: {
          shell: legacyTimelineActivity(general.shellToolPartsExpanded),
          edit: legacyTimelineActivity(general.editToolPartsExpanded),
          thinking: legacyTimelineActivity(general.reasoningMode === undefined ? general.showReasoningSummaries : general.reasoningMode)
        }
      }
    };
  }),
  encode: SchemaGetter.transform(value => value)
})));

export const defaultSettings: Settings = {
  general: {
    // The settings page no longer offers timeline detail presets; the timeline ships text only.
    timelineDetail: {
      ...timelinePresets.find(preset => preset.id === "text-only")!.value
    },
    showCustomAgents: false,
    showTurnDiffs: false,
    backgroundActivity: "left",
    timelineWidth: "comfortable",
    newIcons: false,
    foldUserMessages: false,
    newQuestionUI: false,
    mobileTitlebarPosition: "top",
    followUpBehavior: "queue",
    transcriptView: isDesktopRuntime() ? "standard" : "detailed",
    collapseTiming: "completion",
    foldedReplies: "final"
  },
  appearance: {
    fontSize: 14,
    mono: "",
    sans: "",
    terminal: "",
    tabLayout: "horizontal",
    reduceMotion: "system"
  },
  keybinds: {},
  permissions: {
    autoApprove: false,
    autoApproveProjects: {}
  },
  workspaces: {
    defaultDestination: "local"
  },
  notifications: {
    agent: false,
    permissions: true,
    questions: true,
    errors: false
  },
  sounds: {
    agentEnabled: true,
    agent: "staplebops-01",
    permissionsEnabled: true,
    permissions: "staplebops-02",
    questionsEnabled: true,
    questions: "staplebops-05",
    errorsEnabled: true,
    errors: "nope-03"
  }
};

// A setting is read through a subscription: the store is external, and a memo would freeze the value
// this render saw, so a change made anywhere else would never reach a component.
function settingReader(store: Store<Settings>) {
  return <T,>(read: (state: Settings) => T | undefined, fallback: T) => useStore(store, (state) => read(state) ?? fallback);
}

/** The desktop renderer exposes `window.electron`; the web build never does. */
function isDesktopRuntime() {
  return typeof window !== "undefined" && "electron" in window;
}

export const {
  use: useSettings,
  provider: SettingsProvider
} = createSimpleContext({
  name: "Settings",
  gate: false,
  init: () => {
    const [store, , , ready] = usePersisted({
      key: "settings.v3"
    }, settingsPersistence, defaultSettings);

    const withDefault = settingReader(store);
    const showCustomAgents = withDefault((state) => state.general?.showCustomAgents, defaultSettings.general.showCustomAgents);
    const fontSize = withDefault((state) => state.appearance?.fontSize, defaultSettings.appearance.fontSize);
    const monoFont = withDefault((state) => state.appearance?.mono, defaultSettings.appearance.mono);
    const sansFont = withDefault((state) => state.appearance?.sans, defaultSettings.appearance.sans);
    useEffect(() => {
      if (typeof document === "undefined") return;
      const root = document.documentElement;
      root.style.setProperty("--font-family-mono", monoFontFamily(monoFont));
      root.style.setProperty("--font-family-sans", sansFontFamily(sansFont));
      // UI chrome keeps the design scale (14px) so menus, lists and controls stay stable;
      // only the conversation body follows the reader's size setting.
      const px = (value: number) => `${Math.round(value * fontSize / 14 * 100) / 100}px`;
      root.style.setProperty("--font-size-small", "14px");
      root.style.setProperty("--font-size-base", "14px");
      root.style.setProperty("--font-size-large", "18px");
      root.style.setProperty("--font-size-x-large", "20px");
      root.style.setProperty("--content-font-size", px(14));
    }, [monoFont, sansFont, fontSize]);
    const newIcons = withDefault((state) => state.general?.newIcons, defaultSettings.general.newIcons);
    useEffect(() => setNewIcons(newIcons), [newIcons]);
    const reduceMotion = withDefault((state) => state.appearance?.reduceMotion, defaultSettings.appearance.reduceMotion);
    const systemReducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");

    // Motion styles key off this attribute instead of the media query so the setting can override the system.
    useEffect(() => {
      if (typeof document === "undefined") return;
      const reduce = reduceMotion === "system" ? systemReducedMotion : reduceMotion === "always";
      document.documentElement.dataset.motion = reduce ? "reduce" : "full";
    }, [reduceMotion, systemReducedMotion]);
    const timelineWidth = withDefault((state) => state.general?.timelineWidth, defaultSettings.general.timelineWidth);

    // The session column's width token keys off this attribute, so every surface sharing it follows the setting.
    useEffect(() => {
      if (typeof document === "undefined") return;
      document.documentElement.dataset.timelineWidth = timelineWidth;
    }, [timelineWidth]);
    const autoApproveDefault = withDefault((state) => state.permissions?.autoApprove, defaultSettings.permissions.autoApprove);

    // A project's explicit choice, or undefined when it uses the default.
    const autoApproveOverride = (project: ScopedKey | undefined) => project ? store.permissions?.autoApproveProjects?.[project] : undefined;

    return {
      ready,
      get current() {
        return store;
      },
      general: {
        timelineDetail: withDefault((state) => state.general?.timelineDetail, defaultSettings.general.timelineDetail),
        showCustomAgents,
        setShowCustomAgents(value: boolean) {
          mutate(store, d => {
            d.general.showCustomAgents = value;
          });
        },
        showTurnDiffs: withDefault((state) => state.general?.showTurnDiffs, defaultSettings.general.showTurnDiffs),
        backgroundActivity: withDefault((state) => state.general?.backgroundActivity, defaultSettings.general.backgroundActivity),
        timelineWidth,
        setTimelineWidth(value: TimelineWidth) {
          mutate(store, d => {
            d.general.timelineWidth = value;
          });
        },
        newIcons,
        setNewIcons(value: boolean) {
          mutate(store, d => {
            d.general.newIcons = value;
          });
        },
        foldUserMessages: withDefault((state) => state.general?.foldUserMessages, defaultSettings.general.foldUserMessages),
        setFoldUserMessages(value: boolean) {
          mutate(store, d => {
            d.general.foldUserMessages = value;
          });
        },
        newQuestionUI: withDefault((state) => state.general?.newQuestionUI, defaultSettings.general.newQuestionUI),
        setNewQuestionUI(value: boolean) {
          mutate(store, d => {
            d.general.newQuestionUI = value;
          });
        },
        mobileTitlebarPosition: withDefault((state) => state.general?.mobileTitlebarPosition, defaultSettings.general.mobileTitlebarPosition),
        setMobileTitlebarPosition(value: "top" | "bottom") {
          mutate(store, d => {
            d.general.mobileTitlebarPosition = value;
          });
        },
        followUpBehavior: withDefault((state) => state.general?.followUpBehavior, defaultSettings.general.followUpBehavior),
        setFollowUpBehavior(value: FollowUpBehavior) {
          mutate(store, d => {
            d.general.followUpBehavior = value;
          });
        },
        transcriptView: withDefault((state) => state.general?.transcriptView, defaultSettings.general.transcriptView),
        setTranscriptView(value: "compact" | "standard" | "detailed" | "verbose") {
          mutate(store, d => {
            d.general.transcriptView = value;
          });
        },
        collapseTiming: withDefault((state) => state.general?.collapseTiming, defaultSettings.general.collapseTiming),
        setCollapseTiming(value: "completion" | "next-input") {
          mutate(store, d => {
            d.general.collapseTiming = value;
          });
        },
        foldedReplies: withDefault((state) => state.general?.foldedReplies, defaultSettings.general.foldedReplies)
      },
      visibility: {
        customAgents: showCustomAgents
      },
      appearance: {
        fontSize,
        setFontSize(value: number) {
          mutate(store, d => {
            d.appearance.fontSize = value;
          });
        },
        font: withDefault((state) => state.appearance?.mono, defaultSettings.appearance.mono),
        setFont(value: string) {
          mutate(store, d => {
            d.appearance.mono = value.trim();
          });
        },
        uiFont: withDefault((state) => state.appearance?.sans, defaultSettings.appearance.sans),
        setUIFont(value: string) {
          mutate(store, d => {
            d.appearance.sans = value.trim();
          });
        },
        terminalFont: withDefault((state) => state.appearance?.terminal, defaultSettings.appearance.terminal),
        setTerminalFont(value: string) {
          mutate(store, d => {
            d.appearance.terminal = value.trim();
          });
        },
        tabLayout: withDefault((state) => state.appearance?.tabLayout, defaultSettings.appearance.tabLayout),
        sidebarOpen: withDefault((state) => state.appearance?.sidebarOpen, true),
        setSidebarOpen(value: boolean) {
          mutate(store, d => {
            d.appearance.sidebarOpen = value;
          });
        },
        // A command keeps the closure from the render that registered it, so its toggle has to read the stored value
        // rather than a snapshot captured at mount.
        toggleSidebarOpen() {
          mutate(store, d => {
            d.appearance.sidebarOpen = !(d.appearance.sidebarOpen ?? true);
          });
        },
        sidebarWidth: withDefault((state) => state.appearance?.sidebarWidth, 300),
        setSidebarWidth(value: number) {
          mutate(store, d => {
            d.appearance.sidebarWidth = value;
          });
        },
        reduceMotion,
        setReduceMotion(value: ReduceMotion) {
          mutate(store, d => {
            d.appearance.reduceMotion = value;
          });
        }
      },
      keybinds: {
        get: (action: string) => store.keybinds?.[action],
        set(action: string, keybind: string) {
          mutate(store, d => {
            d.keybinds[action] = keybind;
          });
        },
        reset(action: string) {
          // A returned object would merge into the stored one, keeping the key; delete it on the draft itself.
          mutate(store, (d) => {
            delete d.keybinds[action];
          });
        },
        resetAll() {
          mutate(store, d => {
            d.keybinds = {};
          });
        }
      },
      permissions: {
        autoApproveDefault,
        setAutoApproveDefault(value: boolean) {
          mutate(store, d => {
            d.permissions.autoApprove = value;
          });
        },
        autoApproveOverride,
        // Undefined makes the project use the default again.
        setAutoApproveOverride(project: ScopedKey, value: boolean | undefined) {
          const projects = {
            ...store.permissions?.autoApproveProjects
          };

          if (value === undefined) delete projects[project];else projects[project] = value;
          mutate(store, d => {
            d.permissions.autoApproveProjects = projects;
          });
        },
        // Whether a project's requests are approved without asking.
        autoApproves: (project: ScopedKey | undefined) => autoApproveOverride(project) ?? autoApproveDefault,
        // Whether any request on the server may be approved without asking.
        autoApprovesOnServer(scope: ServerScope) {
          if (autoApproveDefault) return true;
          const prefix = ScopedKey.prefix(scope);

          return Object.entries(store.permissions?.autoApproveProjects ?? {}).some(([key, value]) => value && key.startsWith(prefix));
        }
      },
      workspaces: {
        defaultDestination: withDefault((state) => state.workspaces?.defaultDestination, defaultSettings.workspaces.defaultDestination),
        setDefaultDestination(value: WorkspaceDefaultDestination) {
          mutate(store, d => {
            d.workspaces = {
              ...defaultSettings.workspaces,
              ...d.workspaces,
              defaultDestination: value
            };
          });
        }
      },
      notifications: {
        agent: withDefault((state) => state.notifications?.agent, defaultSettings.notifications.agent),
        setAgent(value: boolean) {
          mutate(store, d => {
            d.notifications.agent = value;
          });
        },
        permissions: withDefault((state) => state.notifications?.permissions, defaultSettings.notifications.permissions),
        setPermissions(value: boolean) {
          mutate(store, d => {
            d.notifications.permissions = value;
          });
        },
        questions: withDefault((state) => state.notifications?.questions, defaultSettings.notifications.questions),
        setQuestions(value: boolean) {
          mutate(store, d => {
            d.notifications.questions = value;
          });
        },
        errors: withDefault((state) => state.notifications?.errors, defaultSettings.notifications.errors),
        setErrors(value: boolean) {
          mutate(store, d => {
            d.notifications.errors = value;
          });
        }
      },
      sounds: {
        agentEnabled: withDefault((state) => state.sounds?.agentEnabled, defaultSettings.sounds.agentEnabled),
        setAgentEnabled(value: boolean) {
          mutate(store, d => {
            d.sounds.agentEnabled = value;
          });
        },
        agent: withDefault((state) => state.sounds?.agent, defaultSettings.sounds.agent),
        setAgent(value: string) {
          mutate(store, d => {
            d.sounds.agent = value;
          });
        },
        permissionsEnabled: withDefault((state) => state.sounds?.permissionsEnabled, defaultSettings.sounds.permissionsEnabled),
        setPermissionsEnabled(value: boolean) {
          mutate(store, d => {
            d.sounds.permissionsEnabled = value;
          });
        },
        permissions: withDefault((state) => state.sounds?.permissions, defaultSettings.sounds.permissions),
        setPermissions(value: string) {
          mutate(store, d => {
            d.sounds.permissions = value;
          });
        },
        questionsEnabled: withDefault((state) => state.sounds?.questionsEnabled, defaultSettings.sounds.questionsEnabled),
        setQuestionsEnabled(value: boolean) {
          mutate(store, d => {
            d.sounds.questionsEnabled = value;
          });
        },
        questions: withDefault((state) => state.sounds?.questions, defaultSettings.sounds.questions),
        setQuestions(value: string) {
          mutate(store, d => {
            d.sounds.questions = value;
          });
        },
        errorsEnabled: withDefault((state) => state.sounds?.errorsEnabled, defaultSettings.sounds.errorsEnabled),
        setErrorsEnabled(value: boolean) {
          mutate(store, d => {
            d.sounds.errorsEnabled = value;
          });
        },
        errors: withDefault((state) => state.sounds?.errors, defaultSettings.sounds.errors),
        setErrors(value: string) {
          mutate(store, d => {
            d.sounds.errors = value;
          });
        }
      }
    };
  }
});
