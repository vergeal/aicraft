// Display rules moved to `@aicraft/util/tool-output` ahead of the TUI removal;
// re-exported so the mini renderer keeps one import path while tui exists.
export {
  canonicalToolName,
  normalizeTool,
  readDisplayText,
  toolEntryBody,
  toolFiletype,
  toolInlineInfo,
  toolOutputText,
  toolPath,
  toolScroll,
  toolStructuredFinal,
  toolView,
} from "@aicraft/util/tool-output"
