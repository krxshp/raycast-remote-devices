import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { showFailureToast } from "@raycast/utils";
import { LocalStorage, closeMainWindow, getPreferenceValues, open, showToast } from "./raycast-api";
import * as sshConfig from "../src/ssh-config";
import connectDevice from "../src/connect-device";
import { mockFarhop } from "./farhop-fixture";

vi.mock("@raycast/utils", () => ({ showFailureToast: vi.fn() }));

let tempDir: string;
let farhop: ReturnType<typeof mockFarhop>;

beforeEach(async () => {
  vi.resetAllMocks();
  tempDir = await mkdtemp(path.join(os.tmpdir(), "rd-cmd-test-"));
  getPreferenceValues.mockReturnValue({});
  farhop = mockFarhop();
  vi.spyOn(sshConfig, "readSshConfigHosts").mockResolvedValue([
    {
      alias: "devbox",
      host: "100.64.0.25",
      port: 2222,
      username: "alex",
    },
  ]);
});

afterEach(async () => {
  vi.restoreAllMocks();
  await rm(tempDir, { recursive: true, force: true });
});

function run(query: string, protocol?: string) {
  return connectDevice({
    arguments: { query, protocol },
  } as Parameters<typeof connectDevice>[0]);
}

it("opens an existing saved .rdp profile with the configured RDP app", async () => {
  const rdpPath = path.join(tempDir, "workstation.rdp");
  await writeFile(rdpPath, "full address:s:100.64.0.10\r\n", "utf8");

  const rdpApp = { name: "Windows App", path: "/Applications/Windows App.app" };
  getPreferenceValues.mockReturnValue({ rdpApp });
  LocalStorage.allItems.mockResolvedValue({
    "device:workstation": JSON.stringify({
      protocol: "rdp",
      rdpFile: rdpPath,
      pinned: true,
    }),
  });

  await run("Workstation");
  expect(open).toHaveBeenCalledWith(rdpPath, rdpApp);
  expect(farhop.recordRecent).toHaveBeenCalledOnce();
  expect(closeMainWindow).toHaveBeenCalledOnce();
});

it("resolves .rdp profiles from the configured folder", async () => {
  const rdpPath = path.join(tempDir, "lab-win.rdp");
  await writeFile(rdpPath, "full address:s:192.168.1.50\r\n", "utf8");

  getPreferenceValues.mockReturnValue({ rdpFolder: tempDir });
  await run("LAB-WIN");
  expect(open).toHaveBeenCalledWith(rdpPath, undefined);
  expect(closeMainWindow).toHaveBeenCalledOnce();
});

it("generates a cached .rdp file for a saved RDP host", async () => {
  LocalStorage.allItems.mockResolvedValue({
    "device:office": JSON.stringify({
      protocol: "rdp",
      host: "100.64.0.10",
      username: "alex",
      pinned: false,
    }),
  });

  await run("office");
  expect(open).toHaveBeenCalledOnce();
  const openedPath = open.mock.calls[0][0] as string;
  expect(openedPath.endsWith(".rdp")).toBe(true);
  const content = await readFile(openedPath, "utf8");
  expect(content).toContain("full address:s:100.64.0.10\r\n");
  expect(content).toContain("username:s:alex\r\n");
  expect(content).toContain("prompt for credentials:i:1\r\n");
});

it("supports RustDesk direct/connection-new styles, AnyDesk, SSH, and custom VNC app", async () => {
  const vncApp = {
    name: "Screen Sharing",
    path: "/System/Library/CoreServices/Applications/Screen Sharing.app",
  };
  getPreferenceValues.mockReturnValue({
    rustdeskUriStyle: "direct",
    vncApp,
  });
  LocalStorage.allItems.mockResolvedValue({
    "device:box": JSON.stringify({
      protocol: "rdp",
      host: "100.64.0.10",
      username: "alex",
      anydeskId: "office@ad",
      pinned: false,
    }),
  });

  await run("box", "rustdesk");
  expect(open).toHaveBeenLastCalledWith("rustdesk://100.64.0.10");

  await run("box", "anydesk");
  expect(open).toHaveBeenLastCalledWith("anydesk:office@ad");

  await run("box", "ssh");
  expect(open).toHaveBeenLastCalledWith("ssh://alex@100.64.0.10", undefined);

  await run("box", "vnc");
  expect(open).toHaveBeenLastCalledWith("vnc://alex@100.64.0.10", vncApp);
});

