import { normalizeNickname, normalizeRdpFilePath, normalizeTag, SavedDevice, sortDevices } from "./devices-logic";
import {
  normalizeAnyDeskTarget,
  normalizeCustomUrl,
  normalizeHost,
  normalizePort,
  normalizeProtocol,
  normalizeRustDeskTarget,
  normalizeSshDestination,
  normalizeUsername,
  RemoteProtocol,
} from "./protocols";
import { RecentConnection, recentFieldsForProtocol, recentLimit, sortRecents } from "./recents-logic";

export type FarhopEndpoint = {
  protocol?: unknown;
  host?: unknown;
  port?: unknown;
  username?: unknown;
  rdp_file_path?: unknown;
  rustdesk_id?: unknown;
  anydesk_id?: unknown;
  custom_url?: unknown;
  ssh_alias?: unknown;
  is_primary?: unknown;
};

export type FarhopDevice = {
  id?: unknown;
  nickname?: unknown;
  display_name?: unknown;
  default_protocol?: unknown;
  pinned?: unknown;
  hidden?: unknown;
  saved?: unknown;
  endpoints?: unknown;
  tags?: unknown;
};

export type FarhopRecent = {
  id?: unknown;
  label?: unknown;
  protocol?: unknown;
  target_key?: unknown;
  payload_json?: unknown;
  launched_at?: unknown;
};

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function asBoolean(value: unknown, fallback = false): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function asNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function endpointsOf(device: FarhopDevice): FarhopEndpoint[] {
  return Array.isArray(device.endpoints) ? (device.endpoints as FarhopEndpoint[]) : [];
}

function primaryEndpoint(device: FarhopDevice, protocol: RemoteProtocol): FarhopEndpoint | undefined {
  const endpoints = endpointsOf(device);
  return (
    endpoints.find((endpoint) => endpoint.is_primary === true) ??
    endpoints.find((endpoint) => normalizeProtocol(asString(endpoint.protocol)) === protocol) ??
    endpoints[0]
  );
}

function firstField(endpoints: FarhopEndpoint[], key: keyof FarhopEndpoint): string | undefined {
  for (const endpoint of endpoints) {
    const value = asString(endpoint[key]);
    if (value) return value;
  }
  return undefined;
}

export function farhopDeviceId(device: FarhopDevice): string | undefined {
  return asString(device.id);
}

export function farhopDeviceNickname(device: FarhopDevice): string | undefined {
  return normalizeNickname(asString(device.nickname) ?? asString(device.display_name));
}

export function mapFarhopDevice(device: FarhopDevice): SavedDevice | undefined {
  if (asBoolean(device.hidden) || device.saved === false) return undefined;

  const nickname = farhopDeviceNickname(device);
  const protocol = normalizeProtocol(asString(device.default_protocol));
  if (!nickname || !protocol) return undefined;

  const endpoints = endpointsOf(device);
  const primary = primaryEndpoint(device, protocol);
  const sshAlias = asString(primary?.ssh_alias) ?? firstField(endpoints, "ssh_alias");
  const rawHost = asString(primary?.host) ?? firstField(endpoints, "host");
  const host = protocol === "ssh" ? normalizeSshDestination(sshAlias ?? rawHost) : normalizeHost(rawHost);
  const port = normalizePort(
    typeof primary?.port === "number" || typeof primary?.port === "string" ? primary.port : undefined,
  );
  const username = normalizeUsername(asString(primary?.username) ?? firstField(endpoints, "username"));
  const rdpFile = normalizeRdpFilePath(asString(primary?.rdp_file_path) ?? firstField(endpoints, "rdp_file_path"));
  const rustdeskId = normalizeRustDeskTarget(asString(primary?.rustdesk_id) ?? firstField(endpoints, "rustdesk_id"));
  const anydeskId = normalizeAnyDeskTarget(asString(primary?.anydesk_id) ?? firstField(endpoints, "anydesk_id"));
  const customUrl = normalizeCustomUrl(asString(primary?.custom_url) ?? firstField(endpoints, "custom_url"));
  const tags = Array.isArray(device.tags) ? device.tags : [];
  const tag = normalizeTag(typeof tags[0] === "string" ? tags[0] : undefined);

  const mapped: SavedDevice = {
    nickname,
    protocol,
    pinned: asBoolean(device.pinned),
    ...(host ? { host } : {}),
    ...(port ? { port } : {}),
    ...(username ? { username } : {}),
    ...(rdpFile ? { rdpFile } : {}),
    ...(rustdeskId ? { rustdeskId } : {}),
    ...(anydeskId ? { anydeskId } : {}),
    ...(customUrl ? { customUrl } : {}),
    ...(tag ? { tag } : {}),
  };

  if (protocol === "rdp" && !mapped.host && !mapped.rdpFile) return undefined;
  if (protocol === "ssh" && !mapped.host) return undefined;
  if (protocol === "vnc" && !mapped.host) return undefined;
  if (protocol === "anydesk" && !mapped.anydeskId) return undefined;
  if (protocol === "url" && !mapped.customUrl) return undefined;
  if (protocol === "rustdesk" && !mapped.rustdeskId && !mapped.host) return undefined;
  return mapped;
}

