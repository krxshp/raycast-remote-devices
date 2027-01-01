import { readFarhopJson } from "./farhop-cli";

export type SshConfigHost = {
  alias: string;
  host: string;
  port?: number;
  username?: string;
};

export async function readSshConfigHosts(enabled = true): Promise<SshConfigHost[]> {
  if (!enabled) return [];
  return readFarhopJson<SshConfigHost[]>("list-ssh-hosts");
}
