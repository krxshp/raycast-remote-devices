import { beforeEach, expect, it, vi } from "vitest";
import { showFailureToast } from "@raycast/utils";
import { Clipboard, closeMainWindow, getPreferenceValues, open, showToast } from "./raycast-api";
import { mockFarhop } from "./farhop-fixture";
import connectDevice from "../src/connect-device";
import { connectToTarget, copySshCommand, recentToTarget } from "../src/launcher";
import { readRdpProfiles } from "../src/rdp-files";
import { readSshConfigHosts } from "../src/ssh-config";

vi.mock("@raycast/utils", () => ({ showFailureToast: vi.fn() }));

let farhop: ReturnType<typeof mockFarhop>;

beforeEach(() => {
  vi.resetAllMocks();
  getPreferenceValues.mockReturnValue({});
  farhop = mockFarhop();
});

function run(query: string, protocol?: string) {
  return connectDevice({ arguments: { query, protocol } } as Parameters<typeof connectDevice>[0]);
}

it("sends typed input and connection preferences to Farhop without opening anything from Raycast", async () => {
  getPreferenceValues.mockReturnValue({
    includeSshConfig: false,
    rdpFolder: " /tmp/profiles ",
    rdpApp: { path: "/Applications/Windows App.app" },
    vncApp: { path: "/Applications/VNC Viewer.app" },
    rustdeskUriStyle: "connection-new",
  });

  await run("ssh://alex@dev_box:5901", "VNC");
  expect(farhop.connect).toHaveBeenCalledExactlyOnceWith({
    source: "query",
    query: "ssh://alex@dev_box:5901",
    protocol: "vnc",
    include_ssh_config: false,
    rdp_folder: "/tmp/profiles",
    preferred_apps: {
      rdp: "/Applications/Windows App.app",
      vnc: "/Applications/VNC Viewer.app",
    },
    rustdesk_uri_style: "connection_new",
  });
  expect(closeMainWindow).toHaveBeenCalledOnce();
  expect(open).not.toHaveBeenCalled();
  expect(farhop.recordRecent).not.toHaveBeenCalled();
});

it("passes saved selections by Farhop ID so Farhop can choose a protocol endpoint", async () => {
  await connectToTarget({ label: "Work", protocol: "ssh", host: "stale.example", farhopId: "device-1" }, "rdp");
  expect(farhop.connect).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ source: "device", device_id: "device-1", protocol: "rdp" }),
  );
});

it("passes ad hoc selections with their original fields", async () => {
  await connectToTarget({ label: "Office", protocol: "rdp", rdpFile: "/tmp/office.rdp", host: "office.example" });
  expect(farhop.connect).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      source: "target",
      target: { label: "Office", protocol: "rdp", rdp_file: "/tmp/office.rdp", host: "office.example" },
    }),
  );
});

it("reports failed handoffs and keeps Raycast open", async () => {
  const error = new Error("Client unavailable");
  farhop.connect.mockImplementation(() => {
    throw error;
  });

  await run("ssh://lab.example");
  expect(showFailureToast).toHaveBeenCalledWith(error, { title: "Could Not Connect" });
  expect(closeMainWindow).not.toHaveBeenCalled();
  expect(open).not.toHaveBeenCalled();
});

it("closes after a handoff even when Farhop cannot record history", async () => {
  farhop.connect.mockReturnValue({ plan: {}, history_warning: "History unavailable" });
  await run("ssh://lab.example");
  expect(showFailureToast).toHaveBeenCalledWith(expect.any(Error), { title: "Could Not Update Recents" });
  expect(closeMainWindow).toHaveBeenCalledOnce();
});

it("rejects unknown protocol arguments before calling the CLI", async () => {
  await run("work", "other");
  expect(showToast).toHaveBeenCalledWith(expect.objectContaining({ title: "Unknown Protocol" }));
  expect(farhop.connect).not.toHaveBeenCalled();
});

it("uses the Farhop discovery commands and leaves disabled sources alone", async () => {
  await expect(readSshConfigHosts(false)).resolves.toEqual([]);
  await expect(readRdpProfiles(" ")).resolves.toEqual([]);
  expect(farhop.listSshHosts).not.toHaveBeenCalled();
  expect(farhop.listRdpProfiles).not.toHaveBeenCalled();

  farhop.listSshHosts.mockReturnValue([{ alias: "devbox", host: "dev.example" }]);
  await expect(readSshConfigHosts()).resolves.toEqual([{ alias: "devbox", host: "dev.example" }]);

  farhop.listRdpProfiles.mockReturnValue([{ name: "Work", file_path: "/tmp/profiles/Work.rdp", port: 3390 }]);
  await expect(readRdpProfiles("/tmp/profiles")).resolves.toEqual([
    { name: "Work", filePath: "/tmp/profiles/Work.rdp", port: 3390 },
  ]);
  expect(farhop.listRdpProfiles).toHaveBeenCalledWith({ folder: "/tmp/profiles" });
});

it("asks Farhop to replay its recent ID", async () => {
  await connectToTarget(
    recentToTarget({
      key: "recent-1",
      label: "Work",
      protocol: "ssh",
      target: "work",
      host: "work",
      openedAt: 1,
    }),
  );
  expect(farhop.connect).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      source: "recent",
      recent_id: "recent-1",
    }),
  );
});

it("copies the SSH command built by Farhop", async () => {
  farhop.sshCommand.mockReturnValue("ssh -p 2222 alex@lab");
  await copySshCommand({
    label: "Lab",
    protocol: "ssh",
    host: "lab.example",
    sshAlias: "lab",
    username: "alex",
    port: 2222,
  });
  expect(farhop.sshCommand).toHaveBeenCalledExactlyOnceWith({ host: "lab", username: "alex", port: 2222 });
  expect(Clipboard.copy).toHaveBeenCalledExactlyOnceWith("ssh -p 2222 alex@lab");
});
