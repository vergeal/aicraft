/** @jsxImportSource react */
// Current Session tool presentation grouped by visual family.
import { Fragment, JSX, useCallback, useEffect, useId, useMemo, useRef, createElement, useState } from "react";
import { type Component, useResizeObserver } from "@aicraft/ui/react";
import { Effect, Option, Schema } from "effect";
import { createTwoFilesPatch, diffLines } from "diff";
import { type SessionSummary, useData } from "../context";
import { useFileComponent } from "@aicraft/ui/context/file";
import { type UiI18n, useI18n } from "@aicraft/ui/context/i18n";
import { BasicTool, GenericTool } from "../components/basic-tool";
import { createDisclosure } from "../components/disclosure";
import { FileIcon } from "@aicraft/ui/file-icon";
import { Icon } from "@aicraft/ui/icon";
import { ToolErrorCard } from "../components/tool-error-card";
import { DiffChanges } from "@aicraft/ui/diff-changes";
import { Markdown } from "../components/markdown";
import { createMarkdownImages } from "../components/markdown-image";
import { createImagePreview } from "../components/image-preview";
import { useMarkdown } from "../context/markdown";
import { getDirectory, getFilename } from "@aicraft/util/path";
import { checksum } from "@aicraft/util/encode";
import { Tooltip } from "@aicraft/ui/tooltip";
import { useDialog } from "@aicraft/ui/context/dialog";
import { Dialog, DialogBody, DialogHeader, DialogTitle } from "@aicraft/ui/dialog";
import { IconButton } from "@aicraft/ui/icon-button";
import { TextShimmer } from "@aicraft/ui/text-shimmer";
import { AnimatedNumber } from "@aicraft/ui/animated-number";
import { changedFileDiff, patchFileGroups } from "../components/apply-patch-file";
import { SessionProgressIndicatorV2 } from "../v2/components/session-progress-indicator-v2";
import type { SessionMessageAssistantReasoning, SessionMessageAssistantTool, SessionMessageShell } from "@aicraft/client/promise";
import { currentToolError, currentToolGroupedRead, currentToolInput, currentToolMetadata, currentToolOutput, executeToolCallArgs, executeToolCalls, executeToolSubtitle, readImagePath, type ExecuteToolCall } from "../message/current-tool-state";
import { AssistantReasoningContent, writeClipboard } from "../message/message-content";
import { stripAnsi } from "./ansi";
import { followShellOutput } from "./shell-output";
import { LinkedText } from "../components/linked-text";
function ShellSubmessage(props: {
  text: string;
  animate?: boolean;
}) {
  const widthRef = useRef<HTMLSpanElement>(null);
  const valueRef = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!props.animate) return;
    requestAnimationFrame(() => {
      const width = widthRef.current;
      if (width) {
        // The collapsed row animates to whatever the text needs, so the spring starts from the placeholder width.
        width.animate({ width: "auto" }, {
          duration: 250,
          easing: "cubic-bezier(0.22, 1, 0.36, 1)"
        });
      }
      const value = valueRef.current;
      if (!value) return;
      value.animate({
        opacity: [0, 1],
        filter: ["blur(2px)", "blur(0px)"]
      }, {
        duration: 320,
        easing: "cubic-bezier(0.16, 1, 0.3, 1)"
      });
      value.style.opacity = "1";
      value.style.filter = "blur(0px)";
    });
  }, [props.animate]);
  return <span data-component="shell-submessage" dir="ltr">
      <span ref={widthRef} data-slot="shell-submessage-width" style={{
      width: props.animate ? "0px" : undefined
    }}>
        <span data-slot="basic-tool-tool-subtitle">
          <span ref={valueRef} data-slot="shell-submessage-value" style={props.animate ? {
          opacity: 0,
          filter: "blur(2px)"
        } : undefined}>
            {props.text}
          </span>
        </span>
      </span>
    </span>;
}

// Tool input and metadata are open records shared by every tool. Each field decodes on its own,
// so a malformed value drops only that field. Plugin tools are untyped at runtime, so a record that
// is not an object reads as empty instead of failing the render.
function optional<S extends Schema.ConstraintCodec<unknown, unknown>>(schema: S) {
  const field = Schema.optional(schema);
  return Schema.catchDecoding<typeof field>(() => Effect.succeed(Option.none()))(field);
}
const toolInput = Schema.decodeUnknownSync(Schema.Struct({
  path: optional(Schema.String),
  pattern: optional(Schema.String),
  include: optional(Schema.String),
  offset: optional(Schema.Number),
  limit: optional(Schema.Number),
  url: optional(Schema.String),
  query: optional(Schema.String),
  agent: optional(Schema.String),
  description: optional(Schema.String),
  command: optional(Schema.String),
  code: optional(Schema.String),
  oldString: optional(Schema.String),
  newString: optional(Schema.String),
  content: optional(Schema.String),
  id: optional(Schema.String),
  name: optional(Schema.String),
  text: optional(Schema.String),
  questions: optional(Schema.Array(Schema.Unknown))
}).pipe(Schema.catchDecoding(() => Effect.succeed(Option.some({})))));
const toolMetadata = Schema.decodeUnknownSync(Schema.Struct({
  name: optional(Schema.String),
  provider: optional(Schema.String),
  sessionID: optional(Schema.String),
  command: optional(Schema.String),
  shellID: optional(Schema.String),
  status: optional(Schema.String),
  background: optional(Schema.Boolean),
  count: optional(Schema.Finite),
  matches: optional(Schema.Finite),
  files: optional(Schema.Array(Schema.Unknown)),
  loaded: optional(Schema.Array(Schema.Unknown)),
  answers: optional(Schema.Array(Schema.Unknown)),
  diagnostics: optional(Schema.Record(Schema.String, Schema.Array(Schema.Unknown)))
}).pipe(Schema.catchDecoding(() => Effect.succeed(Option.some({})))));
type ToolInput = ReturnType<typeof toolInput>;
type ToolMetadata = ReturnType<typeof toolMetadata>;
const decodeString = Schema.decodeUnknownOption(Schema.String);
const decodeQuestion = Schema.decodeUnknownOption(Schema.Struct({
  question: Schema.String
}));
const decodeAnswer = Schema.decodeUnknownOption(Schema.Array(Schema.String));
const decodeDiagnostic = Schema.decodeUnknownOption(Schema.Struct({
  range: Schema.Struct({
    start: Schema.Struct({
      line: Schema.Number,
      character: Schema.Number
    })
  }),
  message: Schema.String,
  severity: Schema.optional(Schema.Number)
}));
type Diagnostic = Option.Option.Value<ReturnType<typeof decodeDiagnostic>>;
function questions(input: ToolInput) {
  return (input.questions ?? []).flatMap(question => Option.toArray(decodeQuestion(question)));
}
function getDiagnostics(diagnosticsByFile: ToolMetadata["diagnostics"], filePath: string | undefined) {
  if (!filePath) return [];
  return (diagnosticsByFile?.[filePath] ?? []).flatMap(value => Option.toArray(decodeDiagnostic(value)).filter(diagnostic => diagnostic.severity === 1)).slice(0, 3);
}
function DiagnosticsDisplay(props: {
  diagnostics: readonly Diagnostic[];
}): JSX.Element | null {
  const i18n = useI18n();
  if (props.diagnostics.length === 0) return null;
  return <div data-component="diagnostics">
        {props.diagnostics.map(diagnostic => <div key={diagnostic.message} data-slot="diagnostic">
            <span data-slot="diagnostic-label">{i18n.t("ui.messagePart.diagnostic.error")}</span>
            <span data-slot="diagnostic-location">
              [{diagnostic.range.start.line + 1}:{diagnostic.range.start.character + 1}]
            </span>
            <span data-slot="diagnostic-message">{diagnostic.message}</span>
          </div>)}
      </div>;
}
function relativizeProjectPath(path: string, directory?: string) {
  if (!path) return "";
  if (!directory) return path;
  if (directory === "/") return path;
  if (directory === "\\") return path;
  if (path === directory) return "";
  const separator = directory.includes("\\") ? "\\" : "/";
  const prefix = directory.endsWith(separator) ? directory : directory + separator;
  if (!path.startsWith(prefix)) return path;
  return path.slice(directory.length);
}
function displayDirectory(path: string | undefined) {
  const data = useData();
  return relativizeProjectPath(getDirectory(path), data.directory);
}
import { resolveFileDiff } from "../components/session-diff";
export function taskAgentName(raw: string | undefined, list?: readonly {
  name: string;
}[]) {
  if (!raw) return undefined;
  const key = raw.toLowerCase();
  return list?.find(entry => entry.name === raw || entry.name.toLowerCase() === key)?.name ?? `${raw[0].toUpperCase()}${raw.slice(1)}`;
}
const webSearchProviderNames = new Map([["tinyfish", "TinyFish"], ["opencode", "AI Craft"]]);
function webSearchProviderLabel(provider: string | undefined, i18n: ReturnType<typeof useI18n>) {
  if (!provider) return i18n.t("ui.tool.websearch");
  const name = webSearchProviderNames.get(provider) ?? `${provider[0].toUpperCase()}${provider.slice(1)}`;
  return i18n.t("ui.tool.websearch.provider", {
    provider: name
  });
}
function readArgs(input: ToolInput) {
  return [...(input.offset === undefined ? [] : [`offset=${input.offset}`]), ...(input.limit === undefined ? [] : [`limit=${input.limit}`])];
}
function skillToolName(input: ToolInput, metadata: ToolMetadata) {
  return metadata.name ?? input.id ?? input.name;
}
function currentSkillName(tool: SessionMessageAssistantTool) {
  return skillToolName(toolInput(currentToolInput(tool)), toolMetadata(currentToolMetadata(tool)));
}

