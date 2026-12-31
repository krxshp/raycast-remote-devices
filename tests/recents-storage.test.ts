import { beforeEach, expect, it, vi } from "vitest";
import { LocalStorage } from "./raycast-api";
import { readRecents } from "../src/recents";

let store: Map<string, string>;

beforeEach(() => {
  store = new Map();
  LocalStorage.getItem.mockImplementation(async (key: string) => store.get(key));
  LocalStorage.setItem.mockImplementation(async (key: string, value: string) => {
    store.set(key, value);
  });
  LocalStorage.removeItem.mockImplementation(async (key: string) => {
    store.delete(key);
  });
  LocalStorage.allItems.mockImplementation(async () => Object.fromEntries(store.entries()));
});

it("rewrites stored recents and removes corrupt keys when history is loaded", async () => {
  store.set(
    "recent:v2:ssh:lab.example",
    JSON.stringify({
      label: "lab",
      protocol: "ssh",
      target: "lab.example",
      host: "lab.example",
      customUrl: "https://user:secret@lab.example/console",
      openedAt: 1,
    }),
  );
  store.set("recent:ssh:bad", "{broken");

  const recents = await readRecents();
  expect(recents).toHaveLength(1);
  expect(store.has("recent:ssh:bad")).toBe(false);
  expect(JSON.parse(store.get("recent:v2:ssh:lab.example") ?? "{}")).toEqual({
    label: "lab",
    protocol: "ssh",
    target: "lab.example",
    host: "lab.example",
    openedAt: 1,
  });
  expect(vi.mocked(LocalStorage.setItem)).toHaveBeenCalled();
});
