import { describe, expect, it } from "vitest";
import {
  collectDevices,
  deviceSearchHaystack,
  deviceAddress,
  deviceSummary,
  findDeviceByNickname,
  isRdpProfilePath,
  normalizeNickname,
  normalizeRdpFilePath,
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

it("shows the effective port for IPv6 and host fields with an inline port", () => {
  expect(deviceSummary({ protocol: "vnc", host: "2001:db8::1", port: 5901, pinned: false })).toBe("[2001:db8::1]:5901");
  expect(deviceSummary({ protocol: "ssh", host: "lab:22", port: 2222, pinned: false })).toBe("lab:2222");
});

it("copies the selected protocol's destination on a device with multiple connection methods", () => {
  const device = {
    host: "lab.example",
    port: 5901,
    anydeskId: "office@ad",
    rustdeskId: "123456789",
    pinned: false,
    customUrl: "https://lab.example/manage",
    rdpFile: "/profiles/lab.rdp",
  };
  expect(deviceAddress({ ...device, protocol: "anydesk" })).toBe("office@ad");
  expect(deviceAddress({ ...device, protocol: "rustdesk" })).toBe("123456789");
  expect(deviceAddress({ ...device, protocol: "rdp" })).toBe(device.rdpFile);
  expect(deviceAddress({ ...device, protocol: "url" })).toBe(device.customUrl);
  expect(deviceAddress({ ...device, protocol: "vnc" })).toBe("lab.example:5901");
});

it("accepts only .rdp and .rdpw profile paths", () => {
  expect(isRdpProfilePath("/profiles/lab.rdp")).toBe(true);
  expect(isRdpProfilePath("/profiles/cloud.RDPW")).toBe(true);
  expect(normalizeRdpFilePath(" /profiles/lab.rdp ")).toBe("/profiles/lab.rdp");
  expect(normalizeRdpFilePath("/usr/bin/open")).toBeUndefined();
  expect(normalizeRdpFilePath("/profiles/lab.rdp.txt")).toBeUndefined();
  expect(
    parseDeviceValue(
      JSON.stringify({ protocol: "rdp", rdpFile: "/tmp/payload.sh", host: "100.64.0.10", pinned: false }),
    ),
  ).toEqual({
    protocol: "rdp",
    host: "100.64.0.10",
    pinned: false,
  });
});
