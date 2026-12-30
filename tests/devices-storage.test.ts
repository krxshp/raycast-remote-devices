import { beforeEach, describe, expect, it } from "vitest";
import { LocalStorage } from "./raycast-api";
import {
  readDevices,
  removeDevice,
  setDevicePinned,
  upsertDevice,
} from "../src/devices";

let store: Map<string, string | number | boolean>;

beforeEach(() => {
  store = new Map();
  LocalStorage.getItem.mockImplementation(async (key: string) =>
    store.get(key),
  );
  LocalStorage.setItem.mockImplementation(
    async (key: string, value: string | number | boolean) => {
      store.set(key, value);
    },
  );
  LocalStorage.removeItem.mockImplementation(async (key: string) => {
    store.delete(key);
  });
  LocalStorage.allItems.mockImplementation(async () =>
    Object.fromEntries(store.entries()),
  );
});

describe("device storage", () => {
  it("adds, pins, renames, and removes multi-protocol devices", async () => {
    await upsertDevice({
      nickname: "Workstation",
      protocol: "rdp",
      host: "100.64.0.10",
      username: "alex",
      rustdeskId: "123 456 789",
      anydeskId: "office@ad",
      tag: "Work",
    });
    expect((await readDevices())[0]).toMatchObject({
      nickname: "workstation",
      rustdeskId: "123456789",
      anydeskId: "office@ad",
    });

    await setDevicePinned("workstation", true);
    expect((await readDevices())[0].pinned).toBe(true);

    await upsertDevice({
      nickname: "Main PC",
      previousNickname: "workstation",
      protocol: "rdp",
      host: "100.64.0.10",
      username: "alex",
      rustdeskId: "123456789",
      anydeskId: "office@ad",
    });
    const list = await readDevices();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      nickname: "main pc",
      pinned: true,
      tag: "Work",
    });

    await removeDevice("MAIN PC");
    expect(await readDevices()).toEqual([]);
  });

  it("rejects duplicate nicknames and missing targets", async () => {
    await upsertDevice({
      nickname: "one",
      protocol: "ssh",
      host: "100.64.0.10",
    });
    await upsertDevice({
      nickname: "two",
      protocol: "anydesk",
      anydeskId: "987654321",
    });

    await expect(
      upsertDevice({
        nickname: "two",
        previousNickname: "one",
        protocol: "ssh",
        host: "100.64.0.10",
      }),
    ).rejects.toThrow("already in use");

    await expect(
      upsertDevice({
        nickname: "empty",
        protocol: "anydesk",
      }),
    ).rejects.toThrow("Provide a valid");
  });
});
