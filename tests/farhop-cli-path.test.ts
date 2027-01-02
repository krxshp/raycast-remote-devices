import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { findFarhopCli, requireFarhopCli, setFarhopCliRunnerForTests } from "../src/farhop-cli";
import { getPreferenceValues } from "./raycast-api";

let directory: string;
let detected: string;
let configured: string;

beforeEach(async () => {
  directory = await mkdtemp(path.join(os.tmpdir(), "farhop-cli-path-"));
  const name = process.platform === "win32" ? "farhop-cli.exe" : "farhop-cli";
  detected = path.join(directory, name);
  configured = path.join(directory, `configured-${name}`);
  await writeFile(detected, "fixture", { mode: 0o700 });
  vi.stubEnv("FARHOP_CLI", undefined);
  vi.stubEnv("PATH", directory);
  getPreferenceValues.mockReturnValue({});
  setFarhopCliRunnerForTests(undefined);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  setFarhopCliRunnerForTests(undefined);
  await rm(directory, { recursive: true, force: true });
});

it("honors the configured file over a cached PATH binary and rejects the path if the file moves", async () => {
  expect(await findFarhopCli()).toBe(detected);
  await writeFile(configured, "fixture", { mode: 0o700 });
  getPreferenceValues.mockReturnValue({ farhopCliPath: configured });
  expect(await findFarhopCli()).toBe(configured);

  await rm(configured);
  await expect(requireFarhopCli()).rejects.toThrow(/No executable was found at the configured Farhop CLI Path/);
});

it("rejects relative or directory settings instead of using another executable", async () => {
  vi.stubEnv("FARHOP_CLI", detected);
  getPreferenceValues.mockReturnValue({ farhopCliPath: "missing/farhop-cli" });
  await expect(findFarhopCli()).rejects.toThrow(/Farhop CLI Path must be an absolute path/);

  getPreferenceValues.mockReturnValue({ farhopCliPath: directory });
  await expect(findFarhopCli()).rejects.toThrow(/No executable was found at the configured Farhop CLI Path/);
});

it("treats an explicit environment path as authoritative when preferences are blank", async () => {
  vi.stubEnv("FARHOP_CLI", configured);
  await expect(findFarhopCli()).rejects.toThrow(/No executable was found at the configured FARHOP_CLI/);
});
