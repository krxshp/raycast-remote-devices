import { closeMainWindow, LaunchProps, showToast, Toast } from "@raycast/api";
import { connectQuery } from "./launcher";
import { normalizeProtocol } from "./protocols";

export default async function Command({
  arguments: { query, protocol },
}: LaunchProps<{ arguments: Arguments.ConnectDevice }>) {
  const override = normalizeProtocol(protocol);
  if (protocol?.trim() && !override) {
    await showToast({
      style: Toast.Style.Failure,
      title: "Unknown Protocol",
      message: "Choose rdp, rustdesk, anydesk, ssh, vnc, or url.",
    });
    return;
  }

  if (await connectQuery(query, override)) await closeMainWindow();
}
