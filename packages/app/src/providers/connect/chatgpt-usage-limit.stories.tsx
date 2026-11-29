import { useEffect } from "react";
/** @jsxImportSource react */
import { Button } from "@aicraft/ui/button";
import { useDialog } from "@aicraft/ui/context/dialog";
import { DialogChatGPTUsageLimit } from "./chatgpt-usage-limit";
function UsageLimitStory() {
  const dialog = useDialog();
  const open = () => dialog.show(() => <DialogChatGPTUsageLimit />);
  useEffect(open, []);
  return <Button variant="neutral" onClick={open}>
      Open ChatGPT usage limit
    </Button>;
}
export default {
  title: "App/Dialogs/ChatGPT usage limit",
  id: "app-dialog-chatgpt-usage-limit"
};
export const ChatGPTUsageLimit = {
  render: () => <UsageLimitStory />
};