export function mapFarhopDevices(devices: unknown): SavedDevice[] {
  if (!Array.isArray(devices)) return [];
  return sortDevices(devices.map((device) => mapFarhopDevice(device as FarhopDevice)).filter(Boolean) as SavedDevice[]);
}

function parsePayload(payloadJson: unknown): Record<string, unknown> {
  if (typeof payloadJson !== "string" || !payloadJson.trim()) return {};
  try {
    const parsed = JSON.parse(payloadJson) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function recentTarget(
  protocol: RemoteProtocol,
  payload: Record<string, unknown>,
  targetKey: string | undefined,
): string {
  const query = asString(payload.query);
  if (query) return query;
  if (protocol === "url") return asString(payload.custom_url) ?? targetKey?.replace(/^url:/, "") ?? "";
  if (protocol === "anydesk") return asString(payload.anydesk_id) ?? targetKey?.replace(/^anydesk:/, "") ?? "";
  if (protocol === "rustdesk") {
    return asString(payload.rustdesk_id) ?? asString(payload.host) ?? targetKey?.replace(/^rustdesk:/, "") ?? "";
  }
  if (protocol === "rdp") {
    return asString(payload.rdp_file) ?? asString(payload.rdp_file_path) ?? asString(payload.host) ?? "";
  }
  return asString(payload.ssh_alias) ?? asString(payload.host) ?? targetKey?.replace(/^(ssh|vnc):/, "") ?? "";
}

export function mapFarhopRecent(recent: FarhopRecent): RecentConnection | undefined {
  const key = asString(recent.id);
  const protocol = normalizeProtocol(asString(recent.protocol));
  const label = asString(recent.label);
  const openedAt = asNumber(recent.launched_at);
  if (!key || !protocol || !label || openedAt === undefined) return undefined;

  const payload = parsePayload(recent.payload_json);
  const target = recentTarget(protocol, payload, asString(recent.target_key));
  if (!target) return undefined;

  const hostValue = asString(payload.ssh_alias) ?? asString(payload.host);
  const host = protocol === "ssh" ? normalizeSshDestination(hostValue) : normalizeHost(hostValue);
  const port = normalizePort(
    typeof payload.port === "number" || typeof payload.port === "string" ? payload.port : undefined,
  );
  const username = normalizeUsername(asString(payload.username));
  const rdpFile = normalizeRdpFilePath(asString(payload.rdp_file) ?? asString(payload.rdp_file_path));
  const rustdeskId = normalizeRustDeskTarget(asString(payload.rustdesk_id));
  const anydeskId = normalizeAnyDeskTarget(asString(payload.anydesk_id));
  const customUrl = normalizeCustomUrl(asString(payload.custom_url));

  return {
    key,
    label,
    protocol,
    target,
    openedAt,
    ...recentFieldsForProtocol(protocol, {
      host,
      port,
      username,
      rdpFile,
      rustdeskId,
      anydeskId,
      customUrl,
    }),
  };
}

export function mapFarhopRecents(recents: unknown, limit = recentLimit): RecentConnection[] {
  if (!Array.isArray(recents)) return [];
  return sortRecents(
    recents.map((recent) => mapFarhopRecent(recent as FarhopRecent)).filter(Boolean) as RecentConnection[],
  ).slice(0, limit);
}
