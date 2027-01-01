import { beforeEach, expect, it, vi } from "vitest";
import { showFailureToast } from "@raycast/utils";
import { LocalStorage, showToast } from "./raycast-api";
import { farhopBackendReady, resetFarhopBackendForTests } from "../src/farhop-backend";
import { setFarhopCliRunnerForTests } from "../src/farhop-cli";
import { mapFarhopDevice, mapFarhopRecent, toFarhopDeviceInput } from "../src/farhop-map";
import { readDevices, removeDevice, setDevicePinned, upsertDevice } from "../src/devices";
import { clearRecents, readRecents, recordRecent, removeRecent } from "../src/recents";

vi.mock("@raycast/utils", () => ({ showFailureToast: vi.fn() }));

const savedDevice = {
  id: "dev-workstation",
  nickname: "workstation",
  display_name: "workstation",
  default_protocol: "rdp",
  pinned: true,
  hidden: false,
  saved: true,
  tags: ["Work"],
  endpoints: [
    {
      protocol: "rdp",
      host: "100.64.0.10",
      username: "alex",
      is_primary: true,
    },
  ],
};

const discoveredDevice = {
  id: "discovered:tailscale:node-nas",
  display_name: "nas",
  default_protocol: "ssh",
  pinned: false,
  hidden: false,
  saved: false,
  endpoints: [{ protocol: "ssh", host: "100.64.0.20", is_primary: true }],
};

const recent = {
  id: "recent-1",
  label: "lab",
  protocol: "ssh",
  target_key: "ssh:lab.example",
  payload_json: JSON.stringify({
    host: "lab.example",
    username: "alex",
    query: "lab.example",
  }),
  launched_at: 10,
};

let store: Map<string, string>;
let calls: Array<{ command: string; stdin?: string }>;

beforeEach(() => {
  store = new Map();
  calls = [];
  resetFarhopBackendForTests();
  setFarhopCliRunnerForTests(undefined);
  LocalStorage.getItem.mockImplementation(async (key: string) => store.get(key));
  LocalStorage.setItem.mockImplementation(async (key: string, value: string) => {
    store.set(key, value);
  });
  LocalStorage.removeItem.mockImplementation(async (key: string) => {
    store.delete(key);
  });
  LocalStorage.allItems.mockImplementation(async () => Object.fromEntries(store.entries()));
  vi.mocked(showToast).mockReset();
  vi.mocked(showFailureToast).mockReset();
});

it("maps saved Farhop devices and ignores unsaved discovered peers", () => {
  expect(mapFarhopDevice(savedDevice)).toMatchObject({
    nickname: "workstation",
    protocol: "rdp",
    host: "100.64.0.10",
    pinned: true,
    tag: "Work",
  });
  expect(mapFarhopDevice(discoveredDevice)).toBeUndefined();
  expect(mapFarhopRecent(recent)).toMatchObject({
    key: "recent-1",
    protocol: "ssh",
    host: "lab.example",
    username: "alex",
  });
});

it("keeps LocalStorage reads and writes when the Farhop CLI is missing", async () => {
  store.set("device:office", JSON.stringify({ protocol: "ssh", host: "office.example", pinned: false }));

  expect(await readDevices()).toEqual([expect.objectContaining({ nickname: "office", host: "office.example" })]);

  await upsertDevice({ nickname: "lab", protocol: "ssh", host: "lab.example" });
  expect(store.has("device:lab")).toBe(true);
});

