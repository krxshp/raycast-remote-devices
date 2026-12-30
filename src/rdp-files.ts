import { readdir, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { parseRdpFileContent } from "./protocols";

export type RdpProfile = {
  name: string;
  filePath: string;
  host?: string;
  port?: number;
  username?: string;
};

function expandHome(input: string): string {
  if (input === "~") return os.homedir();
  if (input.startsWith("~/") || input.startsWith("~\\")) {
    return path.join(os.homedir(), input.slice(2));
  }
  return input;
}

export async function readRdpProfiles(
  folderPreference?: string,
): Promise<RdpProfile[]> {
  const raw = folderPreference?.trim();
  if (!raw) return [];

  const folderPath = expandHome(raw);
  let entries;
  try {
    entries = await readdir(folderPath, { withFileTypes: true });
  } catch {
    return [];
  }

  const profiles: RdpProfile[] = [];
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const ext = path.extname(entry.name).toLowerCase();
    if (ext !== ".rdp" && ext !== ".rdpw") continue;

    const filePath = path.join(folderPath, entry.name);
    const name = path.basename(entry.name, path.extname(entry.name));
    let parsed: { host?: string; port?: number; username?: string } = {};
    try {
      const content = await readFile(filePath, "utf8");
      parsed = parseRdpFileContent(content);
    } catch {
      // Still list the profile even if its contents cannot be parsed.
    }
    profiles.push({ name, filePath, ...parsed });
  }

  return profiles.sort((a, b) => a.name.localeCompare(b.name));
}

export function findRdpProfileByName(
  profiles: RdpProfile[],
  query: string | undefined,
): RdpProfile | undefined {
  const needle = query?.trim().toLowerCase();
  if (!needle) return undefined;
  return profiles.find((profile) => profile.name.toLowerCase() === needle);
}
