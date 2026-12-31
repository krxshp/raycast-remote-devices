import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, expect, it } from "vitest";
import { readRdpProfiles } from "../src/rdp-files";

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

it("lists a symlinked .rdp profile and skips a symlink to a directory", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "rd-rdp-"));
  tempDirs.push(dir);
  const realPath = path.join(dir, "real.rdp");
  const linkPath = path.join(dir, "linked.rdp");
  const folderLink = path.join(dir, "folder-link.rdp");
  await writeFile(realPath, "full address:s:100.64.0.10\r\n", "utf8");
  await symlink(realPath, linkPath);
  await mkdir(path.join(dir, "folder-target"));
  await symlink(path.join(dir, "folder-target"), folderLink);

  const profiles = await readRdpProfiles(dir);
  expect(profiles.map((profile) => profile.name).sort()).toEqual(["linked", "real"]);
  expect(profiles.find((profile) => profile.name === "linked")?.host).toBe("100.64.0.10");
});