// Context group labels name each tool once; detailed subtitles belong to the tool rows.
function toolTitle(tool: SessionMessageAssistantTool, i18n: UiI18n) {
  switch (tool.name) {
    case "read":
      return i18n.t("ui.tool.read");
    case "list":
      return i18n.t("ui.tool.list");
    case "glob":
      return i18n.t("ui.tool.glob");
    case "grep":
      return i18n.t("ui.tool.grep");
    case "browser":
      return i18n.t("ui.tool.browser");
    case "webfetch":
      return i18n.t("ui.tool.webfetch");
    case "websearch":
      return webSearchProviderLabel(toolMetadata(currentToolMetadata(tool)).provider, i18n);
    case "subagent":
      return i18n.t("ui.tool.agent.default");
    case "shell":
      return i18n.t("ui.tool.shell");
    case "execute":
      return i18n.t("ui.tool.execute");
    case "edit":
      return i18n.t("ui.messagePart.title.edit");
    case "write":
      return i18n.t("ui.messagePart.title.write");
    case "patch":
      return i18n.t("ui.tool.patch");
    case "question":
      return i18n.t("ui.tool.questions");
    case "skill":
      return i18n.t("ui.tool.skill");
    default:
      return tool.name;
  }
}
function urls(text: string | undefined) {
  if (!text) return [];
  return [...new Set(Array.from(text.matchAll(/https?:\/\/[^\s<>"'`)\]]+/g), item => item[0].replace(/[),.;:!?]+$/g, "")))];
}
function sessionLink(id: string | undefined, href?: (id: string) => string | undefined) {
  if (!id) return undefined;
  return href?.(id);
}
function taskSession(description: string | undefined, parentID: string | undefined, sessions: SessionSummary[] | undefined) {
  if (!parentID) return undefined;
  return (sessions ?? []).filter(session => session.parentID === parentID && session.subagent === true && !session.time?.archived).filter(session => description ? session.title?.startsWith(description) : true).sort((a, b) => (b.time.created ?? 0) - (a.time.created ?? 0))[0]?.id;
}
function ExaOutput(props: {
  output?: string;
}) {
  const i18n = useI18n();
  const [showAll, setShowAll] = useState(false);
  const firstRevealedRef = useRef<HTMLAnchorElement>(null);
  const links = useMemo(() => urls(props.output), [props.output]);
  const visibleLinks = showAll || links.length <= 10 ? links : links.slice(0, 10);
  const remaining = Math.max(0, links.length - 10);
  // Revealing the rest lands the reader on the first link that was hidden, so the list does not grow silently above.
  const expand = (event: React.MouseEvent) => {
    event.stopPropagation();
    setShowAll(true);
    requestAnimationFrame(() => firstRevealedRef.current?.focus());
  };
  if (links.length === 0) return null;
  return <div data-component="exa-tool-output">
        <div data-slot="exa-tool-links">
          {visibleLinks.map((url, index) => <a key={url} ref={index === 10 ? firstRevealedRef : undefined} data-slot="exa-tool-link" className="webfetch-link" href={url} target="_blank" rel="noopener noreferrer" onClick={event => event.stopPropagation()}>
              <span data-slot="webfetch-link-text">{url}</span>
              <Icon name="outline-square-arrow" className="webfetch-link-icon" />
            </a>)}
          {!showAll && remaining > 0 && <button type="button" data-slot="exa-tool-more" onClick={expand}>
              {i18n.plural("ui.common.moreCount", remaining)}
            </button>}
        </div>
      </div>;
}
export type ContextGroupPart = SessionMessageAssistantTool | (SessionMessageAssistantReasoning & {
  id: string;
  streaming?: boolean;
}) | {
  type: "notice" | "shell" | "text";
  id: string;
  render: () => JSX.Element;
};
export function CurrentContextToolGroup(props: {
  parts: ContextGroupPart[];
  busy: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSizeChange?: () => void;
  reasoningDefaultOpen?: boolean;
  reasoningOpen?: (id: string) => boolean | undefined;
  onReasoningOpenChange?: (id: string, open: boolean) => void;
  toolDefaultOpen?: (tool: SessionMessageAssistantTool) => boolean | undefined;
  toolOpen?: (id: string) => boolean | undefined;
  onToolOpenChange?: (id: string, open: boolean) => void;
  fileOpen?: (path: string) => boolean | undefined;
  onFileOpenChange?: (path: string, open: boolean) => void;
  patchGroupKey?: (tools: SessionMessageAssistantTool[]) => string;
}) {
  const i18n = useI18n();
  const tools = useMemo(() => props.parts.filter(part => part.type === "tool"), [props.parts]);
  const pending = useMemo(() => props.busy || tools.some(tool => tool.state.status === "streaming" || tool.state.status === "running"), [tools]);
  const names = useMemo(() => i18n.list([...new Set(props.parts.flatMap(part => {
    if (part.type !== "tool" && part.type !== "shell") return [];
    return [part.type === "tool" ? toolTitle(part, i18n) : i18n.t("ui.tool.shell")];
  }))]), [props.parts, i18n]);
  const reasoning = useMemo(() => props.parts.flatMap(part => part.type === "reasoning" ? [part] : []), [props.parts]);
  // Thoughts alone are not finished work yet, so the live group reads as Thinking, in place of Working, rather than
  // "Used 1 Thought".
  const thinking = useMemo(() => props.busy && reasoning.length > 0 && reasoning.length === props.parts.length, [props.busy, props.parts, reasoning]);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!thinking) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [thinking]);
  const elapsed = useMemo(() => {
    const started = reasoning[0]?.time?.created;
    if (!thinking || started === undefined) return "";
    const total = Math.max(0, Math.floor((now - started) / 1000));
    const numfmt = new Intl.NumberFormat(i18n.locale());
    if (total < 60) return i18n.t("ui.message.duration.seconds", {
      count: numfmt.format(total)
    });
    if (total < 3600) return i18n.t("ui.message.duration.minutesSeconds", {
      minutes: numfmt.format(Math.floor(total / 60)),
      seconds: numfmt.format(total % 60)
    });
    return i18n.t("ui.message.duration.hoursMinutes", {
      hours: numfmt.format(Math.floor(total / 3600)),
      minutes: numfmt.format(Math.floor(total / 60) % 60)
    });
  }, [reasoning, thinking, now]);
  const label = useMemo(() => {
    const thoughts = reasoning.length;
    if (thinking) {
      const text = i18n.t("ui.sessionTurn.status.thinking");
      return {
        text,
        title: text,
        before: "",
        count: undefined,
        between: "",
        after: ""
      };
    }
    if (!names && !thoughts) {
      const text = i18n.t("ui.messagePart.context.updates");
      return {
        text,
        title: "",
        before: text,
        count: undefined,
        between: "",
        after: ""
      };
    }
    const title = names || i18n.plural("ui.messagePart.context.thought", thoughts);
    const count = props.parts.filter(part => part.type === "tool" || part.type === "shell").length || thoughts;
    const text = i18n.plural("ui.messagePart.tools.used", count, {
      tools: title
    });
    const index = text.indexOf(title);
    const before = text.slice(0, index).trim();
    const countText = String(count);
    const countIndex = before.indexOf(countText);
    const after = text.slice(index + title.length).trim();
    if (countIndex === -1) return {
      text,
      title,
      before,
      count: undefined,
      between: "",
      after
    };
    return {
      text,
      title,
      before: before.slice(0, countIndex).trim(),
      count,
      between: before.slice(countIndex + countText.length).trim(),
      after
    };
  }, [reasoning, thinking, names, props.parts, i18n]);
  const items = useMemo(() => (props.open ? props.parts : []).reduce<(SessionMessageAssistantTool[] | Exclude<ContextGroupPart, SessionMessageAssistantTool>)[]>((groups, tool) => {
    if (tool.type !== "tool") {
      groups.push(tool);
      return groups;
    }
    const previous = groups.at(-1);
    if (isFileChangeTool(tool) && Array.isArray(previous) && previous[0] && isFileChangeTool(previous[0])) {
      previous.push(tool);
      return groups;
    }
    if (currentToolGroupedRead(tool) && Array.isArray(previous) && previous[0] && currentToolGroupedRead(previous[0])) {
      previous.push(tool);
      return groups;
    }
    if (tool.name === "skill" && tool.state.status !== "error" && currentSkillName(tool) && Array.isArray(previous) && previous?.[0]?.name === "skill" && previous[0].state.status !== "error" && currentSkillName(previous[0])) {
      previous.push(tool);
      return groups;
    }
    groups.push([tool]);
    return groups;
  }, []), [props.open, props.parts]);
  const patchKeys = useMemo(() => {
    const keys = new Map<SessionMessageAssistantTool, string>();
    items.forEach(item => {
      if (!Array.isArray(item) || !item[0] || !isFileChangeTool(item[0])) return;
      const key = props.patchGroupKey?.(item) ?? item[0].id;
      item.forEach(tool => keys.set(tool, key));
    });
    return keys;
  }, [items, props.patchGroupKey]);
  let root: HTMLDivElement | undefined;
  const change = (open: boolean) => {
    // Collapsing from the stuck header would leave the viewport far below the group, so keep the header in place.
    // Scroll before collapsing because the shorter content would clamp the scroll position first.
    const trigger = root?.querySelector(':scope > [data-component="collapsible"] > [data-slot="collapsible-trigger"]');
    const stuck = !open && root && trigger ? trigger.getBoundingClientRect().top - root.getBoundingClientRect().top : 0;
    if (stuck > 0 && root) scrollParent(root)?.scrollBy({
      top: -stuck,
      behavior: "instant"
    });
    props.onOpenChange(open);
    props.onSizeChange?.();
  };
  return <div ref={(el) => { if (el) root = el }} data-component="collapsed-tool-group" data-timeline-part-ids={props.parts.map(part => part.id).join(",")}>
      <BasicTool icon="glasses" status={pending ? "running" : "completed"} compact hasContent allowOpenWhilePending open={props.open} onOpenChange={change} trigger={<div data-component="context-tool-group-trigger" aria-label={label.text}>
            <span data-slot="context-tool-group-title">
              {(label.before || label.count || label.between) && <span data-slot="context-tool-group-usage">
                  {label.before && <span data-slot="context-tool-group-prefix">{label.before}</span>}
                  {label.count && <span data-slot="context-tool-group-count">
                      <AnimatedNumber value={label.count} />
                    </span>}
                  {label.between && <span data-slot="context-tool-group-prefix">{label.between}</span>}
                </span>}
              {label.title && <span data-slot="basic-tool-tool-title">
                  {thinking ? <TextShimmer text={label.title} active /> : label.title}
                </span>}
              {elapsed && <span data-slot="basic-tool-tool-subtitle">{elapsed}</span>}
              {label.after && <span data-slot="context-tool-group-prefix">{label.after}</span>}
            </span>
          </div>}>
        <div data-component="context-tool-group-list">
          {items.map((item, index) => <ContextGroupItem key={index} item={item} thinking={thinking} groupProps={props} patchKeys={patchKeys} />)}
        </div>
      </BasicTool>
    </div>;
}

type ContextGroupInputs = {
  reasoningDefaultOpen?: boolean;
  reasoningOpen?: (id: string) => boolean | undefined;
  onReasoningOpenChange?: (id: string, open: boolean) => void;
  toolDefaultOpen?: (tool: SessionMessageAssistantTool) => boolean | undefined;
  toolOpen?: (id: string) => boolean | undefined;
  onToolOpenChange?: (id: string, open: boolean) => void;
  fileOpen?: (path: string) => boolean | undefined;
  onFileOpenChange?: (path: string, open: boolean) => void;
  onSizeChange?: () => void;
};

/** One entry of a context group: a run of tools, a reasoning part, or content the caller renders itself. */
function ContextGroupItem(props: {
  item: SessionMessageAssistantTool[] | Exclude<ContextGroupPart, SessionMessageAssistantTool>;
  thinking: boolean;
  groupProps: ContextGroupInputs;
  patchKeys: Map<SessionMessageAssistantTool, string>;
}) {
  const i18n = useI18n();
  const item = props.item;
  const groupProps = props.groupProps;
  if (Array.isArray(item)) {
    const tool = item[0]!;
    const trigger = currentContextToolTrigger(tool, i18n);
    const skills = item.flatMap(tool => {
      const name = currentSkillName(tool);
      return name ? [name] : [];
    });
    const marker = "__AICRAFT_LOADED_SKILL__";
    const loaded = i18n.plural("ui.tool.loadedSkills", skills.length, {
      name: marker
    });
    return <div data-slot="context-tool-group-item">
        {!currentToolGroupedRead(tool) ? tool.state.status !== "error" && ["glob", "grep", "list"].includes(tool.name) ? <div data-component="tool-trigger">
              <div data-slot="basic-tool-tool-trigger-content">
                <div data-slot="basic-tool-tool-info">
                  <div data-slot="basic-tool-tool-info-structured">
                    <div data-slot="basic-tool-tool-info-main">
                      <span data-slot="basic-tool-tool-title">
                        <TextShimmer text={trigger.title} active={tool.state.status === "streaming" || tool.state.status === "running"} />
                      </span>
                      {trigger.subtitle && <span data-slot="basic-tool-tool-subtitle">{trigger.subtitle}</span>}
                      {trigger.args.map(arg => <span key={arg} data-slot="basic-tool-tool-arg">{arg}</span>)}
                    </div>
                    {trigger.matches && <>
                        <span data-slot="context-tool-group-dot" />
                        <span data-slot="context-tool-group-matches">{trigger.matches}</span>
                      </>}
                  </div>
                </div>
              </div>
            </div> : tool.name === "skill" && item.length > 1 && skills.length === item.length ? <div data-component="tool-loaded-item" data-timeline-part-ids={item.map(tool => tool.id).join(",")} aria-label={i18n.plural("ui.tool.loadedSkills", skills.length, {
          name: skills.join(", ")
        })}>
                <span data-slot="tool-loaded-label" aria-hidden="true">
                  {loaded.split(marker)[0]?.trim()}
                </span>
                <span data-slot="tool-loaded-value" aria-hidden="true">
                  {skills.map((name, index) => (
                    <Fragment key={name}>
                      {index > 0 && ","}
                      <TextShimmer as="span" text={name} active={["streaming", "running"].includes(item[index]!.state.status)} />
                    </Fragment>
                  ))}
                </span>
                {loaded.split(marker)[1]?.trim() && <span data-slot="tool-loaded-kind" aria-hidden="true">
                    {loaded.split(marker)[1]?.trim()}
                  </span>}
              </div> : isFileChangeTool(tool) ? <CurrentFileToolGroup tools={item} fileOpen={groupProps.fileOpen && (path => groupProps.fileOpen?.(`${props.patchKeys.get(tool)}:${path}`))} onFileOpenChange={groupProps.onFileOpenChange && ((path, open) => groupProps.onFileOpenChange?.(`${props.patchKeys.get(tool)}:${path}`, open))} onSizeChange={groupProps.onSizeChange} /> : <ToolDisplay id={tool.id} tool={tool.name} input={currentToolInput(tool)} metadata={currentToolMetadata(tool)} output={currentToolOutput(tool)} error={currentToolError(tool)} status={tool.state.status} defaultOpen={groupProps.toolDefaultOpen?.(tool) ?? false} open={groupProps.toolOpen?.(tool.id) ?? groupProps.toolDefaultOpen?.(tool)} onOpenChange={open => groupProps.onToolOpenChange?.(tool.id, open)} deferContent virtualizeDiff={false} onContentRendered={groupProps.onSizeChange} /> : <CurrentReadToolGroup tools={item} open={groupProps.toolOpen?.(tool.id)} onOpenChange={open => groupProps.onToolOpenChange?.(tool.id, open)} onSizeChange={groupProps.onSizeChange} />}
      </div>;
  }
  if (item.type === "reasoning")
    return <div data-slot="context-tool-group-item">
        <AssistantReasoningContent id={item.id} content={item} streaming={item.streaming ?? false}
      // The group already reads as Thinking, so opening it shows the thoughts themselves.
      defaultOpen={props.thinking || groupProps.reasoningDefaultOpen} open={groupProps.reasoningOpen?.(item.id)} onOpenChange={open => groupProps.onReasoningOpenChange?.(item.id, open)} onContentRendered={groupProps.onSizeChange} />
      </div>;
  return <div data-slot="context-tool-group-item">{item.render()}</div>;
}

export function CurrentReadToolGroup(props: {
  tools: SessionMessageAssistantTool[];
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onSizeChange?: () => void;
}) {
  const i18n = useI18n();
  const [truncated, setTruncated] = useState(false);
  const disclosure = createDisclosure({
    open: props.open,
    onOpenChange: props.onOpenChange
  });
  const open = disclosure.open;
  const pending = props.tools.some(tool => tool.state.status === "streaming" || tool.state.status === "running");
  const files = useMemo(() => props.tools.flatMap(tool => {
    const input = toolInput(currentToolInput(tool));
    const name = getFilename(input.path ?? "");
    return name ? [{
      id: tool.id,
      name,
      args: readArgs(input)
    }] : [];
  }), [props.tools]);
  const list = useRef<HTMLSpanElement>(null);
  // A run of files is a tree node even when the collapsed row fits; truncation alone is not the only reason to open it.
  const expandable = open || files.length > 1 || truncated;
  // The collapsed row measures its own overflow: a run that fits stays flat, one that does not becomes a tree.
  useResizeObserver(
    () => [list.current],
    useCallback(() => {
      const element = list.current;
      if (!element || !open) return;
      setTruncated(element.scrollWidth > element.clientWidth);
    }, [open]),
    open,
  );
  const toggle = () => {
    if (!expandable) return;
    disclosure.toggle();
    props.onSizeChange?.();
  };
  return <div data-component="read-tool-group" data-timeline-part-ids={props.tools.map(tool => tool.id).join(",")} data-expanded={open ? "true" : undefined} role={expandable ? "button" : undefined} tabIndex={expandable ? 0 : undefined} aria-expanded={expandable ? open : undefined} onClick={toggle} onKeyDown={event => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    toggle();
  }}>
      <div data-component="tool-trigger">
        <div data-slot="basic-tool-tool-trigger-content">
          <div data-slot="basic-tool-tool-info">
            <div data-slot="basic-tool-tool-info-structured">
              <div data-slot="basic-tool-tool-info-main">
                <span data-slot="basic-tool-tool-title">
                  <TextShimmer text={i18n.t("ui.tool.read")} active={pending} />
                </span>
                <span ref={list} data-slot="basic-tool-tool-subtitle">
                  {open ? i18n.plural("ui.tool.readFiles", files.length) : files.map((file, index) => (
                    <Fragment key={file.id}>
                      {index > 0}
                      <span data-slot="read-tool-group-file" data-timeline-part-id={file.id}>
                        {file.name}
                        {file.args.map(arg => <span key={arg} data-slot="basic-tool-tool-arg">{` ${arg}`}</span>)}
                        {index < files.length - 1 && ","}
                      </span>
                    </Fragment>
                  ))}
                </span>
              </div>
            </div>
          </div>
        </div>
        {expandable && <span data-slot="read-tool-group-arrow" aria-hidden="true">
            <Icon name="fill-triangle-down" size="small" />
          </span>}
      </div>
      {open && <div data-component="read-tool-group-children">
          {files.map((file, index) => <div key={file.id} data-slot="read-tool-group-node" data-timeline-part-id={file.id} data-last={index === files.length - 1 ? "true" : undefined}>
              <span data-slot="read-tool-group-branch" aria-hidden="true" />
              <span data-slot="read-tool-group-node-name">{file.name}</span>
              {file.args.map(arg => <span key={arg} data-slot="basic-tool-tool-arg">{` ${arg}`}</span>)}
            </div>)}
        </div>}
    </div>;
}
export function CurrentFileToolGroup(props: {
  tools: SessionMessageAssistantTool[];
  fileOpen?: (path: string) => boolean | undefined;
  onFileOpenChange?: (path: string, open: boolean) => void;
  onSizeChange?: () => void;
}) {
  const files = useMemo(() => {
    const next = props.tools.flatMap(tool => {
      const files = toolMetadata(currentToolMetadata(tool)).files ?? [];

      // Invalid entries render nothing, but metadata files still replace the input-derived preview.
      if (files.length > 0) return files.flatMap((value, index) => changedFileDiff(value) ? [{
        key: `${tool.id}:${index}`,
        toolID: tool.id,
        value
      }] : []);
      const input = toolInput(currentToolInput(tool));
      if (input.path === undefined) return [];
      if (tool.name === "edit" && input.oldString !== undefined && input.newString !== undefined) {
        const changes = diffLines(input.oldString, input.newString);
        const additions = changes.filter(change => change.added).reduce((total, change) => total + (change.count ?? 0), 0);
        const deletions = changes.filter(change => change.removed).reduce((total, change) => total + (change.count ?? 0), 0);
        if (additions === 0 && deletions === 0) return [];
        return [{
          key: `${tool.id}:0`,
          toolID: tool.id,
          value: {
            file: input.path,
            patch: createTwoFilesPatch(input.path, input.path, input.oldString, input.newString),
            additions,
            deletions,
            status: "modified" as const
          }
        }];
      }
      if (tool.name !== "write" || !input.content) return [];
      return [{
        key: `${tool.id}:0`,
        toolID: tool.id,
        value: {
          file: input.path,
          patch: createTwoFilesPatch(input.path, input.path, "", input.content),
          additions: input.content.split("\n").length - Number(input.content.endsWith("\n")),
          deletions: 0,
          status: "modified" as const
        }
      }];
    });
    return next;
  }, [props.tools]);
  const metadata = useMemo(() => ({
    files: files.map(entry => entry.value)
  }), [files]);
  const pending = props.tools.some(tool => tool.state.status === "streaming" || tool.state.status === "running");
  const render = ToolRegistry.render("patch") ?? GenericTool;
  const name = props.tools[0]?.name;
  const tool = name === "edit" || name === "write" ? name : "patch";
  return <div data-component="tool-part-wrapper" data-timeline-part-id={props.tools.length === 1 ? props.tools[0]?.id : undefined} data-timeline-part-ids={props.tools.length > 1 ? props.tools.map(tool => tool.id).join(",") : undefined}>
      {createElement(render, {
      tool: tool,
      input: {},
      metadata: metadata,
      status: pending ? "running" : "completed",
      fileOpen: props.fileOpen,
      onFileOpenChange: props.onFileOpenChange,
      deferContent: true,
      virtualizeDiff: false,
      onContentRendered: props.onSizeChange
    })}
    </div>;
}
function scrollParent(element: HTMLElement): HTMLElement | undefined {
  const parent = element.parentElement;
  if (!parent) return;
  if (/auto|scroll/.test(getComputedStyle(parent).overflowY)) return parent;
  return scrollParent(parent);
}
function isFileChangeTool(tool: SessionMessageAssistantTool) {
  return tool.state.status !== "error" && (tool.name === "edit" || tool.name === "write" || tool.name === "patch");
}
function currentContextToolTrigger(tool: SessionMessageAssistantTool, i18n: ReturnType<typeof useI18n>) {
  const input = toolInput(currentToolInput(tool));
  const metadata = toolMetadata(currentToolMetadata(tool));
  const subtitle = displayDirectory(input.path ?? "/");
  const matches = (count: number | undefined) => count ? i18n.plural("ui.messagePart.context.match", count) : undefined;
  if (tool.name === "list") return {
    title: i18n.t("ui.tool.list"),
    subtitle,
    args: [],
    matches: undefined
  };
  if (tool.name === "glob") return {
    title: i18n.t("ui.tool.glob"),
    subtitle,
    args: input.pattern ? [`pattern=${input.pattern}`] : [],
    matches: matches(metadata.count)
  };
  return {
    title: i18n.t("ui.tool.grep"),
    subtitle,
    args: [...(input.pattern ? [`pattern=${input.pattern}`] : []), ...(input.include ? [`include=${input.include}`] : [])],
    matches: matches(metadata.matches)
  };
}

// SAFETY: tool input and metadata are open per-tool records. GenericTool shows arbitrary input keys, and
// renderers decode the fields they read with `toolInput` and `toolMetadata`.
export interface ToolProps {
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- see SAFETY above
  input: Record<string, unknown>;
  error?: string;
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- see SAFETY above
  metadata: Record<string, unknown>;
  tool: string;
  sessionID?: string;
  output?: string;
  status?: string;
  hideDetails?: boolean;
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  fileOpen?: (path: string) => boolean | undefined;
  onFileOpenChange?: (path: string, open: boolean) => void;
  deferContent?: boolean;
  virtualizeDiff?: boolean;
  onContentRendered?: () => void;
  /** Paths the patch view lists, without change counts or diffs, instead of `metadata.files`. */
  pendingFiles?: readonly string[];
  forceOpen?: boolean;
  locked?: boolean;
}
type ToolComponent = Component<ToolProps>;
const state: Record<string, {
  name: string;
  render?: ToolComponent;
}> = {};
function registerTool(input: {
  name: string;
  render?: ToolComponent;
}) {
  state[input.name] = input;
  return input;
}
function getTool(name: string) {
  return state[name]?.render;
}
export const ToolRegistry = {
  register: registerTool,
  render: getTool
};
function FileTool(props: ToolProps & {
  title: string;
  count: number;
  children?: JSX.Element | null;
}) {
  const i18n = useI18n();
  return <BasicTool {...props} open onOpenChange={undefined} locked icon="code-lines" hasContent defer={false} rail={false} trigger={{
    title: props.title,
    subtitle: props.count > 0 ? `${props.count} ${i18n.plural("ui.common.file", props.count)}` : ""
  }}>
      {props.children}
    </BasicTool>;
}
function FileAccordionGroup(props: {
  children: JSX.Element | JSX.Element[];
}) {
  return <div data-component="accordion" data-scope="apply-patch" onKeyDown={event => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
    if (!(event.target instanceof HTMLButtonElement) || event.target.dataset.slot !== "accordion-trigger") return;
    if (event.target.closest('[data-component="accordion"]') !== event.currentTarget) return;
    const triggers = [...event.currentTarget.querySelectorAll<HTMLButtonElement>(':scope > [data-slot="accordion-item"] > [data-slot="accordion-header"] > [data-slot="accordion-trigger"]')];
    const index = triggers.indexOf(event.target);
    if (index < 0) return;
    event.preventDefault();
    if (event.key === "Home") return triggers[0]?.focus();
    if (event.key === "End") return triggers.at(-1)?.focus();
    triggers[(index + (event.key === "ArrowDown" ? 1 : -1) + triggers.length) % triggers.length]?.focus();
  }}>
      {props.children}
    </div>;
}
function FileAccordionItem(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  type?: string;
  header: JSX.Element;
  children: JSX.Element | null;
}) {
  const id = useId();
  return <div data-slot="accordion-item" data-type={props.type} data-expanded={props.open ? "" : undefined} data-closed={!props.open ? "" : undefined}>
      <h3 data-slot="accordion-header" data-component="sticky-accordion-header" data-expanded={props.open ? "" : undefined} data-closed={!props.open ? "" : undefined}>
        <button type="button" id={`${id}-trigger`} data-slot="accordion-trigger" data-expanded={props.open ? "" : undefined} data-closed={!props.open ? "" : undefined} aria-expanded={props.open} aria-controls={props.open ? `${id}-content` : undefined} onClick={() => props.onOpenChange(!props.open)}>
          {props.header}
        </button>
      </h3>
      {props.open && <div id={`${id}-content`} role="region" aria-labelledby={`${id}-trigger`} data-slot="accordion-content" data-expanded="">
          {props.children}
        </div>}
    </div>;
}
function ToolFileAccordion(props: {
  path: string;
  actions?: JSX.Element;
  children: JSX.Element | null;
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  forceOpen?: boolean;
  defer?: boolean;
}) {
  const disclosure = createDisclosure({
    open: props.open,
    defaultOpen: props.defaultOpen,
    forceOpen: props.forceOpen,
    defer: props.defer,
    onOpenChange: props.onOpenChange
  });
  return <FileAccordionGroup>
      <FileAccordionItem open={disclosure.open} onOpenChange={disclosure.setOpen} header={<div data-slot="apply-patch-trigger-content">
            <div data-slot="apply-patch-file-info">
              <FileIcon node={{
          path: props.path,
          type: "file"
        }} />
              <div data-slot="apply-patch-file-name-container">
                {props.path.includes("/") && <span data-slot="apply-patch-directory">{`\u202A${displayDirectory(props.path)}\u202C`}</span>}
                <span data-slot="apply-patch-filename">{getFilename(props.path)}</span>
              </div>
            </div>
            <div data-slot="apply-patch-trigger-actions">
              {props.actions}
              <Icon name="chevron-grabber-vertical" size="small" />
            </div>
          </div>}>
        {(!props.defer || disclosure.mounted) ? props.children : null}
      </FileAccordionItem>
    </FileAccordionGroup>;
}
export function ToolDisplay(props: ToolProps & {
  id: string;
  error?: string;
}) {
  const data = useData();
  const i18n = useI18n();
  if (props.tool === "todowrite") return null;
  if (props.tool === "question" && (props.status === "streaming" || props.status === "running")) return null;
  const taskId = props.tool === "subagent" ? toolMetadata(props.metadata).sessionID || undefined : undefined;
  const taskHref = sessionLink(taskId, data.sessionHref);
  const taskSubtitle = props.tool === "subagent" ? toolInput(props.input).description || taskId : undefined;
  const errorSubtitle = toolErrorSubtitle(props, i18n);
  const error = toolDisplayError(props);
  const render = ToolRegistry.render(props.tool) ?? GenericTool;
  const toolError = error
    ? (() => {
        const cleaned = error.replace("Error: ", "");
        if (props.tool === "question" && cleaned.includes("dismissed this question"))
          return (
            <div className="flex w-full justify-end">
              <span className="text-13-regular text-v2-text-text-faint cursor-default">
                {i18n.t("ui.messagePart.questions.dismissed")}
              </span>
            </div>
          );
        return (
          <ToolErrorCard
            tool={props.tool}
            error={error}
            title={
              props.tool === "websearch"
                ? webSearchProviderLabel(toolMetadata(props.metadata).provider, i18n)
                : undefined
            }
            defaultOpen={props.defaultOpen}
            open={props.open}
            onOpenChange={props.onOpenChange}
            subtitle={taskSubtitle ?? errorSubtitle}
            href={taskHref}
            onSubtitleClick={(event) => {
              if (!data.navigateToSession) return;
              if (event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
              const id = taskId;
              if (!id) return;
              event.preventDefault();
              data.navigateToSession(id);
            }}
          />
        );
      })()
    : null;
  return (
    <div data-component="tool-part-wrapper" data-timeline-part-id={props.id}>
      {toolError ?? createElement(render, props)}
    </div>
  );
}

// Each branch must stay in sync with its tool trigger's subtitle expression so
// failed rows read like their non-error counterparts ("Shell sleep 30").
function toolErrorSubtitle(props: ToolProps, i18n: UiI18n) {
  const input = toolInput(props.input);
  const metadata = toolMetadata(props.metadata);
  if (props.tool === "shell") return input.command || metadata.command || undefined;
  if (props.tool === "read" || props.tool === "edit" || props.tool === "write") return getFilename(input.path ?? "");
  if (props.tool === "list" || props.tool === "glob" || props.tool === "grep") return displayDirectory(input.path || "/");
  if (props.tool === "webfetch") return input.url || undefined;
  if (props.tool === "websearch") return input.query || undefined;
  if (props.tool === "skill") return skillToolName(input, metadata);
  if (props.tool === "patch") {
    const count = new Set((metadata.files ?? []).flatMap(file => changedFileDiff(file) ? [file.file] : [])).size;
    if (count === 0) return undefined;
    return `${count} ${i18n.plural("ui.common.file", count)}`;
  }
  if (props.tool === "question") {
    const count = questions(input).length;
    if (count === 0) return undefined;
    return `${count} ${i18n.plural("ui.common.question", count)}`;
  }
  return undefined;
}
function toolDisplayError(props: ToolProps & {
  error?: string;
}) {
  // Code Mode failures render inline in the execution's call list.
  if (props.tool === "execute") return undefined;
  if (props.status === "error") return props.error;
  return undefined;
}
ToolRegistry.register({
  name: "read",
  render(props) {
    const data = useData();
    const i18n = useI18n();
    const image = useMemo(() => props.status === "completed" ? readImagePath(props.input) : undefined, [props.input, props.status]);
    const loaded = useMemo(() => {
      if (props.status !== "completed") return [];
      return (toolMetadata(props.metadata).loaded ?? []).flatMap(path => Option.toArray(decodeString(path)));
    }, [props.metadata, props.status]);
    const paths = useMemo(() => loaded.map(filepath => {
      const relative = relativizeProjectPath(filepath, data.directory);
      return relative === filepath ? relative : relative.replace(/^[/\\]/, "");
    }), [loaded]);
    const marker = "__AICRAFT_LOADED_PATH__";
    const parts = useMemo(() => i18n.t("ui.tool.loadedFile", {
      path: marker
    }).split(marker), [i18n]);
    return <>
        <BasicTool {...props} icon="glasses" hasContent={!!image} defer onOpenChange={open => {
        props.onOpenChange?.(open);
        props.onContentRendered?.();
      }} trigger={{
        title: i18n.t("ui.tool.read"),
        subtitle: getFilename(toolInput(props.input).path ?? ""),
        args: readArgs(toolInput(props.input))
      }}>
          {image ? <ReadImage path={image} onContentRendered={props.onContentRendered} /> : null}
        </BasicTool>
        {paths.length > 0 && <div data-component="tool-loaded-item" aria-label={i18n.t("ui.tool.loadedFile", {
        path: paths.join(", ")
      })}>
            <span data-slot="tool-loaded-label" aria-hidden="true">
              {parts[0]?.trim()}
            </span>
            <span data-slot="tool-loaded-value" aria-hidden="true">
              {paths.join(", ")}
            </span>
            {parts[1]?.trim() && <span data-slot="tool-loaded-kind" aria-hidden="true">
                {parts[1]?.trim()}
              </span>}
          </div>}
      </>;
  }
});
function ReadImage(props: {
  path: string;
  onContentRendered?: () => void;
}) {
  const markdown = useMarkdown();
  const previewImages = createImagePreview();
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    previewImages(element);
    if (!markdown?.readImage) return;
    const images = createMarkdownImages(markdown.readImage);
    images.update(element);
    return () => images.dispose();
  }, [markdown, previewImages]);
  const rendered = useRef(props.onContentRendered);
  rendered.current = props.onContentRendered;
  useEffect(() => rendered.current?.(), []);
  return <div ref={root} data-component="read-image">
      <img data-local-image={props.path} alt={getFilename(props.path)} onLoad={() => props.onContentRendered?.()} onError={() => props.onContentRendered?.()} />
    </div>;
}
ToolRegistry.register({
  name: "list",
  render(props) {
    const i18n = useI18n();
    return <BasicTool {...props} icon="bullet-list" hasContent={!!props.output} trigger={{
      title: i18n.t("ui.tool.list"),
      subtitle: displayDirectory(toolInput(props.input).path ?? "/")
    }}>
        {props.output ? <div data-component="tool-output" data-scrollable tabIndex={0} role="region" aria-label={i18n.t("ui.scrollView.ariaLabel")}>
            <Markdown text={props.output} />
          </div> : null}
      </BasicTool>;
  }
});
ToolRegistry.register({
  name: "glob",
  render(props) {
    const i18n = useI18n();
    const input = useMemo(() => toolInput(props.input), [props.input]);
    return <BasicTool {...props} icon="magnifying-glass-menu" hasContent={!!props.output} trigger={{
      title: i18n.t("ui.tool.glob"),
      subtitle: displayDirectory(input.path ?? "/"),
      args: input.pattern === undefined ? [] : ["pattern=" + input.pattern]
    }}>
        {props.output ? <div data-component="tool-output" data-scrollable tabIndex={0} role="region" aria-label={i18n.t("ui.scrollView.ariaLabel")}>
            <Markdown text={props.output} />
          </div> : null}
      </BasicTool>;
  }
});
ToolRegistry.register({
  name: "grep",
  render(props) {
    const i18n = useI18n();
    const input = useMemo(() => toolInput(props.input), [props.input]);
    const args = [...(input.pattern === undefined ? [] : ["pattern=" + input.pattern]), ...(input.include === undefined ? [] : ["include=" + input.include])];
    return <BasicTool {...props} icon="magnifying-glass-menu" hasContent={!!props.output} trigger={{
      title: i18n.t("ui.tool.grep"),
      subtitle: displayDirectory(input.path ?? "/"),
      args: args
    }}>
        {props.output ? <div data-component="tool-output" data-scrollable tabIndex={0} role="region" aria-label={i18n.t("ui.scrollView.ariaLabel")}>
            <Markdown text={props.output} />
          </div> : null}
      </BasicTool>;
  }
});
ToolRegistry.register({
  name: "webfetch",
  render(props) {
    const i18n = useI18n();
    const pending = useMemo(() => props.status === "streaming" || props.status === "running", [props.status]);
    const url = useMemo(() => toolInput(props.input).url ?? "", [props.input]);
    return <BasicTool {...props} hideDetails icon="window-cursor" trigger={<div data-slot="basic-tool-tool-info-structured">
            <div data-slot="basic-tool-tool-info-main">
              <span data-slot="basic-tool-tool-title">
                <TextShimmer text={i18n.t("ui.tool.webfetch")} active={pending} />
              </span>
              {props.status !== "streaming" && url && <a data-slot="basic-tool-tool-subtitle" className="webfetch-link" href={url} target="_blank" rel="noopener noreferrer" onClick={event => event.stopPropagation()}>
                  <span data-slot="webfetch-link-text">{url}</span>
                  <Icon name="outline-square-arrow" className="webfetch-link-icon" />
                </a>}
            </div>
          </div>} />;
  }
});
ToolRegistry.register({
  name: "websearch",
  render(props) {
    const i18n = useI18n();
    const query = useMemo(() => toolInput(props.input).query ?? "", [props.input]);
    const title = useMemo(() => webSearchProviderLabel(toolMetadata(props.metadata).provider, i18n), [props.metadata]);
    return <BasicTool {...props} icon="window-cursor" trigger={{
      title: title,
      subtitle: query,
      subtitleClass: "exa-tool-query"
    }}>
        <ExaOutput output={props.output} />
      </BasicTool>;
  }
});
ToolRegistry.register({
  name: "subagent",
  render(props) {
    const data = useData();
    const i18n = useI18n();
    const delegating = () => props.status === "streaming";
    const input = useMemo(() => toolInput(props.input), [props.input]);
    const metadata = useMemo(() => toolMetadata(props.metadata), [props.metadata]);
    const childSessionId = useMemo(() => metadata.sessionID || taskSession(input.description, data.sessionID, data.store.session), [metadata, input]);
    const title = useMemo(() => taskAgentName(input.agent, data.store.agent) ?? i18n.t("ui.tool.agent.default"), [input]);
    const background = useMemo(() => {
      return metadata.background === true || props.status === "completed" && metadata.status === "running";
    }, [metadata]);
    const subtitle = useMemo(() => {
      const value = input.description || childSessionId;
      if (!value) return value;
      if (background) return `${value} (background)`;
      return value;
    }, [input, childSessionId, background]);
    const running = useMemo(() => {
      if (props.status === "streaming" || props.status === "running") return true;
      const id = childSessionId;
      if (!id) return false;
      return (data.store.session_status[id]?.type ?? "idle") !== "idle";
    }, [childSessionId]);
    const href = useMemo(() => sessionLink(childSessionId, data.sessionHref), [childSessionId]);
    const clickable = useMemo(() => !!(childSessionId && (data.navigateToSession || href)), [childSessionId, href]);
    const open = () => {
      const id = childSessionId;
      if (!id) return;
      data.navigateToSession?.(id);
    };
    const navigate = (event: React.MouseEvent<HTMLElement>) => {
      if (!data.navigateToSession) return;
      if (event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      event.preventDefault();
      open();
    };
    const navigateKey = (event: React.KeyboardEvent<HTMLElement>) => {
      if (!clickable || href) return;
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      open();
    };
    const trigger = <div data-component="task-tool-card">
        <div data-component="task-tool-surface">
          <div data-slot="basic-tool-tool-info-structured">
            <div data-slot="basic-tool-tool-info-main">
              {running && <SessionProgressIndicatorV2 />}
              <span data-component="task-tool-title">{title}</span>
              {subtitle && <span data-slot="basic-tool-tool-subtitle">{subtitle}</span>}
            </div>
            {clickable && <div data-component="task-tool-action">
                <Icon name="chevron-right" size="normal" />
              </div>}
          </div>
        </div>
      </div>;
    return delegating() ? <div data-component="task-tool-delegating" className="flex h-9 w-fit max-w-full items-center gap-2 rounded-[8px] bg-v2-background-bg-layer-02 px-3 text-[15px] font-[530] leading-text-compact tracking-[-0.04px] text-v2-text-text-base">
        <SessionProgressIndicatorV2 />
        <span className="min-w-0 truncate">{i18n.t("ui.tool.agent.delegating")}</span>
      </div> : <BasicTool icon="task" status={props.status} trigger={trigger} hideDetails triggerAsLink triggerHref={href} clickable={clickable} onTriggerClick={navigate} onTriggerKeyDown={navigateKey} />;
  }
});
export function ConsoleOutput(props: {
  command?: string;
  output: string;
}) {
  const i18n = useI18n();
  return <div data-component="bash-output" data-variant="shell" dir="ltr">
      <div data-slot="bash-scroll" data-scrollable tabIndex={0} role="region" aria-label={i18n.t("ui.scrollView.ariaLabel")}>
        {props.command && <div data-slot="bash-command">
            <ConsoleCopy text={props.command} label={i18n.t("ui.message.copy")} />
            <pre data-slot="bash-pre">
              <code>{props.command}</code>
            </pre>
          </div>}
        {props.output && <div data-slot="bash-result">
            <ConsoleCopy text={props.output} label={i18n.t("ui.message.copyOutput")} />
            <pre data-slot="bash-pre">
              <code>
                <LinkedText text={props.output} />
              </code>
            </pre>
          </div>}
      </div>
    </div>;
}

// The button sits beside its section's <pre>, not inside it, so selecting and copying text never picks it up.
function ConsoleCopy(props: {
  text: string;
  label: string;
}) {
  const i18n = useI18n();
  const [copied, setCopied] = useState(false);
  const label = copied ? i18n.t("ui.message.copied") : props.label;
  const copy = async () => {
    if (!props.text) return;
    if (!(await writeClipboard(props.text))) return;
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return <div data-slot="bash-copy">
      <Tooltip value={label} placement="top">
        <IconButton icon={<Icon name={copied ? "check" : "outline-copy"} size="small" />} size="normal" variant="ghost-muted" onMouseDown={event => event.preventDefault()} onClick={copy} aria-label={label} />
      </Tooltip>
    </div>;
}
ToolRegistry.register({
  name: "execute",
  render(props) {
    const i18n = useI18n();
    const dialog = useDialog();
    const pending = props.status === "streaming" || props.status === "running";
    const calls = executeToolCalls(props.metadata);
    const subtitle = executeToolSubtitle(calls);
    const code = (toolInput(props.input).code ?? "").trimEnd();

    // A runtime failure shows its output on the failing row; a successful script shows its result below the calls.
    const error = (() => {
      if (props.status !== "error" && props.metadata.error !== true) return undefined;
      const fallback = i18n.t("ui.toolErrorCard.failed");
      const text = stripAnsi((props.status === "error" ? props.error : undefined) || props.output || fallback);
      return text.replace(/^Error:\s*/, "").trim() || fallback;
    })();
    const output = error ? "" : stripAnsi(props.output ?? "").replace(/\r\n?/g, "\n").trim();

    // A runtime failure belongs to the call that raised it; scripts can also fail outside any call.
    const owner = calls.findLastIndex(call => call.status === "error");
    const sawPending = pending;

    // The script is complete once the call leaves streaming, so the dialog can show it while it runs.
    const viewable = props.status !== "streaming" && !!code;
    const openDetails = () => dialog.show(() => <ExecuteDetails code={code} output={output} error={error} calls={calls.length} status={props.status} />);
    return <BasicTool {...props} icon="console" rail={false} hasContent={calls.length > 0 || !!error || !!output} compact allowOpenWhilePending trigger={open => <div data-slot="basic-tool-tool-info-structured">
            <div data-slot="basic-tool-tool-info-main">
              <span data-slot="basic-tool-tool-title">
                <TextShimmer text={i18n.t("ui.tool.execute")} active={pending} />
              </span>
              {!open && subtitle && <ShellSubmessage text={!open && subtitle} animate={sawPending} />}
            </div>
          </div>} action={viewable ? <Tooltip value={i18n.t("ui.tool.execute.viewCode")} placement="top">
              <IconButton icon={<Icon name="code-slash" size="small" />} size="normal" variant="ghost" aria-label={i18n.t("ui.tool.execute.viewCode")} aria-haspopup="dialog" onClick={openDetails} />
            </Tooltip> : undefined}>
        <div data-component="execute-tool-calls">
          {calls.map((call, index) => <ExecuteCallRow key={index} call={call} error={index === owner ? error : undefined} />)}
          {owner === -1 && error ? <ExecuteCallRow error={error} /> : null}
          {output ? <ExecuteOutputRow output={output} /> : null}
        </div>
      </BasicTool>;
  }
});
const decodeJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown));
function ExecuteDetails(props: {
  code: string;
  output: string;
  error?: string;
  calls: number;
  status?: string;
}) {
  const i18n = useI18n();
  const fileComponent = useFileComponent();
  const lineCount = (text: string) => text.split("\n").length;
  const lines = (text: string) => i18n.plural("ui.tool.execute.lines", lineCount(text));

  // Code and output share one number gutter, sized to the longer block, so their content starts on the same column.
  const numberDigits = String(Math.max(lineCount(props.code), props.output && !props.error ? lineCount(props.output) : 0)).length;
  return <Dialog fit>
      <DialogHeader>
        <div data-slot="execute-details-title">
          <DialogTitle>{i18n.t("ui.tool.execute")}</DialogTitle>
          <span data-slot="execute-details-status" data-status={props.error ? "error" : props.status}>
            {props.error ? i18n.t("ui.toolErrorCard.failed") : props.status === "running" ? i18n.t("ui.tool.execute.running") : i18n.t("ui.tool.execute.completed")}
          </span>
          <span data-slot="execute-details-meta">{i18n.plural("ui.tool.execute.calls", props.calls)}</span>
        </div>
      </DialogHeader>
      <DialogBody className="min-h-0 flex-none overflow-y-auto">
        <div data-component="execute-details" style={{
        "--execute-details-number-width": `${numberDigits}ch`
      } as React.CSSProperties}>
          <ExecuteDetailsSection label={i18n.t("ui.tool.execute.code")} meta={lines(props.code)} copy={props.code} copyLabel={i18n.t("ui.tool.execute.copyCode")}>
            {createElement(fileComponent, {
            mode: "text",
            file: {
              name: "execute.js",
              contents: props.code,
              cacheKey: checksum(props.code)
            },
            overflow: "wrap"
          })}
          </ExecuteDetailsSection>
          {props.error ? <ExecuteDetailsSection label={i18n.t("ui.tool.execute.error")} copy={props.error} copyLabel={i18n.t("ui.toolErrorCard.copyError")}>
              <pre data-slot="execute-details-error">{props.error}</pre>
            </ExecuteDetailsSection> : props.output && <ExecuteDetailsSection label={i18n.t("ui.tool.execute.output")} meta={lines(props.output)} copy={props.output} copyLabel={i18n.t("ui.tool.execute.copyOutput")}>
                {createElement(fileComponent, {
            mode: "text",
            file: {
              // Code Mode returns structured results as JSON; highlight those, leave anything else plain.
              name: Option.isSome(decodeJson(props.output)) ? "output.json" : "output.txt",
              contents: props.output,
              cacheKey: checksum(props.output)
            },
            overflow: "wrap"
          })}
              </ExecuteDetailsSection>}
        </div>
      </DialogBody>
    </Dialog>;
}
function ExecuteDetailsSection(props: {
  label: string;
  meta?: string;
  copy: string;
  copyLabel: string;
  children: JSX.Element;
}) {
  const i18n = useI18n();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    if (!(await writeClipboard(props.copy))) return;
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return <section data-slot="execute-details-section">
      <header data-slot="execute-details-section-header">
        <span data-slot="execute-details-section-label">{props.label}</span>
        {props.meta && <span data-slot="execute-details-section-meta">{props.meta}</span>}
        <Tooltip value={copied ? i18n.t("ui.message.copied") : props.copyLabel} placement="top">
          <IconButton icon={<Icon name={copied ? "check" : "outline-copy"} size="small" />} size="normal" variant="ghost-muted" aria-label={copied ? i18n.t("ui.message.copied") : props.copyLabel} onClick={copy} />
        </Tooltip>
      </header>
      <div data-slot="execute-details-source">{props.children}</div>
    </section>;
}
function ExecuteOutputRow(props: {
  output: string;
}) {
  const i18n = useI18n();
  const [open, setOpen] = useState(false);
  const toggle = () => {
    if (window.getSelection()?.toString()) return;
    setOpen(value => !value);
  };
  return <div data-slot="execute-tool-call-item">
      <div data-slot="execute-tool-call" data-kind="output" role="button" tabIndex={0} aria-expanded={open} onClick={toggle} onKeyDown={event => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      toggle();
    }}>
        <span data-slot="execute-tool-call-marker">
          <span data-slot="execute-tool-call-arrow">›</span>
        </span>
        <span data-slot="execute-tool-call-name">{i18n.t("ui.tool.execute.output")}</span>
        <span data-slot="execute-tool-call-args">
          {i18n.plural("ui.tool.execute.lines", props.output.split("\n").length)}
        </span>
      </div>
      {open && <div data-slot="execute-tool-output">
          <ConsoleOutput output={props.output} />
        </div>}
    </div>;
}
function ExecuteCallRow(props: {
  call?: ExecuteToolCall;
  error?: string;
}) {
  const [open, setOpen] = useState(false);
  const args = useMemo(() => props.call ? executeToolCallArgs(props.call) : [], [props.call]);
  const input = useMemo(() => Object.entries(props.call?.input ?? {}), [props.call]);
  const failed = () => !props.call || props.call.status === "error";
  const expandable = () => input.length > 0 || !!props.error;
  const summary = () => props.call ? args.join(", ") : props.error?.split("\n", 1)[0];
  const toggle = () => {
    if (!expandable() || window.getSelection()?.toString()) return;
    setOpen(value => !value);
  };
  return <div data-slot="execute-tool-call-item">
      <div data-slot="execute-tool-call" data-status={failed() ? "error" : props.call?.status} data-expanded={open ? "true" : undefined} dir="ltr" role={expandable() ? "button" : undefined} tabIndex={expandable() ? 0 : undefined} aria-expanded={expandable() ? open : undefined} onClick={toggle} onKeyDown={event => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      toggle();
    }}>
        {failed() ? <span data-slot="execute-tool-call-marker">
            <Icon name="outline-hexagonal-warning" size="small" />
          </span> : <span data-slot="execute-tool-call-marker">›</span>}
        {props.call && <span data-slot="execute-tool-call-name">
            <TextShimmer text={props.call.tool} active={props.call.status === "running"} />
          </span>}
        {!open && summary() && <span data-slot="execute-tool-call-args" title={!open && summary()}>
            {props.call ? `[${!open && summary()}]` : !open && summary()}
          </span>}
        {props.error && <span data-slot="execute-tool-call-arrow">›</span>}
      </div>
      {open && <>
          {input.length > 0 && <dl data-slot="execute-tool-call-input" dir="ltr">
              {input.map(([key, value]) => <div data-slot="execute-tool-call-input-entry">
                  <dt>{key}:</dt>
                  <dd>{Option.getOrElse(decodeString(value), () => JSON.stringify(value, null, 2))}</dd>
                </div>)}
            </dl>}
          {props.error && <div data-slot="execute-tool-error" dir="ltr">
              <LinkedText text={props.error} />
            </div>}
        </>}
    </div>;
}
ToolRegistry.register({
  name: "shell",
  render(props) {
    const i18n = useI18n();
    const data = useData();
    const streaming = props.status === "streaming";
    const metadata = toolMetadata(props.metadata);
    const id = metadata.shellID;
    const pending = streaming || props.status === "running" || (id !== undefined && data.shellRunning?.(id) === true);
    const sawStreaming = streaming;
    const command = toolInput(props.input).command ?? metadata.command ?? "";
    function Output() {
      const [streamed, setStreamed] = useState("");

      // Direct-user terminal snapshots are authoritative; agent results can describe background shells.
      const saved = useMemo(() => metadata.status === "exited" || metadata.status === "timeout" || metadata.status === "killed" ? props.output : undefined, [metadata]);
      useEffect(() => {
        if (saved !== undefined) return;
        const id = metadata.shellID;
        const load = data.shellOutput;
        if (id === undefined || !load) return;
        return followShellOutput({
          id,
          directory: data.directory,
          running: pending,
          load,
          onOutput: setStreamed
        });
      }, [saved, metadata, pending, data.shellOutput, data.directory]);
      const output = useMemo(() => stripAnsi(saved ?? (metadata.shellID !== undefined && streamed || props.output || "")).replace(/\r\n?/g, "\n"), [saved, metadata, streamed]);
      return <ConsoleOutput command={command} output={output} />;
    }
    return <BasicTool {...props} icon="console" rail={false} hasContent compact allowOpenWhilePending onOpenChange={value => {
      props.onOpenChange?.(value);
      props.onContentRendered?.();
    }} trigger={open => <div data-slot="basic-tool-tool-info-structured">
            <div data-slot="basic-tool-tool-info-main">
              <span data-slot="basic-tool-tool-title">
                <TextShimmer text={i18n.t("ui.tool.shell")} active={pending} />
              </span>
              {!open && (command ? <ShellSubmessage text={command} animate={sawStreaming} /> : streaming ? <span data-slot="basic-tool-tool-subtitle">{i18n.t("ui.tool.shell.writingCommand")}</span> : null)}
            </div>
          </div>}>
        <Output />
      </BasicTool>;
  }
});
export function SessionShellMessage(props: {
  message: SessionMessageShell;
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onContentRendered?: () => void;
}) {
  const i18n = useI18n();
  const render = ToolRegistry.render("shell") ?? GenericTool;
  const error = useMemo(() => {
    const message = props.message;
    if (message.status === "timeout") return i18n.t("ui.tool.shell.timeout");
    if (message.status === "killed") return i18n.t("ui.tool.shell.cancelled");
    if (message.status !== "exited" || message.exit === undefined || message.exit === 0) return;
    return i18n.t("ui.tool.shell.exit", {
      code: message.exit
    });
  }, [props.message, i18n]);
  return <div data-component="session-shell-message" data-timeline-part-id={props.message.id}>
      {createElement(render, {
      tool: "shell",
      input: {
        command: props.message.command
      },
      metadata: {
        shellID: props.message.shellID,
        status: props.message.status,
        exit: props.message.exit,
        truncated: props.message.output?.truncated
      },
      output: props.message.output?.output,
      status: props.message.status === "running" ? "running" : "completed",
      defaultOpen: props.defaultOpen,
      open: props.open,
      onOpenChange: open => {
        props.onOpenChange?.(open);
        props.onContentRendered?.();
      }
    })}
      {error && <ToolErrorCard tool="shell" error={error} subtitle={props.message.command} />}
    </div>;
}
ToolRegistry.register({
  name: "edit",
  render(props) {
    const i18n = useI18n();
    const fileComponent = useFileComponent();
    const input = useMemo(() => toolInput(props.input), [props.input]);
    const metadata = useMemo(() => toolMetadata(props.metadata), [props.metadata]);
    const inputPath = () => input.path ?? "";
    const diff = useMemo(() => metadata.files?.find(changedFileDiff), [metadata]);
    const diagnostics = useMemo(() => getDiagnostics(metadata.diagnostics, inputPath()), [metadata]);
    const path = useMemo(() => diff?.file ?? inputPath(), [diff]);
    const pending = () => props.status === "streaming" || props.status === "running";
    const diffSource = useMemo(() => {
      const source = diff;
      if (!source) return undefined;
      return {
        file: source.file,
        patch: source.patch
      };
    }, [diff]);
    const fileCompProps = (() => {
      if (diffSource) {
        const fileDiff = resolveFileDiff(diffSource);
        if (fileDiff)
          return {
            fileDiff,
            hunkSeparators: fileDiff.isPartial ? ("simple" as const) : ("line-info-basic" as const),
          };
      }
      return {
        before: {
          name: path,
          contents: input.oldString ?? "",
        },
        after: {
          name: path,
          contents: input.newString ?? "",
        },
      };
    })();
    return <div data-component="edit-tool">
        <FileTool {...props} title={i18n.t("ui.messagePart.title.edit")} count={path ? 1 : 0}>
          <>
          {path ? <ToolFileAccordion path={path} defaultOpen={props.defaultOpen} open={props.open} onOpenChange={props.onOpenChange} forceOpen={props.forceOpen} defer={props.deferContent !== false} actions={!pending && diff ? <DiffChanges appearance="standard" changes={diff} /> : undefined}>
              <div data-component="edit-content">
                {createElement(fileComponent, {
                  mode: "diff",
                  ...fileCompProps,
                  diffStyle: "unified",
                  overflow: "wrap",
                  virtualize: props.virtualizeDiff,
                  onRendered: props.onContentRendered,
                })}
              </div>
            </ToolFileAccordion> : null}
          <DiagnosticsDisplay diagnostics={diagnostics} />
          </>
        </FileTool>
      </div>;
  }
});
ToolRegistry.register({
  name: "write",
  render(props) {
    const fileComponent = useFileComponent();
    const path = useMemo(() => toolInput(props.input).path ?? "", [props.input]);
    const content = useMemo(() => toolInput(props.input).content ?? "", [props.input]);
    const diagnostics = useMemo(() => getDiagnostics(toolMetadata(props.metadata).diagnostics, path), [path]);
    return <div data-component="write-tool">
        {content && path && <ToolFileAccordion path={path} defaultOpen={props.defaultOpen} open={props.open} onOpenChange={props.onOpenChange} forceOpen={props.forceOpen} defer={props.deferContent !== false}>
            <div data-component="write-content">
              {createElement(fileComponent, {
            mode: "text",
            file: {
              name: path,
              contents: content,
              cacheKey: checksum(content)
            },
            overflow: "scroll",
            onRendered: props.onContentRendered
          })}
            </div>
          </ToolFileAccordion>}
        <DiagnosticsDisplay diagnostics={diagnostics} />
      </div>;
  }
});