it("launches direct AnyDesk IDs and aliases", async () => {
  await run("anydesk:123456789");
  expect(open).toHaveBeenLastCalledWith("anydesk:123456789");

  await run("office@ad", "anydesk");
  expect(open).toHaveBeenLastCalledWith("anydesk:office@ad");
});

it("falls back to ~/.ssh/config hosts when no saved device matches", async () => {
  await run("devbox");
  expect(open).toHaveBeenCalledWith("ssh://alex@devbox:2222", undefined);
  expect(closeMainWindow).toHaveBeenCalledOnce();
});

it("launches underscore SSH aliases without treating them as hostnames", async () => {
  vi.spyOn(sshConfig, "readSshConfigHosts").mockResolvedValue([
    {
      alias: "dev_box",
      host: "dev.example.com",
    },
  ]);

  await run("dev_box");
  expect(open).toHaveBeenCalledWith("ssh://dev_box", undefined);
});

it("uses the SSH HostName when connecting to an alias with RDP or VNC", async () => {
  vi.spyOn(sshConfig, "readSshConfigHosts").mockResolvedValue([
    {
      alias: "work",
      host: "workstation.local",
      port: 2222,
      username: "alex",
    },
  ]);

  await run("work", "rdp");
  expect(open).toHaveBeenCalledOnce();
  const openedPath = open.mock.calls[0][0] as string;
  expect(await readFile(openedPath, "utf8")).toContain("full address:s:workstation.local\r\n");
  expect(await readFile(openedPath, "utf8")).not.toContain("2222");

  await run("work", "vnc");
  expect(open).toHaveBeenLastCalledWith("vnc://alex@workstation.local", undefined);
});

it("opens SFTP links as custom URLs", async () => {
  await run("sftp://alex@server");
  expect(open).toHaveBeenCalledWith("sftp://alex@server");
});

it("skips ~/.ssh/config hosts when disabled in preferences", async () => {
  getPreferenceValues.mockReturnValue({ includeSshConfig: false });
  await run("devbox");
  expect(open).not.toHaveBeenCalled();
  expect(showToast).toHaveBeenCalledOnce();
});

it("never falls back when saved device storage throws", async () => {
  LocalStorage.allItems.mockRejectedValueOnce(new Error("Storage down"));
  await run("devbox");
  expect(open).not.toHaveBeenCalled();
  expect(showFailureToast).toHaveBeenCalledOnce();
});

it("keeps failed launches out of recents and rejects unknown queries", async () => {
  await run("nonexistent");
  expect(open).not.toHaveBeenCalled();
  expect(showToast).toHaveBeenCalledOnce();

  open.mockRejectedValueOnce(new Error("No handler"));
  await run("ssh://alex@100.64.0.10");
  expect(showFailureToast).toHaveBeenCalledOnce();
  expect(closeMainWindow).not.toHaveBeenCalled();
  expect(farhop.recordRecent).not.toHaveBeenCalled();
});

it("reads the host, port and username from Windows RDP profiles during discovery", async () => {
  const rdpPath = path.join(tempDir, "windows-export.rdp");
  const profile = "\uFEFFfull address:s:lab.example:3390\r\nusername:s:alex\r\n";
  await writeFile(rdpPath, Buffer.from(profile, "utf16le"));

  getPreferenceValues.mockReturnValue({ rdpFolder: tempDir });
  await run("windows-export");
  expect(open).toHaveBeenCalledWith(rdpPath, undefined);
  expect(farhop.recordRecent).toHaveBeenCalledWith(
    expect.objectContaining({
      target_key: expect.stringMatching(/^rdp:/),
      payload_json: expect.stringContaining('"host":"lab.example","port":3390,"username":"alex"'),
    }),
  );
});

