import { act, renderHook, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import {
  type BitbucketDiscussionState,
  beginBitbucketDiscussionAccountChange,
  useBitbucketDiscussionState,
} from "@/lib/git/bitbucket-discussion-state";
import { invoke } from "@/lib/tauri/invoke";

const event = vi.hoisted(() => ({
  handler: null as
    | ((message: { payload: BitbucketDiscussionState }) => void)
    | null,
}));
vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => true }));
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async (_name, handler) => {
    event.handler = handler;
    return () => undefined;
  }),
}));
vi.mock("@/lib/tauri/invoke", () => ({ invoke: vi.fn() }));

it("subscribes before initial proof, discards stale state, and hides on local or detached-window account mutation", async () => {
  const pending: ((value: unknown) => void)[] = [];
  vi.mocked(invoke).mockImplementation(
    () => new Promise((resolve) => pending.push(resolve)) as never,
  );
  const { result, unmount } = renderHook(() =>
    useBitbucketDiscussionState(true),
  );
  expect(result.current).toBeNull();
  await waitFor(() => expect(pending).toHaveLength(1));
  expect(event.handler).not.toBeNull();
  // A newer event while the initial native read is in flight wins.
  act(() =>
    event.handler?.({
      payload: { generation: "7", revision: "2", busy: false },
    }),
  );
  expect(result.current).toBeNull();
  await act(async () =>
    pending[0]({ generation: "7", revision: "1", busy: false }),
  );
  expect(result.current).toEqual({
    generation: "7",
    revision: "2",
    busy: false,
  });

  let finish: (() => void) | undefined;
  act(() => {
    finish = beginBitbucketDiscussionAccountChange();
  });
  expect(result.current).toBeNull();
  act(() =>
    event.handler?.({
      payload: { generation: "7", revision: "3", busy: true },
    }),
  );
  act(() =>
    event.handler?.({
      payload: { generation: "8", revision: "4", busy: false },
    }),
  );
  expect(result.current).toBeNull();
  act(() => finish?.());
  await waitFor(() => expect(pending).toHaveLength(2));
  expect(result.current).toBeNull();
  await act(async () =>
    pending[1]({ generation: "8", revision: "4", busy: false }),
  );
  expect(result.current).toEqual({
    generation: "8",
    revision: "4",
    busy: false,
  });
  // Another window starts replacing the token (same display name is irrelevant).
  act(() =>
    event.handler?.({
      payload: { generation: "8", revision: "5", busy: true },
    }),
  );
  expect(result.current).toBeNull();
  act(() =>
    event.handler?.({
      payload: { generation: "9", revision: "6", busy: false },
    }),
  );
  expect(result.current).toEqual({
    generation: "9",
    revision: "6",
    busy: false,
  });
  act(() =>
    event.handler?.({
      payload: { generation: "8", revision: "5", busy: false },
    }),
  );
  expect(result.current).toEqual({
    generation: "9",
    revision: "6",
    busy: false,
  });
  unmount();
});
