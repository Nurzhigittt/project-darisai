import { act, renderHook } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/client";
import { getProfessorSession, PROFESSOR_SESSION_KEY } from "@/lib/auth/professor";
import { signInProfessor } from "@/test/api-mocks";

import { useProfessorSession, useProtectedProfessorSession } from "./use-professor-session";
import { useRequestLifecycle } from "./use-request-lifecycle";

const navigation = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => navigation }));

beforeEach(() => { window.localStorage.clear(); });
afterEach(() => { window.localStorage.clear(); vi.clearAllMocks(); });

const unauthorized = () => new ApiError(401, "UNAUTHORIZED", "expired");

describe("useProfessorSession", () => {
  it("returns the stored session without redirecting", () => {
    signInProfessor("token-a");
    const { result } = renderHook(() => useProfessorSession());
    expect(result.current.requireSession()?.accessToken).toBe("token-a");
    expect(navigation.replace).not.toHaveBeenCalled();
  });

  it("redirects to the login page when there is no session", () => {
    const { result } = renderHook(() => useProfessorSession());
    expect(result.current.requireSession()).toBeNull();
    expect(navigation.replace).toHaveBeenCalledWith("/login");
  });

  it("ends the session on expiry", () => {
    signInProfessor();
    const { result } = renderHook(() => useProfessorSession());
    result.current.expireSession();
    expect(getProfessorSession()).toBeNull();
    expect(navigation.replace).toHaveBeenCalledWith("/login");
  });

  it("handles a 401 and ignores every other error", () => {
    signInProfessor();
    const { result } = renderHook(() => useProfessorSession());
    expect(result.current.handleUnauthorized(new ApiError(500, "INTERNAL", "boom"))).toBe(false);
    expect(result.current.handleUnauthorized(new Error("network"))).toBe(false);
    expect(getProfessorSession()).not.toBeNull();
    expect(navigation.replace).not.toHaveBeenCalled();

    expect(result.current.handleUnauthorized(unauthorized())).toBe(true);
    expect(getProfessorSession()).toBeNull();
    expect(navigation.replace).toHaveBeenCalledWith("/login");
  });

  it("signs out to the home page by default and to another destination on request", () => {
    signInProfessor();
    const { result } = renderHook(() => useProfessorSession());
    result.current.signOut();
    expect(getProfessorSession()).toBeNull();
    expect(navigation.replace).toHaveBeenLastCalledWith("/");
    result.current.signOut("/login");
    expect(navigation.replace).toHaveBeenLastCalledWith("/login");
  });

  it("returns a stable object", () => {
    const { result, rerender } = renderHook(() => useProfessorSession());
    const first = result.current;
    rerender();
    expect(result.current).toBe(first);
  });
});