it.each([
  { protocol: "ssh", ports: [22, 2222] },
  { protocol: "vnc", ports: [5900, 5901] },
  { protocol: "rdp", ports: [3389, 3390] },
])("records distinct recent keys for $protocol connections to different ports", async ({ protocol, ports }) => {
  for (const port of ports) await run(`[2001:db8::1]:${port}`, protocol);
  expect(farhop.recordRecent.mock.calls.map(([entry]) => entry.target_key)).toEqual(
    ports.map((port) => `${protocol}:[2001:db8::1]:${port}`),
  );
});

it("connects to host:port targets when RDP or SSH is selected", async () => {
  await run("workstation.local:3390", "rdp");
  expect(open).toHaveBeenCalledOnce();
  const openedPath = open.mock.calls[0][0] as string;
  expect(openedPath.endsWith(".rdp")).toBe(true);
  expect(await readFile(openedPath, "utf8")).toContain("full address:s:workstation.local:3390\r\n");

  await run("workstation.local:22", "ssh");
  expect(open).toHaveBeenLastCalledWith("ssh://workstation.local:22", undefined);
});

it("keeps built-in links as custom URLs when Custom URL is selected", async () => {
  await run("ssh://alex@server", "url");
  expect(open).toHaveBeenLastCalledWith("ssh://alex@server");

  await run("anydesk:123456789", "url");
  expect(open).toHaveBeenLastCalledWith("anydesk:123456789");
});

it("does not replace a missing RDP profile with a generated host profile", async () => {
  LocalStorage.allItems.mockResolvedValue({
    "device:lab": JSON.stringify({
      protocol: "rdp",
      host: "100.64.0.10",
      rdpFile: path.join(tempDir, "missing.rdp"),
      pinned: false,
    }),
  });

  await run("lab");
  expect(open).not.toHaveBeenCalled();
  expect(showFailureToast).toHaveBeenCalledOnce();
  expect(closeMainWindow).not.toHaveBeenCalled();
});

it("includes the saved port in host-based RustDesk connections", async () => {
  LocalStorage.allItems.mockResolvedValue({
    "device:desk": JSON.stringify({
      protocol: "rustdesk",
      host: "workstation.local",
      port: 21119,
      pinned: false,
    }),
  });

  await run("desk");
  expect(open).toHaveBeenCalledWith("rustdesk://connection/new/workstation.local:21119");
});

it("reports an unreadable .rdp folder instead of treating it as empty", async () => {
  const folderPath = path.join(tempDir, "not-a-folder");
  await writeFile(folderPath, "nope", "utf8");
  getPreferenceValues.mockReturnValue({ rdpFolder: folderPath });

  await run("missing-profile");
  expect(open).not.toHaveBeenCalled();
  expect(showFailureToast).toHaveBeenCalledOnce();
  expect(showToast).not.toHaveBeenCalled();
});

it.each([true, false])("preserves a saved VNC endpoint when SSH discovery is %s", async (enabled) => {
  getPreferenceValues.mockReturnValue({ includeSshConfig: enabled });
  LocalStorage.allItems.mockResolvedValue({
    "device:desktop": JSON.stringify({ protocol: "vnc", host: "devbox", port: 5901, pinned: false }),
  });
  await run("desktop");
  expect(sshConfig.readSshConfigHosts).not.toHaveBeenCalled();
  expect(open).toHaveBeenCalledWith("vnc://devbox:5901", undefined);
});