type PatchFile = ReturnType<typeof patchFileGroups>[number] | {
  path: string;
  type: "update";
  additions: 0;
  deletions: 0;
  views: never[];
};

/** One file of a patch tool: it opens on its own, unless the owner controls its disclosure. */
function PatchFileItem(props: {
  file: PatchFile;
  props: ToolProps;
}) {
  const i18n = useI18n();
  const fileComponent = useFileComponent();
  const file = props.file;
  const disclosure = createDisclosure({
    open: props.props.fileOpen ? props.props.fileOpen(file.path) === true : undefined,
    defer: props.props.deferContent !== false,
    onOpenChange: (open) => props.props.onFileOpenChange?.(file.path, open),
  });
  return (
    <FileAccordionItem
      open={disclosure.open}
      onOpenChange={disclosure.setOpen}
      type={file.type}
      header={
        <div data-slot="apply-patch-trigger-content">
          <div data-slot="apply-patch-file-info">
            <FileIcon
              node={{
                path: file.path,
                type: "file",
              }}
            />
            <div data-slot="apply-patch-file-name-container">
              {file.path.includes("/") && (
                <span data-slot="apply-patch-directory">{`\u202A${displayDirectory(file.path)}\u202C`}</span>
              )}
              <span data-slot="apply-patch-filename">{getFilename(file.path)}</span>
            </div>
          </div>
          <div data-slot="apply-patch-trigger-actions">
            {file.type === "add" ? (
              <span data-slot="apply-patch-change" data-type="added">
                {i18n.t("ui.patch.action.created")}
              </span>
            ) : file.type === "delete" ? (
              <span data-slot="apply-patch-change" data-type="removed">
                {i18n.t("ui.patch.action.deleted")}
              </span>
            ) : (
              <DiffChanges
                appearance="standard"
                changes={{ additions: file.additions, deletions: file.deletions }}
              />
            )}
            <Icon name="chevron-grabber-vertical" size="small" />
          </div>
        </div>
      }
    >
      {disclosure.mounted ? (
        <>
          {file.views.map((view, index) => (
            <div key={index} data-component="apply-patch-file-diff">
              {createElement(fileComponent, {
                mode: "diff",
                virtualize: props.props.virtualizeDiff,
                fileDiff: view.fileDiff,
                hunkSeparators: view.fileDiff.isPartial ? "simple" : "line-info-basic",
                onRendered: props.props.onContentRendered,
              })}
            </div>
          ))}
        </>
      ) : null}
    </FileAccordionItem>
  );
}

