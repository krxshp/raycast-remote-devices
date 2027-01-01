import {
  hasValidPrimaryTarget,
  normalizeNickname,
  normalizeRdpFilePath,
  normalizeTag,
  SavedDevice,
  SavedDeviceRecord,
} from "./devices-logic";
import { ensureFarhopBackend } from "./farhop-backend";
import { readFarhopJson } from "./farhop-cli";
import { FarhopDevice, farhopDeviceId, findFarhopDevice, mapFarhopDevices, toFarhopDeviceInput } from "./farhop-map";
import {
  normalizeAnyDeskTarget,
  normalizeCustomUrl,
  normalizeHost,
  normalizePort,
  normalizeRustDeskTarget,
  normalizeSshDestination,
  normalizeUsername,
  RemoteProtocol,
} from "./protocols";

export type { SavedDevice };
export {
  deviceAddress,
  deviceSearchHaystack,
  deviceSummary,
  findDeviceByNickname,
  nicknameMaxLength,
  normalizeNickname,
  normalizeTag,
  tagMaxLength,
} from "./devices-logic";

async function listFarhopDevices(): Promise<FarhopDevice[]> {
  const devices = await readFarhopJson<unknown>("list-devices");
  if (!Array.isArray(devices)) throw new Error("Farhop returned an invalid device list.");
  return devices as FarhopDevice[];
}

export async function readDevices(): Promise<SavedDevice[]> {
  await ensureFarhopBackend();
  return mapFarhopDevices(await listFarhopDevices());
}

export async function upsertDevice(input: {
  nickname: string;
  protocol: RemoteProtocol;
  host?: string;
  port?: string | number;
  username?: string;
  rdpFile?: string;
  rustdeskId?: string;
  anydeskId?: string;
  customUrl?: string;
  pinned?: boolean;
  tag?: string;
  previousNickname?: string;
}): Promise<SavedDevice> {
  const nickname = normalizeNickname(input.nickname);
  if (!nickname) {
    throw new Error("Invalid nickname");
  }

  const previous = normalizeNickname(input.previousNickname);
  await ensureFarhopBackend();
  const devices = await listFarhopDevices();
  const previousDevice = previous ? findFarhopDevice(devices, previous) : undefined;
  const existing = previousDevice ? mapFarhopDevices([previousDevice])[0] : undefined;
  if (input.previousNickname !== undefined && !existing) {
    throw new Error("The original nickname no longer exists. Refresh and try again.");
  }
  if (previous !== nickname && findFarhopDevice(devices, nickname)) {
    throw new Error("That nickname is already in use. Choose another nickname.");
  }

  const host = input.protocol === "ssh" ? normalizeSshDestination(input.host) : normalizeHost(input.host);
  const port = normalizePort(input.port);
  const username = normalizeUsername(input.username);
  const rdpFile = normalizeRdpFilePath(input.rdpFile);
  const rustdeskId = normalizeRustDeskTarget(input.rustdeskId);
  const anydeskId = normalizeAnyDeskTarget(input.anydeskId);
  const customUrl = normalizeCustomUrl(input.customUrl);
  const tag = input.tag !== undefined ? normalizeTag(input.tag) : existing?.tag;

  const record: SavedDeviceRecord = {
    protocol: input.protocol,
    pinned: input.pinned ?? existing?.pinned ?? false,
    ...(host ? { host } : {}),
    ...(port ? { port } : {}),
    ...(username ? { username } : {}),
    ...(rdpFile ? { rdpFile } : {}),
    ...(rustdeskId ? { rustdeskId } : {}),
    ...(anydeskId ? { anydeskId } : {}),
    ...(customUrl ? { customUrl } : {}),
    ...(tag ? { tag } : {}),
  };

  if (!hasValidPrimaryTarget(record)) {
    throw new Error("Provide a valid host, .rdp file path, RustDesk ID, AnyDesk ID, or URL.");
  }

  const id = previousDevice ? farhopDeviceId(previousDevice) : undefined;
  if (previousDevice && !id) throw new Error("Farhop returned a device without an ID.");
  await readFarhopJson("upsert-device", JSON.stringify(toFarhopDeviceInput(nickname, record, id, previousDevice)));
  return { nickname, ...record };
}

export async function setDevicePinned(nickname: string, pinned: boolean): Promise<void> {
  const key = normalizeNickname(nickname);
  if (!key) return;
  await ensureFarhopBackend();
  const existing = findFarhopDevice(await listFarhopDevices(), key);
  const id = existing && farhopDeviceId(existing);
  if (id) await readFarhopJson("set-pinned", JSON.stringify({ device_id: id, pinned }));
}

export async function removeDevice(nickname: string): Promise<void> {
  const key = normalizeNickname(nickname);
  if (!key) return;
  await ensureFarhopBackend();
  const existing = findFarhopDevice(await listFarhopDevices(), key);
  const id = existing && farhopDeviceId(existing);
  if (id) await readFarhopJson("delete-device", JSON.stringify({ device_id: id }));
}
