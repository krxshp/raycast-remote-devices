import { describe, expect, it } from "vitest";
import { findSshConfigHost, parseSshConfig } from "../src/ssh-config-logic";

describe("ssh config parsing", () => {
  it("parses literal hosts, skips wildcards and Match blocks, and applies first-match-wins", () => {
    const content = `
# Global defaults should be ignored
Host *
  User defaultuser
  Port 2200

Host devbox lab-1 *.internal !blocked
  HostName 192.168.1.50 # inline comment
  User alex
  Port 2222
  User ignored-later

Host nas
  HostName="100.64.0.40"
  Port=22

Match host foo
  HostName 10.0.0.99

Host workstation.local
  User sam
`;

    const hosts = parseSshConfig(content);
    expect(hosts).toEqual([
      { alias: "devbox", host: "192.168.1.50", port: 2222, username: "alex" },
      { alias: "lab-1", host: "192.168.1.50", port: 2222, username: "alex" },
      { alias: "nas", host: "100.64.0.40", port: 22 },
      {
        alias: "workstation.local",
        host: "workstation.local",
        username: "sam",
      },
    ]);
  });

  it("finds hosts by alias or resolved hostname case-insensitively", () => {
    const hosts = parseSshConfig(`
Host prod-box
  HostName 100.64.0.10
  User deploy
`);
    expect(findSshConfigHost(hosts, "PROD-BOX")?.host).toBe("100.64.0.10");
    expect(findSshConfigHost(hosts, "100.64.0.10")?.alias).toBe("prod-box");
    expect(findSshConfigHost(hosts, "missing")).toBeUndefined();
  });
});

it("keeps leading underscores and skips aliases that cannot be used as SSH destinations", () => {
  const hosts = parseSshConfig("Host _lab invalid@name\n  HostName lab.example.com");
  expect(hosts).toEqual([{ alias: "_lab", host: "lab.example.com" }]);
});

it("prefers an exact SSH alias over a different entry's hostname", () => {
  const hosts = parseSshConfig(
    "Host alpha\n  HostName work\n  User admin\nHost work\n  HostName workstation.local\n  User dev",
  );
  expect(findSshConfigHost(hosts, "WORK")).toEqual({ alias: "work", host: "workstation.local", username: "dev" });
});