describe("useProtectedProfessorSession", () => {
  function setup() {
    const reset = vi.fn();
    const hook = renderHook(() => {
      const requests = useRequestLifecycle();
      return { requests, session: useProtectedProfessorSession({ requests, reset }) };
    });
    return { reset, ...hook };
  }

  const storageEvent = (key: string | null = PROFESSOR_SESSION_KEY) => {
    act(() => { window.dispatchEvent(new StorageEvent("storage", { key })); });
  };

  it("expires the screen when a read starts without a session", () => {
    const { result, reset } = setup();
    expect(result.current.session.acquire()).toBeNull();
    expect(reset).toHaveBeenCalledTimes(1);
    expect(navigation.replace).toHaveBeenCalledWith("/login");
  });

  it("adopts the first token without resetting, and resets when another account signs in", () => {
    signInProfessor("token-a");
    const { result, reset } = setup();
    expect(result.current.session.acquire()?.accessToken).toBe("token-a");
    expect(result.current.session.acquire()?.accessToken).toBe("token-a");
    expect(reset).not.toHaveBeenCalled();

    signInProfessor("token-b");
    expect(result.current.session.acquire()?.accessToken).toBe("token-b");
    expect(reset).toHaveBeenCalledTimes(1);
    expect(result.current.session.current()?.accessToken).toBe("token-b");
  });

  it("gives a change the session its data was loaded under", () => {
    signInProfessor("token-a");
    const { result, reset } = setup();
    result.current.session.acquire();
    expect(result.current.session.current()?.accessToken).toBe("token-a");
    expect(reset).not.toHaveBeenCalled();
  });

  it("refuses a change under another account, resets and reloads under the new one", () => {
    signInProfessor("token-a");
    const { result, reset } = setup();
    result.current.session.acquire();
    const before = result.current.session.revision;

    signInProfessor("token-b");
    let session: ReturnType<typeof result.current.session.current> | undefined;
    act(() => { session = result.current.session.current(); });
    expect(session).toBeNull();
    expect(reset).toHaveBeenCalledTimes(1);
    expect(result.current.session.revision).toBe(before + 1);
    expect(navigation.replace).not.toHaveBeenCalled();
    expect(getProfessorSession()?.accessToken).toBe("token-b");
    expect(result.current.session.acquire()?.accessToken).toBe("token-b");
    expect(reset).toHaveBeenCalledTimes(1);
  });

  it("expires a change when the session is gone", () => {
    signInProfessor("token-a");
    const { result, reset } = setup();
    result.current.session.acquire();
    window.localStorage.clear();
    expect(result.current.session.current()).toBeNull();
    expect(reset).toHaveBeenCalledTimes(1);
    expect(navigation.replace).toHaveBeenCalledWith("/login");
  });

  it("accepts a response only while the request is live and the account is unchanged", () => {
    signInProfessor("token-a");
    const { result, reset } = setup();
    const session = result.current.session.acquire()!;
    const request = result.current.requests.begin("read");
    expect(result.current.session.isCurrent(request, session)).toBe(true);

    const superseded = result.current.requests.begin("read");
    expect(result.current.session.isCurrent(request, session)).toBe(false);
    expect(reset).not.toHaveBeenCalled();

    signInProfessor("token-b");
    const before = result.current.session.revision;
    let accepted = true;
    act(() => { accepted = result.current.session.isCurrent(superseded, session); });
    expect(accepted).toBe(false);
    expect(reset).toHaveBeenCalledTimes(1);
    expect(result.current.session.revision).toBe(before + 1);
  });

  it("never reports a request of an unmounted screen as current", () => {
    signInProfessor("token-a");
    const { result, unmount } = setup();
    const session = result.current.session.acquire()!;
    const request = result.current.requests.begin("read");
    const { session: api, requests } = result.current;
    unmount();
    expect(requests.isLive(request)).toBe(false);
    expect(api.isCurrent(request, session)).toBe(false);
  });

  it("expires on a 401 and leaves other errors to the screen", () => {
    signInProfessor("token-a");
    const { result, reset } = setup();
    result.current.session.acquire();
    expect(result.current.session.handleUnauthorized(new ApiError(503, "UNAVAILABLE", "down"))).toBe(false);
    expect(reset).not.toHaveBeenCalled();
    expect(getProfessorSession()).not.toBeNull();

    expect(result.current.session.handleUnauthorized(unauthorized())).toBe(true);
    expect(reset).toHaveBeenCalledTimes(1);
    expect(getProfessorSession()).toBeNull();
    expect(navigation.replace).toHaveBeenCalledWith("/login");
  });

  it("reacts to a session change made in another tab", () => {
    signInProfessor("token-a");
    const { result, reset } = setup();
    result.current.session.acquire();
    const before = result.current.session.revision;

    storageEvent("unrelated.key");
    expect(reset).not.toHaveBeenCalled();

    storageEvent();
    expect(reset).not.toHaveBeenCalled();
    expect(result.current.session.revision).toBe(before);

    signInProfessor("token-b");
    storageEvent();
    expect(reset).toHaveBeenCalledTimes(1);
    expect(result.current.session.revision).toBe(before + 1);
    expect(navigation.replace).not.toHaveBeenCalled();
  });

  it("expires when another tab signs out or storage is cleared", () => {
    signInProfessor("token-a");
    const { result, reset } = setup();
    result.current.session.acquire();
    window.localStorage.clear();
    storageEvent(null);
    expect(reset).toHaveBeenCalled();
    expect(navigation.replace).toHaveBeenCalledWith("/login");
  });

  it("stops listening to storage after unmount", () => {
    signInProfessor("token-a");
    const { result, reset, unmount } = setup();
    result.current.session.acquire();
    unmount();
    signInProfessor("token-b");
    storageEvent();
    expect(reset).not.toHaveBeenCalled();
  });
});

describe("useProtectedProfessorSession under React StrictMode", () => {
  it("registers exactly one storage listener after the simulated remount", () => {
    signInProfessor("token-a");
    const reset = vi.fn();
    const { result } = renderHook(() => {
      const requests = useRequestLifecycle();
      return useProtectedProfessorSession({ requests, reset });
    }, { wrapper: StrictMode });
    result.current.acquire();

    signInProfessor("token-b");
    act(() => { window.dispatchEvent(new StorageEvent("storage", { key: PROFESSOR_SESSION_KEY })); });
    expect(reset).toHaveBeenCalledTimes(1);
  });
});
