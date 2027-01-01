import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { readFarhopJson, setFarhopCliRunnerForTests } from "../src/farhop-cli";
import { readRdpProfiles } from "../src/rdp-files";
import { readSshConfigHosts } from "../src/ssh-config";

const cli = process.env.REMOTE_DEVICES_TEST_FARHOP_CLI;

type Plan = {
  kind: string;
  uri?: string;
  app?: string;
  path?: string;
  args?: string[];
  generated_rdp_file?: string;
};

describe.skipIf(!cli)("real Farhop CLI discovery and launch planning", () => {
  let root: string;
  let profiles: string;
  let rdpFile: string;

  beforeAll(async () => {
    root = await mkdtemp(path.join(tmpdir(), "remote-devices-plans-"));
    vi.stubEnv("FARHOP_CLI", cli);
    vi.stubEnv("FARHOP_DATA_DIR", path.join(root, "farhop"));
    vi.stubEnv(process.platform === "win32" ? "USERPROFILE" : "HOME", root);
    setFarhopCliRunnerForTests(undefined);

    const sshDir = path.join(root, ".ssh");
    await mkdir(path.join(sshDir, "config.d", "work"), { recursive: true });
    await writeFile(path.join(sshDir, "config"), "Include config.d/*/*.conf\nHost *\n Port 2000\n");
    await writeFile(
      path.join(sshDir, "config.d", "work", "lab.conf"),
      "Host work dev_box\n HostName workstation.example\n Port 2222\n User alex\n",
    );
    profiles = path.join(root, "profiles");
    await mkdir(profiles);
    rdpFile = path.join(profiles, "Office.rdpw");
    await writeFile(
      rdpFile,
      Buffer.from("\uFEFFfull address:s:office.example\r\nserver port:i:3390\r\nusername:s:alex\r\n", "utf16le"),
    );
    await mkdir(path.join(profiles, "invalid.rdp"));

    await readFarhopJson(
      "upsert-device",
      JSON.stringify({
        id: "farhop-device-test",
        nickname: "saved computer",
        display_name: "Saved Computer",
        default_protocol: "ssh",
        endpoints: [
          { protocol: "ssh", host: "saved.example", is_primary: true },
          { protocol: "rdp", host: "separate.example", port: 3392 },
        ],
      }),
    );
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
    setFarhopCliRunnerForTests(undefined);
    if (root) await rm(root, { recursive: true, force: true });
  });

  async function plan(selection: Record<string, unknown>, options: Record<string, unknown> = {}): Promise<Plan> {
    const result = await readFarhopJson<{ plan: Plan }>(
      "plan-connection",
      JSON.stringify({ ...selection, rdp_folder: profiles, ...options }),
    );
    return result.plan;
  }

  function query(query: string, protocol?: string, options?: Record<string, unknown>) {
    return plan({ source: "query", query, protocol }, options);
  }

  function uri(plan: Plan): string | undefined {
    return plan.uri ?? plan.args?.find((arg) => /^(?:ssh|vnc|rustdesk):\/\//i.test(arg));
  }

  function rdpPath(plan: Plan): string {
    const file = plan.path ?? plan.generated_rdp_file ?? plan.args?.find((arg) => /\.rdpw?$/i.test(arg));
    if (!file) throw new Error("The plan did not contain an RDP profile.");
    return file;
  }

  it("lists SSH includes and UTF-16 profiles through the actual UI adapters", async () => {
    expect(await readSshConfigHosts()).toEqual(
      expect.arrayContaining([{ alias: "dev_box", host: "workstation.example", port: 2222, username: "alex" }]),
    );
    expect(await readRdpProfiles(profiles)).toEqual([
      { name: "Office", filePath: rdpFile, host: "office.example", port: 3390, username: "alex" },
    ]);
  });

  it("opens an existing RDP profile and rejects missing files and directories", async () => {
    expect(rdpPath(await query("OFFICE"))).toBe(rdpFile);
    for (const file of ["invalid.rdp", "missing.rdp"]) {
      await expect(
        plan({
          source: "target",
          target: {
            label: "bad profile",
            protocol: "rdp",
            rdp_file: path.join(profiles, file),
            host: "fallback.example",
          },
        }),
      ).rejects.toThrow(/Profile not found/);
    }
  });

  it.skipIf(process.platform === "win32")(
    "opens profiles through symlinks without opening symlinked directories",
    async () => {
      const link = path.join(profiles, "link.rdp");
      await symlink(rdpFile, link);
      const directoryLink = path.join(profiles, "directory.rdp");
      await symlink(path.join(profiles, "invalid.rdp"), directoryLink);
      try {
        expect(rdpPath(await query("link"))).toBe(link);
        expect((await readRdpProfiles(profiles)).map((profile) => profile.name)).not.toContain("directory");
      } finally {
        await rm(link);
        await rm(directoryLink);
      }
    },
  );

  it("loads the canonical Farhop device and chooses its requested endpoint", async () => {
    const byName = await query(" saved  computer ", "rdp");
    const byId = await plan({ source: "device", device_id: "farhop-device-test", protocol: "rdp" });
    for (const connection of [byName, byId]) {
      expect(await readFile(rdpPath(connection), "utf8")).toContain("full address:s:separate.example:3392");
    }
  });

  it("retains explicit override ports and never carries the SSH config port into RDP", async () => {
    const first = await query("ssh://dev_box:3390", "rdp");
    const second = await query("work:3391", "rdp");
    const defaultPort = await query("work", "rdp");
    expect(rdpPath(first)).not.toBe(rdpPath(second));
    expect(await readFile(rdpPath(first), "utf8")).toContain("full address:s:workstation.example:3390");
    expect(await readFile(rdpPath(second), "utf8")).toContain("full address:s:workstation.example:3391");
    expect(await readFile(rdpPath(defaultPort), "utf8")).not.toContain(":2222");
    expect(uri(await query("ssh://alex@dev_box:5901", "vnc"))).toBe("vnc://alex@workstation.example:5901");
    expect(uri(await query("ssh://work:21119", "rustdesk"))).toBe(
      "rustdesk://connection/new/workstation.example:21119",
    );
  });

  it("keeps explicit RustDesk Port and supports the direct URI style", async () => {
    const launch = await plan(
      {
        source: "target",
        target: { label: "Desk", protocol: "rustdesk", rustdesk_id: "desk.example:21118", port: 21119 },
      },
      { rustdesk_uri_style: "direct" },
    );
    expect(uri(launch)).toBe("rustdesk://desk.example:21119");
  });

  it("keeps direct connections available if the optional RDP folder is unreadable", async () => {
    const missing = path.join(root, "missing");
    expect(uri(await query("vnc://lab.example", undefined, { rdp_folder: missing }))).toBe("vnc://lab.example");
    await expect(query("unmatched", undefined, { rdp_folder: missing })).rejects.toThrow(/Could not read .rdp folder/);
  });

  it("does not read SSH aliases when the source is disabled", async () => {
    await expect(query("work", undefined, { include_ssh_config: false })).rejects.toThrow(/Device not found/);
    expect(uri(await query("ssh://alex@work", "vnc", { include_ssh_config: false }))).toBe("vnc://alex@work");
  });

  it.each(["tel:15551234567", "TEL:1234", "tel:+15551234567", "sms:15551234567", "sftp://alex@example.test"])(
    "hands off %s unchanged",
    async (link) => {
      expect((await query(link)).uri).toBe(link);
    },
  );

  it.each(["ssh://work:0", "vnc://work:0", "work:65536", "work:0", "work:999999"])(
    "rejects invalid port in %s",
    async (address) => {
      await expect(query(address)).rejects.toThrow(/Device not found/);
    },
  );

  it("builds copyable SSH commands in Farhop", async () => {
    expect(await readFarhopJson("ssh-command", JSON.stringify({ host: "work", port: 2222, username: "alex" }))).toBe(
      "ssh -p 2222 alex@work",
    );
  });

  it("replays an RDP profile from Farhop history without forgetting the file", async () => {
    const recent = await readFarhopJson<{ id: string }>(
      "record-recent",
      JSON.stringify({
        label: "Office",
        protocol: "rdp",
        target_key: "rdp:office.example",
        payload_json: JSON.stringify({ host: "office.example", rdp_file: rdpFile }),
      }),
    );
    expect(rdpPath(await plan({ source: "recent", recent_id: recent.id }))).toBe(rdpFile);
    await readFarhopJson("clear-recents", "{}");
  });

  it("leaves Recents alone when only planning connections", async () => {
    expect(await readFarhopJson("list-recents")).toEqual([]);
  });
});
