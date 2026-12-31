import { describe, expect, it } from "vitest";
import {
  buildAnyDeskUrl,
  buildRdpFileContent,
  buildRustDeskUrl,
  buildSshCommand,
  buildSshUrl,
  buildVncUrl,
  detectDirectQuery,
  isValidHost,
  normalizeAnyDeskTarget,
  normalizeCustomUrl,
  normalizePort,
  normalizeProtocol,
  normalizeRustDeskTarget,
  normalizeUsername,
  parseRdpFileContent,
  splitHostAndPort,
} from "../src/protocols";

describe("protocol and field validation", () => {
  it("normalizes protocol aliases", () => {
    expect(normalizeProtocol("windows")).toBe("rdp");
    expect(normalizeProtocol("mstsc")).toBe("rdp");
    expect(normalizeProtocol("RD")).toBe("rustdesk");
    expect(normalizeProtocol("AD")).toBe("anydesk");
    expect(normalizeProtocol("anydesk")).toBe("anydesk");
    expect(normalizeProtocol("screen")).toBe("vnc");
    expect(normalizeProtocol("ssh")).toBe("ssh");
    expect(normalizeProtocol("custom")).toBe("url");
    expect(normalizeProtocol("ftp")).toBeUndefined();
  });

  it("validates IPv4, IPv6, and hostnames with optional ports", () => {
    expect(isValidHost("100.64.0.10")).toBe(true);
    expect(isValidHost("100.64.0.10:3390")).toBe(true);
    expect(isValidHost("workstation.local")).toBe(true);
    expect(isValidHost("fd7a:115c:a1e0::1")).toBe(true);
    expect(splitHostAndPort("[fd7a:115c:a1e0::1]:2222")).toEqual({
      host: "fd7a:115c:a1e0::1",
      port: 2222,
    });
    expect(isValidHost("999.0.0.1")).toBe(false);
    expect(isValidHost("host name")).toBe(false);
    expect(isValidHost("host\nname")).toBe(false);
    expect(isValidHost("-flag")).toBe(false);
    expect(isValidHost("host:70000")).toBe(false);
  });

  it("normalizes ports, usernames, RustDesk, AnyDesk, and custom URLs", () => {
    expect(normalizePort("22")).toBe(22);
    expect(normalizePort(65535)).toBe(65535);
    expect(normalizePort(0)).toBeUndefined();
    expect(normalizePort("65536")).toBeUndefined();

    expect(normalizeUsername(" alex ")).toBe("alex");
    expect(normalizeUsername("alex\nadmin")).toBeUndefined();

    expect(normalizeRustDeskTarget("123 456 789")).toBe("123456789");
    expect(normalizeRustDeskTarget("100.64.0.10")).toBe("100.64.0.10");
    expect(normalizeRustDeskTarget("bad id")).toBeUndefined();

    expect(normalizeAnyDeskTarget("123 456 789")).toBe("123456789");
    expect(normalizeAnyDeskTarget("office@ad")).toBe("office@ad");
    expect(normalizeAnyDeskTarget("12")).toBeUndefined();
    expect(normalizeAnyDeskTarget("bad alias@ad")).toBeUndefined();

    expect(normalizeCustomUrl("parsec://peer/123")).toBe("parsec://peer/123");
    expect(normalizeCustomUrl("moonlight://192.168.1.50")).toBe("moonlight://192.168.1.50");
    expect(normalizeCustomUrl("javascript:alert(1)")).toBeUndefined();
    expect(normalizeCustomUrl("data:text/html,hi")).toBeUndefined();
    expect(normalizeCustomUrl("file:///etc/passwd")).toBeUndefined();
    expect(normalizeCustomUrl("vbscript:msgbox(1)")).toBeUndefined();
  });
});

