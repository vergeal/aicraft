import { useEffect } from "react";
/** @jsxImportSource react */
import { Button } from "@aicraft/ui/button";
import { useDialog } from "@aicraft/ui/context/dialog";
import { DialogStoryRuntime } from "@/components-lab/dialog-story-runtime";
import { DialogManageModels } from "./manage";
function ManageModelsStory() {
  const dialog = useDialog();
  const open = () => void dialog.show(() => <DialogManageModels />);
  useEffect(open, []);
  return <Button variant="neutral" onClick={open}>
      Open manage models dialog
    </Button>;
}
export default {
  title: "App/Dialogs/Manage Models",
  id: "app-dialog-manage-models"
};
export const Default = {
  render: () => <DialogStoryRuntime>
      <ManageModelsStory />
    </DialogStoryRuntime>
};