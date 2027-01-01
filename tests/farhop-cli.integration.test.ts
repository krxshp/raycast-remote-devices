import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { showFailureToast } from "@raycast/utils";
import { expect, it, vi } from "vitest";
import { readDevices, removeDevice, setDevicePinned, upsertDevice } from "../src/devices";
import { resetFarhopBackendForTests } from "../src/farhop-backend";
import { readFarhopJson, setFarhopCliRunnerForTests } from "../src/farhop-cli";
import { clearRecents, readRecents, removeRecent } from "../src/recents";
import { LocalStorage } from "./raycast-api";

vi.mock("@raycast/utils", () => ({ showFailureToast: vi.fn() }));

const cli = process.env.REMOTE_DEVICES_TEST_FARHOP_CLI;

it.skipIf(!cli)(
  "migrates and uses the real Farhop database for devices and Recents",
  async () => {
    const dataDir = await mkdtemp(path.join(tmpdir(), "remote-devices-farhop-test-"));
    vi.stubEnv("FARHOP_CLI", cli);
    vi.stubEnv("FARHOP_DATA_DIR", dataDir);
    setFarhopCliRunnerForTests(undefined);
    resetFarhopBackendForTests();
    const legacyDevice = JSON.stringify({ protocol: "ssh", host: "old.example", pinned: false });
    const legacyRecent = JSON.stringify({
      label: "Old",
      protocol: "ssh",
      target: "old.example",
      host: "old.example",
      openedAt: 1,
    });
    const storage = new Map<string, string | boolean>([
      ["device:old", legacyDevice],
      [
        "device:incompatible",
        JSON.stringify({ protocol: "url", customUrl: "https://old.example/?token=fixture", pinned: false }),
      ],
      ["recent:v2:ssh:old.example", legacyRecent],
    ]);
    LocalStorage.allItems.mockImplementation(async () => Object.fromEntries(storage));
    LocalStorage.getItem.mockImplementation(async (key: string) => storage.get(key));
    LocalStorage.setItem.mockImplementation(async (key: string, value: boolean) => {
      storage.set(key, value);
    });

    try {
      const [devices, recents] = await Promise.all([readDevices(), readRecents()]);
      expect(devices).toEqual([expect.objectContaining({ nickname: "old", host: "old.example" })]);
      expect(recents).toEqual([expect.objectContaining({ target: "old.example", host: "old.example" })]);

      expect(showFailureToast).toHaveBeenCalledWith(
        expect.objectContaining({ message: expect.stringContaining("Skipped 1 devices") }),
        { title: "Some Raycast Data Could Not Be Imported" },
      );
      expect(storage.has("device:incompatible")).toBe(true);
      const old = devices[0];
      const [before] = await readFarhopJson<{ endpoints: { id: string; source_key: string }[] }[]>("list-devices");
      await upsertDevice({
        nickname: "old-renamed",
        previousNickname: old.nickname,
        previousFarhopId: old.farhopId,
        protocol: "ssh",
        host: "old-updated.example",
      });
      const [after] =
        await readFarhopJson<{ endpoints: { id: string; source_key: string; host: string }[] }[]>("list-devices");
      expect(after.endpoints[0]).toMatchObject({
        id: before.endpoints[0].id,
        source_key: "raycast-device:old",
        host: "old-updated.example",
      });

      await upsertDevice({ nickname: "Workstation", protocol: "rdp", host: "work.example", port: 3390, tag: "Work" });
      await setDevicePinned("workstation", true);
      await upsertDevice({
        nickname: "Renamed",
        previousNickname: "workstation",
        protocol: "rdp",
        host: "work.example",
        port: 3390,
      });
      expect(await readDevices()).toEqual([
        expect.objectContaining({ nickname: "renamed", pinned: true, port: 3390, tag: "work" }),
        expect.objectContaining({ nickname: "old-renamed" }),
      ]);

      for (const port of [5900, 5901]) {
        await readFarhopJson(
          "record-recent",
          JSON.stringify({
            label: "Workstation",
            protocol: "vnc",
            target_key: `vnc:work.example:${port}`,
            payload_json: JSON.stringify({ host: "work.example", port, query: `work.example:${port}` }),
          }),
        );
      }
      const connections = await readRecents();
      expect(connections).toHaveLength(3);
      expect(
        connections
          .filter((recent) => recent.protocol === "vnc")
          .map((recent) => recent.port)
          .sort(),
      ).toEqual([5900, 5901]);
      const firstConnection = connections.find((recent) => recent.port === 5900);
      expect(firstConnection).toBeDefined();
      await removeRecent(firstConnection!.key);
      expect((await readRecents()).map((recent) => recent.port)).not.toContain(5900);

      await removeDevice("old-renamed", old.farhopId);
      await clearRecents();
      resetFarhopBackendForTests();

      expect(await readDevices()).toEqual([expect.objectContaining({ nickname: "renamed" })]);
      expect(await readRecents()).toEqual([]);
      expect(storage.get("device:old")).toBe(legacyDevice);
      expect(storage.get("recent:v2:ssh:old.example")).toBe(legacyRecent);
      expect(LocalStorage.allItems).toHaveBeenCalledOnce();
      expect(LocalStorage.removeItem).not.toHaveBeenCalled();
    } finally {
      resetFarhopBackendForTests();
      setFarhopCliRunnerForTests(undefined);
      vi.unstubAllEnvs();
      await rm(dataDir, { recursive: true, force: true });
    }
  },
  15_000,
);
