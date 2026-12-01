import { useState, useEffect } from "react";
/** @jsxImportSource react */
import { Button } from "@aicraft/ui/button";
import { useDialog } from "@aicraft/ui/context/dialog";
import type { ModelSelection } from "./selection";
import { makeModel } from "./story-model";
import { DialogSelectModelUnpaid } from "./unpaid";
import { DialogStoryRuntime } from "@/components-lab/dialog-story-runtime";
const names = ["MiMo V2.5 Free", "Nemotron 3 Ultra Free", "Deepseek V4 Flash Free", "North Mini Code Free", "Hy3 Free", "Big Pickle"];
function SelectModelWithoutProviders(props: { count: number }) {
  const dialog = useDialog();
  // Free models: zero input cost from the "opencode" provider, which is what `isFreeModel` looks for.
  const models = names.map((name) => makeModel({
    id: name.toLowerCase().replaceAll(" ", "-"),
    name,
    providerID: "opencode",
    providerName: "AI Craft",
    family: "free",
    inputCost: 0,
    outputCost: 0
  }));
  const [currentID, setCurrentID] = useState(models[2].id);
  const list = models.slice(0, props.count);
  const current = models.find((item) => item.id === currentID);
  const model = {
    ready: Object.assign(() => true, { promise: undefined }),
    key: current ? { providerID: current.provider.id, modelID: current.id } : undefined,
    current,
    recent: [],
    favorite: { list: [], toggle() {} },
    list,
    cycle() {},
    set(key: { providerID: string; modelID: string } | undefined) {
      if (key) setCurrentID(key.modelID);
    },
    visible: () => true,
    setVisibility() {},
    variant: {
      configured: () => undefined,
      selected: () => undefined,
      current: () => undefined,
      list: () => [],
      set() {},
      cycle() {},
    },
  } satisfies ModelSelection;
  const open = () => dialog.show(() => <DialogSelectModelUnpaid model={model} directory="/project" />);
  useEffect(open, []);
  return <Button variant="neutral" onClick={open}>
      Open select model dialog
    </Button>;
}
export default {
  title: "App/Dialogs/Select Model",
  id: "app-dialog-select-model",
  args: {
    count: names.length
  },
  argTypes: {
    count: {
      control: {
        type: "range",
        min: 1,
        max: names.length,
        step: 1
      }
    }
  }
};
export const WithoutProviders = {
  render: (args: { count: number }) => <DialogStoryRuntime>
      <SelectModelWithoutProviders count={args.count} />
    </DialogStoryRuntime>
};