ToolRegistry.register({
  name: "patch",
  render(props) {
    const i18n = useI18n();
    const files = props.pendingFiles?.map(path => ({
      path,
      type: "update" as const,
      additions: 0,
      deletions: 0,
      views: []
    })) ?? patchFileGroups(props.metadata.files);
    const title = props.tool === "edit" ? i18n.t("ui.messagePart.title.edit") : props.tool === "write" ? i18n.t("ui.messagePart.title.write") : i18n.t("ui.tool.patch");
    return <div data-component="apply-patch-tool">
        {files.length > 0 ? (
          <FileAccordionGroup>
            {files.map((file) => (
              <PatchFileItem key={file.path} file={file} props={props} />
            ))}
          </FileAccordionGroup>
        ) : (
          <FileTool {...props} title={title} count={0} />
        )}
      </div>;
  }
});
ToolRegistry.register({
  name: "question",
  render(props) {
    const i18n = useI18n();
    const items = useMemo(() => questions(toolInput(props.input)), [props.input]);
    const answers = useMemo(() => (toolMetadata(props.metadata).answers ?? []).flatMap(answer => Option.toArray(decodeAnswer(answer))), [props.metadata]);
    const completed = useMemo(() => answers.length > 0, [answers]);
    const subtitle = useMemo(() => {
      const count = items.length;
      if (count === 0) return "";
      if (completed) return i18n.t("ui.question.subtitle.answered", {
        count
      });
      return `${count} ${i18n.plural("ui.common.question", count)}`;
    }, [items, completed]);
    return <BasicTool {...props} defaultOpen={completed} icon="bubble-5" trigger={{
      title: i18n.t("ui.tool.questions"),
      subtitle: subtitle
    }}>
        {completed ? <div data-component="question-answers">
            {items.map((q, i) => (
              <div key={i} data-slot="question-answer-item">
                <div data-slot="question-text">
                  <LinkedText text={q.question} />
                </div>
                <div data-slot="answer-text">{(answers[i] ?? []).join(", ") || i18n.t("ui.question.answer.none")}</div>
              </div>
            ))}
          </div> : null}
      </BasicTool>;
  }
});

