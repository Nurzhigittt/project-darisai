import { act, renderHook, waitFor } from "@testing-library/react";
import { StrictMode, useCallback } from "react";
import { describe, expect, it, vi } from "vitest";

import { deferred } from "@/test/api-mocks";

import { SKIP_REQUEST, useApiResource } from "./use-api-resource";

describe("useApiResource", () => {
  it("starts loading and exposes the loaded data", async () => {
    const load = vi.fn(async () => ({ value: 1 }));
    const { result } = renderHook(() => useApiResource(load));
    expect(result.current).toMatchObject({ loading: true, error: false, data: null });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.data).toEqual({ value: 1 });
    expect(result.current.error).toBe(false);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("reports a failed load", async () => {
    const load = vi.fn(async () => { throw new Error("network"); });
    const { result } = renderHook(() => useApiResource<string>(load));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.error).toBe(true);
    expect(result.current.data).toBeNull();
  });

  it("leaves an error handled by the screen out of the error state", async () => {
    const handleError = vi.fn(() => true);
    const failure = new Error("unauthorized");
    const load = vi.fn(async () => { throw failure; });
    const { result } = renderHook(() => useApiResource<string>(load, { handleError }));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(handleError).toHaveBeenCalledWith(failure);
    expect(result.current.error).toBe(false);
  });

  it("keeps showing the loading state when the loader has nothing to fetch", async () => {
    const load = vi.fn(async (): Promise<string | typeof SKIP_REQUEST> => SKIP_REQUEST);
    const onSuccess = vi.fn();
    const { result } = renderHook(() => useApiResource<string>(load, { onSuccess }));
    await act(async () => { await Promise.resolve(); });
    expect(load).toHaveBeenCalledTimes(1);
    expect(result.current).toMatchObject({ loading: true, error: false, data: null });
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it("runs onSuccess with the data before it is stored", async () => {
    const seen: Array<string | null> = [];
    const load = vi.fn(async () => "fresh");
    const { result } = renderHook(() => {
      const state = useApiResource<string>(load, { onSuccess: (value) => { seen.push(value); } });
      return state;
    });
    await waitFor(() => expect(result.current.data).toBe("fresh"));
    expect(seen).toEqual(["fresh"]);
  });

  it("reloads on request and shows the loading state again", async () => {
    let calls = 0;
    const load = vi.fn(async () => `v${++calls}`);
    const { result } = renderHook(() => useApiResource(load));
    await waitFor(() => expect(result.current.data).toBe("v1"));

    await act(async () => { await result.current.reload(); });
    expect(result.current.data).toBe("v2");
    expect(result.current.loading).toBe(false);
  });

  it("drops the result of a request that a newer one superseded", async () => {
    const first = deferred<string>();
    const second = deferred<string>();
    const pending = [first, second];
    const load = vi.fn(() => pending.shift()!.promise);
    const { result } = renderHook(() => useApiResource(load));

    let reload!: Promise<void>;
    act(() => { reload = result.current.reload(); });
    await act(async () => { second.resolve("new"); await reload; });
    expect(result.current.data).toBe("new");

    await act(async () => { first.resolve("old"); await Promise.resolve(); });
    expect(result.current.data).toBe("new");
    expect(result.current.loading).toBe(false);
  });

  it("does not turn a superseded failure into an error", async () => {
    const first = deferred<string>();
    const second = deferred<string>();
    const pending = [first, second];
    const load = vi.fn(() => pending.shift()!.promise);
    const handleError = vi.fn(() => false);
    const { result } = renderHook(() => useApiResource(load, { handleError }));

    let reload!: Promise<void>;
    act(() => { reload = result.current.reload(); });
    await act(async () => { second.resolve("new"); await reload; });
    await act(async () => { first.reject(new Error("late failure")); await Promise.resolve(); });
    expect(result.current.error).toBe(false);
    expect(result.current.data).toBe("new");
    expect(handleError).not.toHaveBeenCalled();
  });

  it("ignores a response that arrives after the screen is gone", async () => {
    const pending = deferred<string>();
    const onSuccess = vi.fn();
    const load = vi.fn(() => pending.promise);
    const { unmount } = renderHook(() => useApiResource(load, { onSuccess }));
    unmount();
    await act(async () => { pending.resolve("late"); await Promise.resolve(); });
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it("loads again when the loader changes", async () => {
    const { result, rerender } = renderHook(
      ({ id }) => {
        const load = useCallback(async () => `lecture-${id}`, [id]);
        return useApiResource(load);
      },
      { initialProps: { id: "a" } },
    );
    await waitFor(() => expect(result.current.data).toBe("lecture-a"));
    rerender({ id: "b" });
    await waitFor(() => expect(result.current.data).toBe("lecture-b"));
  });

  it("does not reload when only the callbacks change identity", async () => {
    const load = vi.fn(async () => ({ value: 1 }));
    const { result, rerender } = renderHook(() => useApiResource(load, { onSuccess: () => undefined, handleError: () => false }));
    await waitFor(() => expect(result.current.loading).toBe(false));
    rerender();
    rerender();
    await act(async () => { await Promise.resolve(); });
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("uses the latest callbacks when the response arrives", async () => {
    const pending = deferred<string>();
    const first = vi.fn();
    const second = vi.fn();
    const load = vi.fn(() => pending.promise);
    const { rerender } = renderHook(({ onSuccess }) => useApiResource(load, { onSuccess }), { initialProps: { onSuccess: first } });
    rerender({ onSuccess: second });
    await act(async () => { pending.resolve("done"); await Promise.resolve(); });
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledWith("done");
  });
});

describe("useApiResource under React StrictMode", () => {
  it("applies only the latest of the two requests a development mount makes", async () => {
    const answers = ["first", "second"];
    const load = vi.fn(async () => answers.shift() ?? "unexpected");
    const { result } = renderHook(() => useApiResource(load), { wrapper: StrictMode });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current).toMatchObject({ data: "second", error: false });
    expect(load).toHaveBeenCalledTimes(2);
  });
});