describe("builders and parsers", () => {
  it("builds RustDesk, AnyDesk, SSH, and VNC links", () => {
    expect(buildRustDeskUrl("123 456 789")).toBe("rustdesk://connection/new/123456789");
    expect(buildRustDeskUrl("100.64.0.10", "direct")).toBe("rustdesk://100.64.0.10");
    expect(buildAnyDeskUrl("123 456 789")).toBe("anydesk:123456789");
    expect(buildAnyDeskUrl("office@ad")).toBe("anydesk:office@ad");
    expect(buildSshUrl("workstation.local", { username: "alex", port: 2222 })).toBe(
      "ssh://alex@workstation.local:2222",
    );
    expect(buildSshUrl("dev_box", { username: "alex", port: 2222 })).toBe("ssh://alex@dev_box:2222");
    expect(buildSshCommand("dev_box", { username: "alex" })).toBe("ssh alex@dev_box");
    expect(buildSshUrl("fd7a:115c:a1e0::1", { port: 22 })).toBe("ssh://[fd7a:115c:a1e0::1]:22");
    expect(buildSshCommand("100.64.0.10", { username: "alex", port: 2222 })).toBe("ssh -p 2222 alex@100.64.0.10");
    expect(buildVncUrl("100.64.0.11", { username: "alex" })).toBe("vnc://alex@100.64.0.11");
  });

  it("builds CRLF .rdp profiles and rejects newline injection", () => {
    const content = buildRdpFileContent({
      host: "100.64.0.10",
      port: 3390,
      username: "alex",
    });
    expect(content).toContain("full address:s:100.64.0.10:3390\r\n");
    expect(content).toContain("username:s:alex\r\n");
    expect(content).toContain("prompt for credentials:i:1\r\n");
    expect(content).toContain("audiomode:i:0\r\n");
    expect(content).toContain("redirectclipboard:i:1\r\n");

    expect(() => buildRdpFileContent({ host: "100.64.0.10\r\nfull address:s:evil" })).toThrow();
    expect(() => buildRdpFileContent({ host: "100.64.0.10", username: "alex\nevil" })).toThrow();
  });

  it("parses .rdp profile content including bracketed IPv6", () => {
    expect(parseRdpFileContent("full address:s:100.64.0.10:3390\r\nusername:s:alex\r\n")).toEqual({
      host: "100.64.0.10",
      port: 3390,
      username: "alex",
    });

    expect(parseRdpFileContent("FULL ADDRESS:S:[fd7a:115c:a1e0::1]:3389\n")).toEqual({
      host: "fd7a:115c:a1e0::1",
      port: 3389,
    });

    expect(parseRdpFileContent("full address:s:10.0.0.8\r\nserver port:i:3390\r\nusername:s:alex\r\n")).toEqual({
      host: "10.0.0.8",
      port: 3390,
      username: "alex",
    });

    expect(parseRdpFileContent("server port:i:3390\r\nfull address:s:10.0.0.8:3391\r\n")).toEqual({
      host: "10.0.0.8",
      port: 3391,
    });
  });

  it("detects explicit URLs, user@host, and protocol-overridden bare targets", () => {
    expect(detectDirectQuery("rustdesk://connection/new/123456789")).toEqual({
      label: "123456789",
      protocol: "rustdesk",
      rustdeskId: "123456789",
      host: undefined,
    });
    expect(detectDirectQuery("anydesk:123456789")).toEqual({
      label: "123456789",
      protocol: "anydesk",
      anydeskId: "123456789",
    });
    expect(detectDirectQuery("anydesk:office@ad")).toEqual({
      label: "office@ad",
      protocol: "anydesk",
      anydeskId: "office@ad",
    });
    expect(detectDirectQuery("ssh://alex@100.64.0.10:2222")).toEqual({
      label: "alex@100.64.0.10",
      protocol: "ssh",
      username: "alex",
      host: "100.64.0.10",
      port: 2222,
    });
    expect(detectDirectQuery("vnc://100.64.0.11")).toEqual({
      label: "100.64.0.11",
      protocol: "vnc",
      host: "100.64.0.11",
    });
    expect(detectDirectQuery("parsec://peer/abc")).toEqual({
      label: "parsec://peer/abc",
      protocol: "url",
      customUrl: "parsec://peer/abc",
    });
    expect(detectDirectQuery("sftp://alex@server")).toEqual({
      label: "sftp://alex@server",
      protocol: "url",
      customUrl: "sftp://alex@server",
    });
    expect(detectDirectQuery("alex@workstation.local")).toEqual({
      label: "alex@workstation.local",
      protocol: "ssh",
      username: "alex",
      host: "workstation.local",
    });
    expect(detectDirectQuery("100.64.0.10")).toBeUndefined();
    expect(detectDirectQuery("100.64.0.10", "rdp")).toEqual({
      label: "100.64.0.10",
      protocol: "rdp",
      host: "100.64.0.10",
    });
    expect(detectDirectQuery("123 456 789", "rustdesk")).toEqual({
      label: "123456789",
      protocol: "rustdesk",
      rustdeskId: "123456789",
      host: undefined,
    });
    expect(detectDirectQuery("office@ad", "anydesk")).toEqual({
      label: "office@ad",
      protocol: "anydesk",
      anydeskId: "office@ad",
    });
    expect(detectDirectQuery("javascript:alert(1)")).toBeUndefined();
    expect(detectDirectQuery("workstation.local:3390")).toBeUndefined();
    expect(detectDirectQuery("workstation.local:3390", "rdp")).toEqual({
      label: "workstation.local",
      protocol: "rdp",
      host: "workstation.local",
      port: 3390,
    });
    expect(detectDirectQuery("workstation.local:22", "ssh")).toEqual({
      label: "workstation.local",
      protocol: "ssh",
      host: "workstation.local",
      port: 22,
    });
    expect(detectDirectQuery("ssh://alex@server", "url")).toEqual({
      label: "ssh://alex@server",
      protocol: "url",
      customUrl: "ssh://alex@server",
    });
    expect(detectDirectQuery("anydesk:123456789", "url")).toEqual({
      label: "anydesk:123456789",
      protocol: "url",
      customUrl: "anydesk:123456789",
    });
  });
});

it.each(["alex admin", "-alex", "domain\\alex", "alex&admin", "alex%admin"])(
  "omits a copied SSH command for username %s",
  (username) => {
    expect(buildSshCommand("lab.example", { username })).toBeUndefined();
    expect(buildSshUrl("lab.example", { username })).toBe(`ssh://${encodeURIComponent(username)}@lab.example`);
  },
);
