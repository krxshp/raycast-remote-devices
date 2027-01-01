import os from "node:os";
import path from "node:path";
import { vi } from "vitest";

export const environment = {
  supportPath: path.join(os.tmpdir(), "raycast-remote-devices-test"),
};

export const LocalStorage = {
  getItem: vi.fn(),
  setItem: vi.fn(),
  removeItem: vi.fn(),
  allItems: vi.fn(),
};
export const getPreferenceValues = vi.fn();
export const open = vi.fn();
export const closeMainWindow = vi.fn();
export const showToast = vi.fn();
export const Toast = { Style: { Failure: "failure", Success: "success" } };

export const Clipboard = { copy: vi.fn() };
