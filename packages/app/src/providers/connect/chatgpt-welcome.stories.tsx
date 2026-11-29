import { useEffect } from "react";
/** @jsxImportSource react */
import { Button } from "@aicraft/ui/button";
import { useDialog } from "@aicraft/ui/context/dialog";
import { DialogChatGPTPlanWelcome } from "./chatgpt-welcome";
function WelcomeStory() {
  const dialog = useDialog();
  const open = () => dialog.show(() => <DialogChatGPTPlanWelcome />);
  useEffect(open, []);
  return <Button variant="neutral" onClick={open}>
      Open ChatGPT plan welcome
    </Button>;
}
export default {
  title: "App/Dialogs/ChatGPT welcome",
  id: "app-dialog-chatgpt-welcome"
};
export const ChatGPTPlanWelcome = {
  render: () => <WelcomeStory />
};