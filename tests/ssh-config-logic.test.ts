import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { flattenSshConfig } from "../src/ssh-config";
import { findSshConfigHost, parseSshConfig } from "../src/ssh-config-logic";

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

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

it("accepts IPv6 HostName values with or without brackets", () => {
  expect(parseSshConfig("Host v6\n  HostName fd12:3456:789a:1::1\n")).toEqual([
    { alias: "v6", host: "fd12:3456:789a:1::1" },
  ]);
  expect(parseSshConfig("Host v6b\n  HostName [fd12:3456:789a:1::1]\n")).toEqual([
    { alias: "v6b", host: "fd12:3456:789a:1::1" },
  ]);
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

it("reads hosts from included SSH config files and skips a missing include", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "rd-ssh-"));
  tempDirs.push(dir);
  const included = path.join(dir, "extra.conf");
  const nestedDir = path.join(dir, "config.d");
  await mkdir(nestedDir);
  const nested = path.join(nestedDir, "lab.conf");
  const root = path.join(dir, "config");
  await writeFile(included, "Host included-box\n  HostName 10.0.0.8\n  User sam\n");
  await writeFile(nested, "Host glob-box\n  HostName 10.0.0.9\n");
  await writeFile(
    root,
    [
      `Include ${included}`,
      `Include ${path.join(nestedDir, "*.conf")}`,
      "Include missing.conf",
      "Host root-box",
      "  HostName 10.0.0.7",
      "",
    ].join("\n"),
  );

  const hosts = parseSshConfig(await flattenSshConfig(root));
  expect(hosts).toEqual([
    { alias: "glob-box", host: "10.0.0.9" },
    { alias: "included-box", host: "10.0.0.8", username: "sam" },
    { alias: "root-box", host: "10.0.0.7" },
  ]);
});

it("reads SSH Include globs that use wildcards in directory names", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "rd-ssh-dirglob-"));
  tempDirs.push(dir);
  const nestedDir = path.join(dir, "team-a");
  await mkdir(nestedDir);
  await writeFile(path.join(nestedDir, "ssh.conf"), "Host team-box\n  HostName 10.0.0.11\n");
  const root = path.join(dir, "config");
  await writeFile(root, `Include ${path.join(dir, "*", "ssh.conf")}\n`);

  const hosts = parseSshConfig(await flattenSshConfig(root));
  expect(hosts).toEqual([{ alias: "team-box", host: "10.0.0.11" }]);
});

it("does not loop forever when an Include points at a symlink of the same file", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "rd-ssh-link-"));
  tempDirs.push(dir);
  const root = path.join(dir, "config");
  const link = path.join(dir, "config.link");
  await writeFile(root, `Include ${link}\nHost root-box\n  HostName 10.0.0.7\n`);
  await symlink(root, link);

  const hosts = parseSshConfig(await flattenSshConfig(root));
  expect(hosts).toEqual([{ alias: "root-box", host: "10.0.0.7" }]);
});

it("does not loop forever on cyclic SSH config includes", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "rd-ssh-cycle-"));
  tempDirs.push(dir);
  const first = path.join(dir, "config");
  const second = path.join(dir, "other.conf");
  await writeFile(first, `Include ${second}\nHost first-box\n  HostName 10.0.0.1\n`);
  await writeFile(second, `Include ${first}\nHost second-box\n  HostName 10.0.0.2\n`);

  const hosts = parseSshConfig(await flattenSshConfig(first));
  expect(hosts.map((entry) => entry.alias).sort()).toEqual(["first-box", "second-box"]);
});
