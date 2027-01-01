import { LocalStorage } from "@raycast/api";
import { collectDevices, devicePrefix, serializeDeviceValue } from "./devices-logic";
import { pingFarhopCli, readFarhopJson } from "./farhop-cli";
import { collectRecents, serializeRecentValue } from "./recents-logic";

let initialization: Promise<void> | undefined;

export function resetFarhopBackendForTests(): void {
  initialization = undefined;
}

async function initializeFarhop(): Promise<void> {
  if (!(await pingFarhopCli())) {
    throw new Error(
      "Farhop CLI is unavailable. Install farhop-cli and set Farhop CLI Path in the extension preferences.",
    );
  }

  const dataDir = process.env.FARHOP_DATA_DIR?.trim();
  const marker = dataDir ? `farhop-import-v1:${dataDir}` : "farhop-import-v1";
  if ((await LocalStorage.getItem(marker)) === true) return;

  const items = (await LocalStorage.allItems()) ?? {};
  const dump = Object.fromEntries([
    ...collectDevices(items).map((device) => [devicePrefix + device.nickname, serializeDeviceValue(device)]),
    ...collectRecents(items).recents.map((recent) => [recent.key, serializeRecentValue(recent)]),
  ]);
  const summary = await readFarhopJson<{ ok?: unknown }>("import-raycast", JSON.stringify(dump));
  if (summary?.ok !== true) {
    throw new Error("Farhop import did not complete.");
  }
  await LocalStorage.setItem(marker, true);
}

export async function ensureFarhopBackend(): Promise<void> {
  initialization ??= initializeFarhop().catch((error: unknown) => {
    initialization = undefined;
    throw error;
  });
  await initialization;
}
