export * as KnowledgeTools from "./knowledge.js"

import type { Context } from "@aicraft/aix/effect/plugin"
import { Knowledge } from "@aicraft/schema/knowledge"
import { Effect, Schema } from "effect"
import { Knowledge as KnowledgeService } from "../../knowledge.js"

const Input = Schema.Struct({
  query: Schema.String.annotate({ description: "What to look up in the project's knowledge libraries" }),
  limit: Schema.Number.pipe(Schema.optional).annotate({ description: "Maximum passages to return, 1-20. Defaults to 6." }),
})

const Output = Schema.Struct({
  hits: Schema.Array(Knowledge.SearchHit),
})

/**
 * Any agent may retrieve: the libraries are assigned per Project, and a search returns at most a handful of
 * bounded excerpts, so a main conversation can ground itself in project knowledge without a separate agent.
 */
export const Plugin = {
  id: "aicraft.tool.knowledge",
  effect: Effect.fn("KnowledgeTools.Plugin")(function* (ctx: Context) {
    const knowledge = yield* KnowledgeService.Service

    yield* ctx.tool.transform((editor) => {
      editor.add({
        name: "knowledge_search",
        icon: "tool-knowledge_search",
        description:
          "Search the knowledge libraries assigned to this Project and return the best matching passages with their document paths. Use it to ground an answer in project knowledge.",
        input: Input,
        output: Output,
        options: { namespace: "aicraft", codemode: false },
        execute: (input) =>
          Effect.gen(function* () {
            const hits = yield* knowledge.search({
              projectID: ctx.location.project.id,
              query: input.query,
              limit: input.limit,
            })
            return {
              output: { hits },
              content:
                hits.length === 0
                  ? "No matching knowledge passages."
                  : hits
                      .map(
                        (hit) =>
                          `[${hit.libraryName}] ${hit.path} (part ${hit.ordinal + 1})\n${hit.text}`,
                      )
                      .join("\n\n"),
            }
          }),
      })
    })
  }),
}
