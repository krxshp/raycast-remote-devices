import { describe, expect, it } from "vitest";
import {
  collectRecents,
  parseRecentValue,
  recentLimit,
  recentNeedsRewrite,
  recentStorageKey,
  serializeRecentValue,
} from "../src/recents-logic";

describe("recents logic", () => {
  it("parses valid entries including AnyDesk and flags corrupt ones as stale", () => {
    const rdpKey = recentStorageKey("rdp", "100.64.0.10");
    const rdpValue = JSON.stringify({
      label: "workstation",
      protocol: "rdp",
      target: "100.64.0.10",
      host: "100.64.0.10",
      openedAt: 1000,
    });
    const anydeskKey = recentStorageKey("anydesk", "office@ad");
    const anydeskValue = JSON.stringify({
      label: "office",
      protocol: "anydesk",
      target: "office@ad",
      anydeskId: "office@ad",
      openedAt: 2000,
    });

    expect(parseRecentValue(rdpKey, rdpValue)?.label).toBe("workstation");
    expect(parseRecentValue(anydeskKey, anydeskValue)?.anydeskId).toBe("office@ad");
    expect(parseRecentValue("recent:rdp:bad", "{broken")).toBeUndefined();

    const { recents, staleKeys } = collectRecents({
      [rdpKey]: rdpValue,
      [anydeskKey]: anydeskValue,
      "recent:rdp:bad": "{broken",
      "device:keep": "{}",
    });
    expect(recents.map((item) => item.protocol)).toEqual(["anydesk", "rdp"]);
    expect(staleKeys).toEqual(["recent:rdp:bad"]);
  });

  it("sorts newest first and evicts overflow past limit", () => {
    const items: Record<string, string> = {};
    for (let i = 0; i < recentLimit + 2; i++) {
      const target = `100.64.0.${10 + i}`;
      items[recentStorageKey("ssh", target)] = JSON.stringify({
        label: `node-${i}`,
        protocol: "ssh",
        target,
        host: target,
        openedAt: 1000 + i,
      });
    }

    const { recents, staleKeys } = collectRecents(items);
    expect(recents).toHaveLength(recentLimit);
    expect(recents[0].label).toBe(`node-${recentLimit + 1}`);
    expect(staleKeys).toHaveLength(2);
  });
});

it("preserves underscore SSH aliases when reading a recent connection", () => {
  const value = JSON.stringify({ label: "dev_box", protocol: "ssh", host: "dev_box", target: "dev_box", openedAt: 1 });
  expect(parseRecentValue("recent:ssh:dev_box", value)?.host).toBe("dev_box");
});

it("distinguishes case-sensitive URLs, profile paths and usernames while folding hostnames", () => {
  expect(recentStorageKey("url", "https://host/VM/A")).not.toBe(recentStorageKey("url", "https://host/VM/a"));
  expect(recentStorageKey("rdp", "/tmp/A.rdp")).not.toBe(recentStorageKey("rdp", "/tmp/a.rdp"));
  expect(recentStorageKey("ssh", "Alex@host")).not.toBe(recentStorageKey("ssh", "alex@host"));
  expect(recentStorageKey("ssh", "Alex@HOST")).toBe(recentStorageKey("ssh", "Alex@host"));
});

it("rewrites stored SSH recents that still contain unused credentials", () => {
  const value = JSON.stringify({
    label: "lab",
    protocol: "ssh",
    target: "lab.example",
    host: "lab.example",
    customUrl: "https://user:secret@lab.example/console",
    openedAt: 1,
  });
  const parsed = parseRecentValue("recent:v2:ssh:lab.example", value);
  expect(parsed).toBeDefined();
  expect(recentNeedsRewrite(value, parsed!)).toBe(true);
  expect(JSON.parse(serializeRecentValue(parsed!))).toEqual({
    label: "lab",
    protocol: "ssh",
    target: "lab.example",
    host: "lab.example",
    openedAt: 1,
  });
});

it("keeps a RustDesk username when the recent still has a host", () => {
  const value = JSON.stringify({
    label: "desk",
    protocol: "rustdesk",
    target: "123456789",
    host: "desk.example",
    username: "alex",
    rustdeskId: "123456789",
    customUrl: "https://user:secret@desk.example/console",
    openedAt: 1,
  });
  expect(parseRecentValue("recent:v2:rustdesk:123456789", value)).toEqual({
    key: "recent:v2:rustdesk:123456789",
    label: "desk",
    protocol: "rustdesk",
    target: "123456789",
    host: "desk.example",
    username: "alex",
    rustdeskId: "123456789",
    openedAt: 1,
  });
});

it("drops unused credentials when reading an SSH recent", () => {
  const value = JSON.stringify({
    label: "lab",
    protocol: "ssh",
    target: "lab.example",
    host: "lab.example",
    customUrl: "https://user:secret@lab.example/console",
    rustdeskId: "123456789",
    openedAt: 1,
  });
  expect(parseRecentValue("recent:v2:ssh:lab.example", value)).toEqual({
    key: "recent:v2:ssh:lab.example",
    label: "lab",
    protocol: "ssh",
    target: "lab.example",
    host: "lab.example",
    openedAt: 1,
  });
});

it("keeps distinct legacy targets and drops only the older duplicate after reopening", () => {
  const oldKey = "recent:url:https://host/a";
  const upper = "https://host/A";
  const lower = "https://host/a";
  const entry = (target: string, openedAt: number) =>
    JSON.stringify({ label: target, target, customUrl: target, protocol: "url", openedAt });
  const items = { [oldKey]: entry(upper, 1), [recentStorageKey("url", lower)]: entry(lower, 2) };
  expect(collectRecents(items).recents.map((item) => item.target)).toEqual([lower, upper]);
  const after = collectRecents({ ...items, [recentStorageKey("url", upper)]: entry(upper, 3) });
  expect(after.recents.map((item) => item.target)).toEqual([upper, lower]);
  expect(after.staleKeys).toEqual([oldKey]);
});
