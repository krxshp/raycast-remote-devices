import { ensureFarhopBackend } from "./farhop-backend";
import { readFarhopJson } from "./farhop-cli";
import { mapFarhopRecents } from "./farhop-map";
import { RecentConnection } from "./recents-logic";

export type { RecentConnection };

export async function readRecents(): Promise<RecentConnection[]> {
  await ensureFarhopBackend();
  const recents = await readFarhopJson<unknown>("list-recents");
  if (!Array.isArray(recents)) throw new Error("Farhop returned an invalid Recents list.");
  return mapFarhopRecents(recents);
}

export async function removeRecent(key: string): Promise<void> {
  await ensureFarhopBackend();
  await readFarhopJson("remove-recent", JSON.stringify({ recent_id: key }));
}

export async function clearRecents(): Promise<void> {
  await ensureFarhopBackend();
  await readFarhopJson("clear-recents", "{}");
}
