import { readFarhopJson } from "./farhop-cli";

export type RdpProfile = {
  name: string;
  filePath: string;
  host?: string;
  port?: number;
  username?: string;
};

export async function readRdpProfiles(folderPreference?: string): Promise<RdpProfile[]> {
  const folder = folderPreference?.trim();
  if (!folder) return [];
  const profiles = await readFarhopJson<(Omit<RdpProfile, "filePath"> & { file_path: string })[]>(
    "list-rdp-profiles",
    JSON.stringify({ folder }),
  );
  return profiles.map(({ file_path, ...profile }) => ({ ...profile, filePath: file_path }));
}