it("reads, writes, and imports through a mocked Farhop CLI", async () => {
  store.set("device:workstation", JSON.stringify({ protocol: "rdp", host: "100.64.0.10", pinned: true }));

  setFarhopCliRunnerForTests(async (command, stdin) => {
    calls.push({ command, stdin });
    if (command === "ping") return JSON.stringify({ ok: true });
    if (command === "import-raycast") {
      return JSON.stringify({ ok: true, devices_imported: 1, recents_imported: 0 });
    }
    if (command === "list-devices") return JSON.stringify([savedDevice, discoveredDevice]);
    if (command === "list-recents") return JSON.stringify([recent]);
    if (command === "upsert-device") return JSON.stringify(savedDevice);
    if (command === "set-pinned") return JSON.stringify({ updated: true });
    if (command === "delete-device") return JSON.stringify({ deleted: true });
    if (command === "record-recent") return JSON.stringify(recent);
    if (command === "remove-recent") return JSON.stringify({ removed: true });
    if (command === "clear-recents") return JSON.stringify({ ok: true });
    throw new Error(`unexpected command ${command}`);
  });

  expect(await farhopBackendReady()).toBe(true);
  expect(calls.some((call) => call.command === "import-raycast")).toBe(true);
  expect(store.has("device:workstation")).toBe(true);

  expect(await readDevices()).toEqual([expect.objectContaining({ nickname: "workstation", host: "100.64.0.10" })]);
  expect(await readRecents()).toEqual([expect.objectContaining({ key: "recent-1", label: "lab" })]);

  await upsertDevice({
    nickname: "workstation",
    previousNickname: "workstation",
    protocol: "rdp",
    host: "100.64.0.10",
  });
  await setDevicePinned("workstation", false);
  await removeDevice("workstation");
  await recordRecent({
    label: "lab",
    protocol: "ssh",
    target: "lab.example",
    host: "lab.example",
  });
  await removeRecent("recent-1");
  await clearRecents();

  expect(calls.map((call) => call.command)).toEqual(
    expect.arrayContaining([
      "upsert-device",
      "set-pinned",
      "delete-device",
      "record-recent",
      "remove-recent",
      "clear-recents",
    ]),
  );
  expect(store.has("device:lab")).toBe(false);
});

it("stays on LocalStorage and toasts when Farhop import fails", async () => {
  store.set("device:office", JSON.stringify({ protocol: "ssh", host: "office.example", pinned: false }));
  setFarhopCliRunnerForTests(async (command) => {
    if (command === "ping") return JSON.stringify({ ok: true });
    if (command === "import-raycast") throw new Error("import rejected");
    throw new Error(`unexpected command ${command}`);
  });

  expect(await farhopBackendReady()).toBe(false);
  expect(showFailureToast).toHaveBeenCalledWith(
    expect.objectContaining({ message: "import rejected" }),
    expect.objectContaining({ title: "Could Not Import Into Farhop" }),
  );
  expect(showToast).not.toHaveBeenCalled();
  expect(await readDevices()).toEqual([expect.objectContaining({ nickname: "office", host: "office.example" })]);
});

it("renames a Farhop nickname clash without dropping the original row locally", async () => {
  const clash = {
    ...savedDevice,
    id: "dev-workstation-raycast",
    nickname: "workstation-raycast",
    display_name: "workstation-raycast",
  };
  setFarhopCliRunnerForTests(async (command) => {
    if (command === "ping") return JSON.stringify({ ok: true });
    if (command === "import-raycast") {
      return JSON.stringify({
        ok: true,
        devices_imported: 0,
        devices_kept: 1,
        devices_renamed: 1,
      });
    }
    if (command === "list-devices") return JSON.stringify([savedDevice, clash]);
    throw new Error(`unexpected command ${command}`);
  });

  expect((await readDevices()).map((device) => device.nickname)).toEqual(["workstation", "workstation-raycast"]);
});

function mockReadyFarhop(handler: (command: string, stdin?: string) => Promise<string> | string): void {
  setFarhopCliRunnerForTests(async (command, stdin) => {
    calls.push({ command, stdin });
    if (command === "ping") return JSON.stringify({ ok: true });
    if (command === "import-raycast") {
      return JSON.stringify({ ok: true, devices_imported: 0, recents_imported: 0 });
    }
    return await handler(command, stdin);
  });
}

