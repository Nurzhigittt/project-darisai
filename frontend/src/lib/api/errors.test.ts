import { describe, expect, it } from "vitest";

import { ApiError } from "./client";
import { isNetworkError, isUncertainOutcome, isUnauthorized } from "./errors";

const api = (status: number, code = "TEST") => new ApiError(status, code, "message");

describe("API error predicates", () => {
  it("recognises only a 401 ApiError as unauthorized", () => {
    expect(isUnauthorized(api(401))).toBe(true);
    expect(isUnauthorized(api(403))).toBe(false);
    expect(isUnauthorized(new Error("401"))).toBe(false);
  });

  it("recognises only status 0 as a network error", () => {
    expect(isNetworkError(api(0, "NETWORK_ERROR"))).toBe(true);
    expect(isNetworkError(api(500))).toBe(false);
    expect(isNetworkError(null)).toBe(false);
  });

  it("treats transport failures, 5xx and unknown errors as an uncertain outcome", () => {
    expect(isUncertainOutcome(api(0))).toBe(true);
    expect(isUncertainOutcome(api(500))).toBe(true);
    expect(isUncertainOutcome(api(503))).toBe(true);
    expect(isUncertainOutcome(new TypeError("boom"))).toBe(true);
  });

  it("treats a definite client rejection as certain", () => {
    for (const status of [400, 401, 403, 404, 409, 422, 429]) expect(isUncertainOutcome(api(status))).toBe(false);
  });

  it("treats an unreadable body as uncertain only when asked", () => {
    const unreadable = api(404, "INVALID_RESPONSE");
    expect(isUncertainOutcome(unreadable)).toBe(false);
    expect(isUncertainOutcome(unreadable, { invalidResponse: true })).toBe(true);
    expect(isUncertainOutcome(api(404, "NOT_FOUND"), { invalidResponse: true })).toBe(false);
  });
});
