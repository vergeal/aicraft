import { produce } from "immer";
import { useState, useEffect } from "react";
/** @jsxImportSource react */
import { Button } from "@aicraft/ui/button";
import { useDialog } from "@aicraft/ui/context/dialog";
import { DialogStoryRuntime } from "@/components-lab/dialog-story-runtime";
import type { ModelSelection } from "./selection";
import { makeModel, type StoryModel } from "./story-model";
import { DialogSelectModel } from "./select-dialog";
const models: StoryModel[] = [makeModel({
  id: "kimi-k3",
  name: "Kimi K3",
  providerID: "opencode-go",
  providerName: "AI Craft Go",
  family: "kimi",
  inputCost: 1,
  outputCost: 3,
  variants: {
    fast: {},
    thinking: {}
  }
}), makeModel({
  id: "big-pickle",
  name: "Big Pickle",
  providerID: "opencode",
  providerName: "AI Craft Zen",
  family: "pickle",
  inputCost: 0,
  outputCost: 0
}), makeModel({
  id: "claude-opus-5-5",
  name: "Claude Opus 5.5",
  providerID: "opencode",
  providerName: "AI Craft Zen",
  family: "claude-opus",
  inputCost: 5,
  outputCost: 25,
  variants: {
    high: {},
    max: {}
  }
}), makeModel({
  id: "claude-sonnet-5",
  name: "Claude Sonnet 5",
  providerID: "anthropic",
  providerName: "Anthropic",
  family: "claude-sonnet",
  inputCost: 3,
  outputCost: 15,
  variants: {
    thinking: {}
  }
})];
const keyOf = (model: StoryModel) => `${model.provider.id}:${model.id}`;
function SelectorStory(props: {
  favorite?: boolean;
}) {
  const dialog = useDialog();
  const [store, setStore] = useState<{
    current: string;
    favorite: string[];
    variant?: string;
  }>({
    current: "aicraft:claude-opus-5-5",
    favorite: props.favorite ? ["anthropic:claude-sonnet-5"] : []
  });
  const find = (key: string) => models.find(model => keyOf(model) === key);
  const selection = {
    ready: Object.assign(() => true, {
      promise: undefined
    }),
    key: (() => {
      const item = find(store.current);
      return item ? {
        providerID: item.provider.id,
        modelID: item.id
      } : undefined;
    })(),
    current: find(store.current),
    recent: props.favorite ? [find(store.current)].filter(model => !!model) : [],
    favorite: {
      list: store.favorite.flatMap(key => find(key) ?? []),
      toggle: (key: {
        providerID: string;
        modelID: string;
      }) => {
        const id = `${key.providerID}:${key.modelID}`;
        setStore(__prev => produce(__prev, d => {
          d.favorite = d.favorite.includes(id) ? d.favorite.filter(entry => entry !== id) : [id, ...d.favorite];
        }));
      }
    },
    list: models,
    cycle() {},
    set: (key: {
      providerID: string;
      modelID: string;
    } | undefined) => {
      if (key) setStore(__prev => produce(__prev, d => {
        d.current = `${key.providerID}:${key.modelID}`;
      }));
    },
    visible: () => true,
    setVisibility() {},
    variant: {
      configured: () => undefined,
      selected: () => store.variant,
      current: () => store.variant,
      list: () => Object.keys(find(store.current)?.variants ?? {}),
      set: (variant: string | undefined) => setStore(__prev => produce(__prev, d => {
        d.variant = variant;
      })),
      cycle() {}
    }
  } satisfies ModelSelection;
  const open = () => void dialog.show(() => <DialogSelectModel model={selection} />);
  useEffect(open, []);
  return <div className="flex min-h-[280px] items-end justify-center">
      <Button variant="ghost-muted" onClick={open}>
        {find(store.current)?.name}
      </Button>
    </div>;
}
export default {
  title: "App/Dialogs/Model Selector",
  id: "app-dialog-model-selector"
};
export const Dialog = {
  render: () => <DialogStoryRuntime>
      <SelectorStory />
    </DialogStoryRuntime>
};
export const Favorites = {
  render: () => <DialogStoryRuntime>
      <SelectorStory favorite />
    </DialogStoryRuntime>
};