/** The memory tools share one row shape: the action verb, what it targeted, and the localized result below. */
function MemoryTool(props: ToolProps & {
  title: string;
  subtitle?: string;
}) {
  const i18n = useI18n();
  return <BasicTool {...props} icon="brain" hasContent={!!props.output} trigger={{
    title: props.title,
    subtitle: props.subtitle
  }}>
      {props.output ? <div data-component="tool-output" data-scrollable tabIndex={0} role="region" aria-label={i18n.t("ui.scrollView.ariaLabel")}>
          <Markdown text={props.output} />
        </div> : null}
    </BasicTool>;
}
ToolRegistry.register({
  name: "memory_search",
  render(props) {
    const i18n = useI18n();
    return <MemoryTool {...props} title={i18n.t("ui.tool.memorySearch")} subtitle={toolInput(props.input).query} />;
  }
});
ToolRegistry.register({
  name: "memory_save",
  render(props) {
    const i18n = useI18n();
    return <MemoryTool {...props} title={i18n.t("ui.tool.memorySave")} subtitle={toolInput(props.input).text} />;
  }
});
ToolRegistry.register({
  name: "memory_update",
  render(props) {
    const i18n = useI18n();
    const input = toolInput(props.input);
    return <MemoryTool {...props} title={i18n.t("ui.tool.memoryUpdate")} subtitle={input.text ?? input.id} />;
  }
});
ToolRegistry.register({
  name: "memory_forget",
  render(props) {
    const i18n = useI18n();
    return <MemoryTool {...props} title={i18n.t("ui.tool.memoryForget")} />;
  }
});
ToolRegistry.register({
  name: "memory_list",
  render(props) {
    const i18n = useI18n();
    return <MemoryTool {...props} title={i18n.t("ui.tool.memoryList")} />;
  }
});
ToolRegistry.register({
  name: "skill",
  render(props) {
    const i18n = useI18n();
    const name = useMemo(() => skillToolName(toolInput(props.input), toolMetadata(props.metadata)), [props.input, props.metadata]);
    const running = useMemo(() => props.status === "streaming" || props.status === "running", [props.status]);
    const marker = "__AICRAFT_LOADED_SKILL__";
    const parts = useMemo(() => i18n.t("ui.tool.loadedSkill", {
      name: marker
    }).split(marker), [i18n]);
    return name ? <div data-component="tool-loaded-item" aria-label={i18n.t("ui.tool.loadedSkill", {
      name: name
    })}>
        <span data-slot="tool-loaded-label" aria-hidden="true">
          {parts[0].trim()}
        </span>
        <span data-slot="tool-loaded-value" aria-hidden="true">
          <TextShimmer as="span" text={name} active={running} />
        </span>
        {parts[1]?.trim() && <span data-slot="tool-loaded-kind" aria-hidden="true">
            {parts[1]?.trim()}
          </span>}
      </div> : <TextShimmer text={i18n.t("ui.tool.skill")} active={running} />;
  }
});