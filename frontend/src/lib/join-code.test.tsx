import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { CodeTiles } from "@/components/ui/code-tiles";
import { isJoinCodeComplete, normalizeJoinCode } from "@/lib/utils";

describe("join codes copied from a projector", () => {
  it("reads lookalike letters as the digits they must be", () => {
    // Codes never contain I, L, O or U, so these can only be digits.
    expect(normalizeJoinCode(" ov5-fb4 ")).toBe("0V5FB4");
    expect(normalizeJoinCode("il2k9z")).toBe("112K9Z");
    expect(isJoinCodeComplete("OV5FB4")).toBe(true);
  });

  it("keeps other letters as typed and stops at six characters", () => {
    expect(normalizeJoinCode("abcdefgh")).toBe("ABCDEF");
    expect(normalizeJoinCode("U7")).toBe("U7");
  });

  it("dots every zero and keeps one plain copy of the code beside the tiles", () => {
    const { container } = render(<CodeTiles code="0V50B4" />);
    expect(container.querySelector(".sr-only")).toHaveTextContent("0V50B4");
    expect(container.querySelectorAll("[aria-hidden]")).toHaveLength(6);
    expect(container.querySelectorAll(".join-code-zero")).toHaveLength(2);
  });
});
