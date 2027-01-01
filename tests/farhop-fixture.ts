import { vi } from "vitest";
import { collectDevices } from "../src/devices-logic";
import { resetFarhopBackendForTests } from "../src/farhop-backend";
import { setFarhopCliRunnerForTests } from "../src/farhop-cli";
import { toFarhopDeviceInput } from "../src/farhop-map";
import { LocalStorage } from "./raycast-api";

export function mockFarhop() {
  resetFarhopBackendForTests();
  const devices = new Map<string, Record<string, unknown>>();
  let nextId = 0;
  const recordRecent = vi.fn<(data: { target_key: string; payload_json: string }) => void>();
  const removeRecent = vi.fn();
  const clearRecents = vi.fn();
  const deleteDevice = vi.fn();
  const importRaycast = vi.fn();
  const connect = vi.fn<(body: unknown) => { plan: unknown; history_warning?: string }>(() => ({ plan: {} }));
  const listSshHosts = vi.fn<() => unknown[]>(() => []);
  const sshCommand = vi.fn<(body: unknown) => string>(() => "ssh lab.example");
  const listRdpProfiles = vi.fn<(body: { folder: string }) => unknown[]>(() => []);

  setFarhopCliRunnerForTests(async (command, stdin) => {
    const data = JSON.parse(stdin ?? "{}");
    switch (command) {
      case "ping":
        return '{"ok":true,"capabilities":["connect","import-raycast-tolerant"]}';
      case "import-raycast-tolerant":
        importRaycast(data);
        for (const device of collectDevices(data)) {
          const id = String(++nextId);
          devices.set(id, toFarhopDeviceInput(device.nickname, device, id));
        }
        return '{"ok":true}';
      case "list-devices":
        return JSON.stringify([...devices.values()]);
      case "ssh-command":
        return JSON.stringify(sshCommand(data));
      case "connect":
        return JSON.stringify(connect(data));
      case "list-ssh-hosts":
        return JSON.stringify(listSshHosts());
      case "list-rdp-profiles":
        return JSON.stringify(listRdpProfiles(data));
      case "list-recents":
        return "[]";
      case "upsert-device": {
        const id = data.id || String(++nextId);
        const device = { ...data, id };
        devices.set(id, device);
        return JSON.stringify(device);
      }
      case "set-pinned": {
        const device = devices.get(data.device_id);
        if (device) device.pinned = data.pinned;
        return '{"updated":true}';
      }
      case "delete-device":
        deleteDevice(data.device_id);
        devices.delete(data.device_id);
        return '{"deleted":true}';
      case "record-recent":
        recordRecent(data);
        return "{}";
      case "remove-recent":
        removeRecent(data.recent_id);
        return '{"removed":true}';
      case "clear-recents":
        clearRecents();
        return '{"ok":true}';
      default:
        throw new Error(`Unexpected Farhop command: ${command}`);
    }
  });

  LocalStorage.getItem.mockResolvedValue(undefined);
  LocalStorage.setItem.mockResolvedValue(undefined);
  LocalStorage.allItems.mockResolvedValue({});
  return {
    recordRecent,
    removeRecent,
    clearRecents,
    deleteDevice,
    importRaycast,
    connect,
    listSshHosts,
    listRdpProfiles,
    sshCommand,
  };
}