it("does not consult disabled SSH discovery for a direct RDP endpoint", async () => {
  getPreferenceValues.mockReturnValue({ includeSshConfig: false });
  await run("devbox:3390", "rdp");
  expect(sshConfig.readSshConfigHosts).not.toHaveBeenCalled();
  expect(await readFile(open.mock.calls[0][0], "utf8")).toContain("full address:s:devbox:3390");
});

it("uses the configured HostName for a saved SSH alias with a VNC override", async () => {
  LocalStorage.allItems.mockResolvedValue({
    "device:desktop": JSON.stringify({ protocol: "ssh", host: "devbox", port: 2222, pinned: false }),
  });
  await run("desktop", "vnc");
  expect(open).toHaveBeenCalledWith("vnc://alex@100.64.0.25", undefined);
});

it("resolves a direct username and SSH alias while keeping the explicit VNC port", async () => {
  await run("alex@devbox:5901", "vnc");
  expect(open).toHaveBeenCalledWith("vnc://alex@100.64.0.25:5901", undefined);
});

it.each(["work", "dev_box"])("resolves a direct SSH URL through alias %s for VNC", async (alias) => {
  vi.mocked(sshConfig.readSshConfigHosts).mockResolvedValue([
    { alias, host: "workstation.local", username: "config-user", port: 2222 },
  ]);
  await run(`ssh://alex@${alias}`, "vnc");
  expect(open).toHaveBeenCalledWith("vnc://alex@workstation.local", undefined);
  expect(sshConfig.readSshConfigHosts).toHaveBeenCalledOnce();
});

it("keeps SSH URLs literal when discovery is off or Custom URL is selected", async () => {
  getPreferenceValues.mockReturnValue({ includeSshConfig: false });
  await run("ssh://alex@devbox", "vnc");
  expect(sshConfig.readSshConfigHosts).not.toHaveBeenCalled();
  expect(open).toHaveBeenCalledWith("vnc://alex@devbox", undefined);
  getPreferenceValues.mockReturnValue({});
  await run("ssh://alex@devbox", "url");
  expect(open).toHaveBeenLastCalledWith("ssh://alex@devbox");
});

it("uses the resolved host without the SSH port for direct SSH URL overrides", async () => {
  await run("ssh://devbox", "rdp");
  expect(await readFile(open.mock.calls[0][0], "utf8")).toContain("full address:s:100.64.0.25\r\n");
  await run("ssh://devbox", "rustdesk");
  expect(open).toHaveBeenLastCalledWith("rustdesk://connection/new/100.64.0.25");
});

it("keeps an explicit SSH URL port in the generated RDP profile after alias resolution", async () => {
  await run("ssh://devbox:3390", "rdp");
  expect(await readFile(open.mock.calls[0][0], "utf8")).toContain("full address:s:100.64.0.25:3390\r\n");
});

it("uses an explicit URL port for VNC even when it equals the configured SSH port", async () => {
  await run("ssh://alex@devbox:2222", "vnc");
  expect(open).toHaveBeenCalledWith("vnc://alex@100.64.0.25:2222", undefined);
});

it("keeps an explicit URL port when resolving an alias for RustDesk", async () => {
  await run("ssh://devbox:21118", "rustdesk");
  expect(open).toHaveBeenCalledWith("rustdesk://connection/new/100.64.0.25:21118");
});

it("keeps both RustDesk endpoints when an SSH alias resolves to the same host on different ports", async () => {
  await run("ssh://devbox:21118", "rustdesk");
  await run("ssh://devbox:21119", "rustdesk");
  expect(farhop.recordRecent.mock.calls.map(([entry]) => entry.target_key)).toEqual([
    "rustdesk:100.64.0.25:21118",
    "rustdesk:100.64.0.25:21119",
  ]);
});

