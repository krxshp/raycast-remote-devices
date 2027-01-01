import { ensureFarhopBackend } from "./farhop-backend";
import { readFarhopJson } from "./farhop-cli";
import { mapFarhopRecents, toFarhopRecentInput } from "./farhop-map";
import { RemoteProtocol } from "./protocols";
import { RecentConnection } from "./recents-logic";

export type { RecentConnection };

export async function readRecents(): Promise<RecentConnection[]> {
  await ensureFarhopBackend();
  const recents = await readFarhopJson<unknown>("list-recents");
  if (!Array.isArray(recents)) throw new Error("Farhop returned an invalid Recents list.");
  return mapFarhopRecents(recents);
}

export async function recordRecent(entry: {
  label: string;
  protocol: RemoteProtocol;
  target: string;
  host?: string;
  port?: number;
  username?: string;
  rdpFile?: string;
  rustdeskId?: string;
  anydeskId?: string;
  customUrl?: string;
}): Promise<void> {
  await ensureFarhopBackend();
  await readFarhopJson("record-recent", JSON.stringify(toFarhopRecentInput(entry)));
}

export async function removeRecent(key: string): Promise<void> {
  await ensureFarhopBackend();
  await readFarhopJson("remove-recent", JSON.stringify({ recent_id: key }));
}

export async function clearRecents(): Promise<void> {
  await ensureFarhopBackend();
  await readFarhopJson("clear-recents", "{}");
}
