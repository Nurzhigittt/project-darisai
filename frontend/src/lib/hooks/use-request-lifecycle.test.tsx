import { renderHook } from "@testing-library/react";
import { StrictMode } from "react";
import { describe, expect, it } from "vitest";

import { useRequestLifecycle } from "./use-request-lifecycle";

describe("useRequestLifecycle", () => {
  it("returns a stable object", () => {
    const { result, rerender } = renderHook(() => useRequestLifecycle());
    const first = result.current;
    rerender();
    expect(result.current).toBe(first);
  });

  it("aborts the previous request of the same slot only", () => {
    const { result } = renderHook(() => useRequestLifecycle());
    const read = result.current.begin("read");
    const write = result.current.begin("write");
    const nextRead = result.current.begin("read");
    expect(read.signal.aborted).toBe(true);
    expect(write.signal.aborted).toBe(false);
    expect(nextRead.signal.aborted).toBe(false);
  });

  it("aborts every slot on abortAll and reports requests as no longer live", () => {
    const { result } = renderHook(() => useRequestLifecycle());
    const read = result.current.begin("read");
    const write = result.current.begin("write");
    expect(result.current.isLive(read)).toBe(true);
    result.current.abortAll();
    expect(read.signal.aborted && write.signal.aborted).toBe(true);
    expect(result.current.isLive(read)).toBe(false);
  });

  it("releases a request only while it still owns its slot", () => {
    const { result } = renderHook(() => useRequestLifecycle());
    const old = result.current.begin("write");
    const next = result.current.begin("write");
    expect(result.current.release("write", old)).toBe(false);
    expect(result.current.release("write", next)).toBe(true);
    expect(result.current.release("write", next)).toBe(false);
  });

  it("aborts in-flight requests and marks them not live on unmount", () => {
    const { result, unmount } = renderHook(() => useRequestLifecycle());
    const lifecycle = result.current;
    const request = lifecycle.begin();
    unmount();
    expect(request.signal.aborted).toBe(true);
    expect(lifecycle.isLive(lifecycle.begin("late"))).toBe(false);
  });
});

describe("useRequestLifecycle under React StrictMode", () => {
  it("is mounted again after the simulated unmount, so new requests are live", () => {
    const { result } = renderHook(() => useRequestLifecycle(), { wrapper: StrictMode });
    const request = result.current.begin("read");
    expect(result.current.isLive(request)).toBe(true);
    expect(request.signal.aborted).toBe(false);
  });
});