it.each([
  ["123456789", "123456789"],
  ["desk.example", "desk.example:21119"],
  ["desk.example:21118", "desk.example:21119"],
  ["2001:db8::1", "[2001:db8::1]:21119"],
])("uses the launched RustDesk destination for the recent key and display of %s", async (rustdeskId, endpoint) => {
  LocalStorage.allItems.mockResolvedValue({
    "device:desk": JSON.stringify({ protocol: "rustdesk", rustdeskId, port: 21119, pinned: false }),
  });
  await run("desk");
  expect(open).toHaveBeenCalledWith(`rustdesk://connection/new/${endpoint}`);
  const [{ target_key: key, payload_json: value }] = farhop.recordRecent.mock.calls[0];
  expect(key).toBe(`rustdesk:${endpoint}`);
  expect(JSON.parse(value).query).toBe(endpoint);
});

it("keeps generated RDP profiles for different ports separate until the client reads them", async () => {
  await run("desk.example:3390", "rdp");
  await run("desk.example:3391", "rdp");
  const [first, second] = open.mock.calls;
  expect(first[0]).not.toBe(second[0]);
  expect(await readFile(first[0], "utf8")).toContain("full address:s:desk.example:3390\r\n");
  expect(await readFile(second[0], "utf8")).toContain("full address:s:desk.example:3391\r\n");
});

it.each(["ssh://work:0", "vnc://work:0", "work:65536", "work:0", "work:999999"])(
  "does not launch or record an invalid port in %s",
  async (query) => {
    await run(query);
    expect(open).not.toHaveBeenCalled();
    expect(farhop.recordRecent).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledOnce();
  },
);

it.each(["tel:15551234567", "TEL:1234", "tel:+15551234567", "sms:15551234567", "facetime-audio:15551234567"])(
  "hands off %s unchanged without requiring a protocol selection",
  async (link) => {
    await run(link);
    expect(open).toHaveBeenCalledWith(link);
    expect(closeMainWindow).toHaveBeenCalledOnce();
  },
);

it("respects an explicit SSH selection for a hostname that resembles a phone scheme", async () => {
  await run("tel:2222", "ssh");
  expect(open).toHaveBeenCalledWith("ssh://tel:2222", undefined);
});

it("ignores a saved non-RDP path and falls back to the host profile", async () => {
  const fakePath = path.join(tempDir, "payload.txt");
  await writeFile(fakePath, "not a profile", "utf8");
  LocalStorage.allItems.mockResolvedValue({
    "device:lab": JSON.stringify({
      protocol: "rdp",
      host: "100.64.0.10",
      rdpFile: fakePath,
      pinned: false,
    }),
  });

  await run("lab");
  expect(open).toHaveBeenCalledOnce();
  expect(open.mock.calls[0][0]).not.toBe(fakePath);
  expect(String(open.mock.calls[0][0]).endsWith(".rdp")).toBe(true);
});

it("refuses to open a directory even when its name ends in .rdp", async () => {
  const dirPath = path.join(tempDir, "folder.rdp");
  await mkdir(dirPath);
  LocalStorage.allItems.mockResolvedValue({
    "device:lab": JSON.stringify({
      protocol: "rdp",
      rdpFile: dirPath,
      pinned: false,
    }),
  });

  await run("lab");
  expect(open).not.toHaveBeenCalled();
  expect(showFailureToast).toHaveBeenCalledOnce();
});

it("opens a saved .rdp profile through a symlink", async () => {
  const realPath = path.join(tempDir, "real-workstation.rdp");
  const linkPath = path.join(tempDir, "linked-workstation.rdp");
  await writeFile(realPath, "full address:s:100.64.0.10\r\n", "utf8");
  await symlink(realPath, linkPath);
  LocalStorage.allItems.mockResolvedValue({
    "device:linked": JSON.stringify({
      protocol: "rdp",
      rdpFile: linkPath,
      pinned: false,
    }),
  });

  await run("linked");
  expect(open).toHaveBeenCalledWith(linkPath, undefined);
});

