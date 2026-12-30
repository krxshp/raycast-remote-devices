import { describe, expect, it } from "vitest";
import {
  collectDevices,
  deviceSearchHaystack,
  deviceSummary,
  findDeviceByNickname,
  normalizeNickname,
  parseDeviceValue,
  serializeDeviceValue,
} from "../src/devices-logic";

describe("devices logic", () => {
  it("normalizes nicknames and validates single and multi-protocol records", () => {
    expect(normalizeNickname("  Work   PC ")).toBe("work pc");
    expect(normalizeNickname("bad/name")).toBeUndefined();

    const raw = serializeDeviceValue({
      protocol: "rdp",
      host: "100.64.0.10",
      port: 3390,
      username: "alex",
      rustdeskId: "123 456 789",
      anydeskId: "office@ad",
      pinned: true,
      tag: "  Office  ",
    });
    expect(parseDeviceValue(raw)).toEqual({
      protocol: "rdp",
      host: "100.64.0.10",
      port: 3390,
      username: "alex",
      rustdeskId: "123456789",
      anydeskId: "office@ad",
      pinned: true,
      tag: "Office",
    });

    expect(parseDeviceValue(JSON.stringify({ protocol: "ssh", pinned: false }))).toBeUndefined();
    expect(parseDeviceValue(JSON.stringify({ protocol: "ssh", host: "dev_box", pinned: false }))).toEqual({
      protocol: "ssh",
      host: "dev_box",
      pinned: false,
    });
    expect(parseDeviceValue(JSON.stringify({ protocol: "rdp", host: "dev_box", pinned: false }))).toBeUndefined();
    expect(parseDeviceValue(JSON.stringify({ protocol: "anydesk", pinned: false }))).toBeUndefined();
    expect(
      parseDeviceValue(
        JSON.stringify({
          protocol: "url",
          customUrl: "javascript:alert(1)",
          pinned: false,
        }),
      ),
    ).toBeUndefined();
  });

  it("collects, sorts pinned first, summarizes, and searches", () => {
    const devices = collectDevices({
      "device:zeta": serializeDeviceValue({
        protocol: "rustdesk",
        rustdeskId: "123456789",
        pinned: false,
      }),
      "device:beta": serializeDeviceValue({
        protocol: "anydesk",
        anydeskId: "office@ad",
        pinned: false,
      }),
      "device:alpha": serializeDeviceValue({
        protocol: "rdp",
        host: "100.64.0.10",
        username: "alex",
        pinned: true,
        tag: "Work",
      }),
      "device:broken": "{not json",
      "recent:rdp:100.64.0.10": "{}",
    });

    expect(devices.map((d) => d.nickname)).toEqual(["alpha", "beta", "zeta"]);
    expect(deviceSummary(devices[0])).toBe("alex@100.64.0.10");
    expect(deviceSummary(devices[1])).toBe("office@ad");
    expect(deviceSummary(devices[2])).toBe("123456789");
    expect(deviceSearchHaystack(devices[0])).toContain("Work");
    expect(deviceSearchHaystack(devices[1])).toContain("office@ad");
    expect(findDeviceByNickname(devices, "ALPHA")?.host).toBe("100.64.0.10");
  });
});
