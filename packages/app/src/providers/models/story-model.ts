/** Storybook fixtures for model-picker stories: a `ModelSelection` model with every field the picker reads. */
import type { ModelSelection } from "./selection"

export type StoryModel = NonNullable<ModelSelection["current"]>

export function makeModel(input: {
  id: string;
  name: string;
  providerID: string;
  providerName: string;
  family: string;
  inputCost: number;
  outputCost: number;
  latest?: boolean;
  variants?: StoryModel["variants"];
}): StoryModel {
  return {
    id: input.id,
    providerID: input.providerID,
    api: {
      id: input.id,
      url: `https://api.${input.providerID}.example/v1`,
      npm: `@aicraft/ai/providers/${input.providerID}`
    },
    name: input.name,
    family: input.family,
    capabilities: {
      temperature: true,
      reasoning: true,
      attachment: true,
      toolcall: true,
      input: {
        text: true,
        audio: false,
        image: true,
        video: false,
        pdf: false
      },
      output: {
        text: true,
        audio: false,
        image: false,
        video: false,
        pdf: false
      },
      interleaved: true
    },
    cost: {
      input: input.inputCost,
      output: input.outputCost,
      cache: {
        read: 0,
        write: 0
      }
    },
    limit: {
      context: 200_000,
      output: 64_000
    },
    status: "active",
    options: {},
    headers: {},
    release_date: "2026-09-01",
    variants: input.variants ?? {},
    provider: {
      id: input.providerID,
      name: input.providerName,
      source: "custom",
      env: [],
      options: {},
      models: {}
    },
    latest: input.latest ?? false
  };
}
