import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { isBrowserOnline, useOnlineStatus } from "./use-online-status";

function setConnection(online: boolean) {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(online);
  act(() => { window.dispatchEvent(new Event(online ? "online" : "offline")); });
}

afterEach(() => { vi.restoreAllMocks(); });

describe("useOnlineStatus", () => {
  it("starts from the browser state", () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    expect(renderHook(() => useOnlineStatus()).result.current).toBe(false);
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    expect(renderHook(() => useOnlineStatus()).result.current).toBe(true);
  });

  it("follows connection loss and recovery", () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    const { result } = renderHook(() => useOnlineStatus());
    expect(result.current).toBe(true);
    setConnection(false);
    expect(result.current).toBe(false);
    setConnection(true);
    expect(result.current).toBe(true);
  });

  it("stops listening after unmount", () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    const add = vi.spyOn(window, "addEventListener");
    const remove = vi.spyOn(window, "removeEventListener");
    const { unmount } = renderHook(() => useOnlineStatus());
    const added = add.mock.calls.filter(([type]) => type === "online" || type === "offline").length;
    unmount();
    const removed = remove.mock.calls.filter(([type]) => type === "online" || type === "offline").length;
    expect(added).toBeGreaterThan(0);
    expect(removed).toBe(added);
  });

  it("isBrowserOnline reads the current browser state", () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    expect(isBrowserOnline()).toBe(false);
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    expect(isBrowserOnline()).toBe(true);
  });
});