it("does not write LocalStorage or hide Farhop devices during an outage after import", async () => {
  store.set("device:office", JSON.stringify({ protocol: "ssh", host: "office.example", pinned: false }));
  let available = true;
  setFarhopCliRunnerForTests(async (command, stdin) => {
    calls.push({ command, stdin });
    if (!available) throw new Error("cli down");
    if (command === "ping") return JSON.stringify({ ok: true });
    if (command === "import-raycast") {
      return JSON.stringify({ ok: true, devices_imported: 1, recents_imported: 0 });
    }
    if (command === "list-devices") return JSON.stringify([savedDevice]);
    if (command === "upsert-device") return JSON.stringify(savedDevice);
    throw new Error(`unexpected command ${command}`);
  });

  expect(await farhopBackendReady()).toBe(true);
  available = false;

  await expect(readDevices()).rejects.toThrow(/Farhop/i);
  await expect(upsertDevice({ nickname: "lab", protocol: "ssh", host: "lab.example" })).rejects.toThrow(/Farhop/i);
  expect(store.has("device:lab")).toBe(false);

  available = true;
  expect(await readDevices()).toEqual([expect.objectContaining({ nickname: "workstation", host: "100.64.0.10" })]);
});

it("surfaces Farhop list failures instead of falling back to LocalStorage", async () => {
  store.set("device:office", JSON.stringify({ protocol: "ssh", host: "office.example", pinned: false }));
  store.set(
    "recent:ssh:office.example",
    JSON.stringify({ label: "office", protocol: "ssh", target: "office.example", openedAt: 1 }),
  );
  mockReadyFarhop(async (command) => {
    if (command === "list-devices") throw new Error("list-devices failed");
    if (command === "list-recents") throw new Error("list-recents failed");
    if (command === "clear-recents") return JSON.stringify({ ok: true });
    throw new Error(`unexpected command ${command}`);
  });

  await expect(readDevices()).rejects.toThrow("list-devices failed");
  await expect(readRecents()).rejects.toThrow("list-recents failed");
  await expect(clearRecents()).resolves.toBeUndefined();
  expect(store.has("recent:ssh:office.example")).toBe(true);
  expect(calls.some((call) => call.command === "clear-recents")).toBe(true);
});

it("keeps a blank RustDesk ID host-only when Farhop copies the host into rustdesk_id", async () => {
  const hostOnlyInput = toFarhopDeviceInput("desk", {
    protocol: "rustdesk",
    host: "old.local",
    pinned: false,
  });
  expect(hostOnlyInput.endpoints).toEqual([expect.objectContaining({ host: "old.local", rustdesk_id: null })]);

  expect(
    mapFarhopDevice({
      id: "dev-desk",
      nickname: "desk",
      display_name: "desk",
      default_protocol: "rustdesk",
      pinned: false,
      hidden: false,
      saved: true,
      endpoints: [{ protocol: "rustdesk", host: "old.local", rustdesk_id: "old.local", is_primary: true }],
    }),
  ).toEqual(
    expect.objectContaining({
      nickname: "desk",
      host: "old.local",
    }),
  );
  expect(
    mapFarhopDevice({
      id: "dev-desk",
      nickname: "desk",
      display_name: "desk",
      default_protocol: "rustdesk",
      pinned: false,
      hidden: false,
      saved: true,
      endpoints: [{ protocol: "rustdesk", host: "old.local", rustdesk_id: "old.local", is_primary: true }],
    })?.rustdeskId,
  ).toBeUndefined();

  expect(
    mapFarhopDevice({
      id: "dev-id",
      nickname: "id-box",
      display_name: "id-box",
      default_protocol: "rustdesk",
      endpoints: [{ protocol: "rustdesk", host: "old.local", rustdesk_id: "123456789", is_primary: true }],
    }),
  ).toMatchObject({ rustdeskId: "123456789", host: "old.local" });
});
