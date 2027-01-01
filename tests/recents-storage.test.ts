import { expect, it } from "vitest";
import { readRecents } from "../src/recents";
import { mockFarhop } from "./farhop-fixture";
import { LocalStorage } from "./raycast-api";

it("migrates usable recents without copying unrelated fields or changing the backup", async () => {
  const key = "recent:v2:ssh:lab.example";
  const legacy = JSON.stringify({
    label: "lab",
    protocol: "ssh",
    target: "lab.example",
    host: "lab.example",
    customUrl: "https://lab.example/console",
    openedAt: 1,
  });
  const farhop = mockFarhop();
  LocalStorage.allItems.mockResolvedValue({ [key]: legacy, "recent:ssh:bad": "{broken", unrelated: "other" });

  await readRecents();

  const [[dump]] = farhop.importRaycast.mock.calls;
  expect(Object.keys(dump)).toEqual([key]);
  expect(JSON.parse(dump[key])).toEqual({
    label: "lab",
    protocol: "ssh",
    target: "lab.example",
    host: "lab.example",
    openedAt: 1,
  });
  expect(LocalStorage.removeItem).not.toHaveBeenCalled();
  expect(LocalStorage.setItem).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("farhop-import-v1"), true);
});