it("refuses a symlink whose name ends in .rdp but points at a directory", async () => {
  const dirPath = path.join(tempDir, "folder-target");
  const linkPath = path.join(tempDir, "folder-link.rdp");
  await mkdir(dirPath);
  await symlink(dirPath, linkPath);
  LocalStorage.allItems.mockResolvedValue({
    "device:linked": JSON.stringify({
      protocol: "rdp",
      rdpFile: linkPath,
      pinned: false,
    }),
  });

  await run("linked");
  expect(open).not.toHaveBeenCalled();
  expect(showFailureToast).toHaveBeenCalledOnce();
});

it("opens a saved .rdpw profile", async () => {
  const rdpPath = path.join(tempDir, "cloud.rdpw");
  await writeFile(rdpPath, "full address:s:100.64.0.10\r\n", "utf8");
  LocalStorage.allItems.mockResolvedValue({
    "device:cloud": JSON.stringify({
      protocol: "rdp",
      rdpFile: rdpPath,
      pinned: false,
    }),
  });

  await run("cloud");
  expect(open).toHaveBeenCalledWith(rdpPath, undefined);
});

it("keeps the username on a RustDesk recent that still has a host", async () => {
  LocalStorage.allItems.mockResolvedValue({
    "device:desk": JSON.stringify({
      protocol: "rustdesk",
      host: "desk.example",
      username: "alex",
      rustdeskId: "123456789",
      customUrl: "https://user:secret@desk.example/console",
      pinned: false,
    }),
  });

  await run("desk");
  const stored = JSON.parse(farhop.recordRecent.mock.calls[0][0].payload_json) as {
    username?: string;
    custom_url?: string;
    host?: string;
  };
  expect(stored.host).toBe("desk.example");
  expect(stored.username).toBe("alex");
  expect(stored.custom_url).toBeUndefined();
});

it("does not copy unused custom URLs into SSH recents", async () => {
  LocalStorage.allItems.mockResolvedValue({
    "device:lab": JSON.stringify({
      protocol: "ssh",
      host: "lab.example",
      customUrl: "https://user:secret@lab.example/console",
      pinned: false,
    }),
  });

  await run("lab");
  const stored = JSON.parse(farhop.recordRecent.mock.calls[0][0].payload_json) as { custom_url?: string };
  expect(stored.custom_url).toBeUndefined();
});

it("still connects to a saved device when the optional RDP folder cannot be read", async () => {
  const folderPath = path.join(tempDir, "not-a-folder");
  await writeFile(folderPath, "nope", "utf8");
  getPreferenceValues.mockReturnValue({ rdpFolder: folderPath });
  LocalStorage.allItems.mockResolvedValue({
    "device:office": JSON.stringify({
      protocol: "ssh",
      host: "office.example",
      pinned: false,
    }),
  });

  await run("office");
  expect(open).toHaveBeenCalledWith("ssh://office.example", undefined);
  expect(showFailureToast).not.toHaveBeenCalled();
});

it("still connects to a direct host when the optional RDP folder cannot be read", async () => {
  const folderPath = path.join(tempDir, "not-a-folder");
  await writeFile(folderPath, "nope", "utf8");
  getPreferenceValues.mockReturnValue({ rdpFolder: folderPath });

  await run("workstation.local:3390", "rdp");
  expect(open).toHaveBeenCalledOnce();
  expect(await readFile(open.mock.calls[0][0] as string, "utf8")).toContain(
    "full address:s:workstation.local:3390\r\n",
  );
});

it("resolves alias:port through SSH config when RDP is selected", async () => {
  await run("devbox:3390", "rdp");
  expect(await readFile(open.mock.calls[0][0] as string, "utf8")).toContain("full address:s:100.64.0.25:3390\r\n");
});

it("keeps an embedded RustDesk host port when no Port override is saved", async () => {
  LocalStorage.allItems.mockResolvedValue({
    "device:desk": JSON.stringify({ protocol: "rustdesk", rustdeskId: "desk.example:21118", pinned: false }),
  });
  await run("desk");
  expect(open).toHaveBeenCalledWith("rustdesk://connection/new/desk.example:21118");
});
