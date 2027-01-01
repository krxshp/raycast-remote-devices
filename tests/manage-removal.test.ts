import { isValidElement, ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import ManageDevices from "../src/manage-devices";
import { readDevices } from "../src/devices";
import { readRecents } from "../src/recents";
import { LocalStorage } from "./raycast-api";
import { mockFarhop } from "./farhop-fixture";

const { confirmAlert, revalidate } = vi.hoisted(() => ({
  confirmAlert: vi.fn(),
  revalidate: vi.fn(),
}));

vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  useState: (initial: unknown) => [initial, vi.fn()],
  useEffect: () => undefined,
}));

vi.mock("@raycast/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./raycast-api")>()),
  confirmAlert,
  getPreferenceValues: () => ({}),
  Icon: {},
  Color: {},
  Action: {
    Push: "push",
    CopyToClipboard: "copy",
    Style: { Destructive: "destructive" },
  },
  ActionPanel: { Section: "action-section" },
  Alert: { ActionStyle: { Destructive: "destructive" } },
  Keyboard: { Shortcut: { Common: {} } },
  List: {
    Dropdown: { Item: "filter" },
    Section: "section",
    Item: "item",
    EmptyView: "empty",
  },
}));

const recent = {
  key: "recent:ssh:lab.example",
  label: "lab",
  target: "lab.example",
  protocol: "ssh",
  host: "lab.example",
  openedAt: 1,
};

vi.mock("@raycast/utils", () => ({
  showFailureToast: vi.fn(),
  usePromise: (load: unknown) => ({
    data:
      load === readDevices
        ? [
            {
              nickname: "workstation",
              protocol: "ssh",
              host: "workstation.example",
              pinned: false,
            },
          ]
        : load === readRecents
          ? [recent]
          : [],
    isLoading: false,
    revalidate,
  }),
}));

type ActionProps = {
  title?: string;
  onAction?: () => Promise<void>;
  children?: ReactNode;
  actions?: ReactNode;
};

function findAction(node: ReactNode, title: string): ActionProps["onAction"] {
  if (Array.isArray(node)) {
    for (const child of node) {
      const action = findAction(child, title);
      if (action) return action;
    }
    return undefined;
  }
  if (!isValidElement<ActionProps>(node)) return undefined;
  if (node.props.title === title && node.props.onAction) return node.props.onAction;
  return findAction(node.props.children, title) ?? findAction(node.props.actions, title);
}

let farhop: ReturnType<typeof mockFarhop>;

beforeEach(() => {
  vi.clearAllMocks();
  farhop = mockFarhop();
  LocalStorage.allItems.mockResolvedValue({
    "device:workstation": JSON.stringify({ protocol: "ssh", host: "workstation.example", pinned: false }),
  });
});

it.each([
  { action: "Remove Device", prompt: "Remove workstation?", mutation: "deleteDevice", args: ["1"] },
  { action: "Remove from Recents", prompt: "Remove lab from Recents?", mutation: "removeRecent", args: [recent.key] },
  { action: "Clear Recents", prompt: "Clear Recents?", mutation: "clearRecents", args: [] },
] as const)("confirms $action before changing storage", async ({ action, prompt, mutation, args }) => {
  const run = findAction(ManageDevices(), action);
  expect(run).toBeTypeOf("function");

  confirmAlert.mockResolvedValueOnce(false);
  await run?.();
  expect(confirmAlert).toHaveBeenCalledWith(
    expect.objectContaining({
      title: prompt,
      primaryAction: { title: action, style: "destructive" },
    }),
  );
  expect(farhop[mutation]).not.toHaveBeenCalled();
  expect(revalidate).not.toHaveBeenCalled();

  confirmAlert.mockResolvedValueOnce(true);
  await run?.();
  expect(farhop[mutation]).toHaveBeenCalledExactlyOnceWith(...args);
  expect(revalidate).toHaveBeenCalledTimes(2);
});
