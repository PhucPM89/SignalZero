import { describe, expect, it } from "vitest";
import { recordBoothWin } from "./boothStore";

describe("SIGNAL ZERO v4.0 King-of-the-Booth Win Streak", () => {
  it("increments streak when reigning booth champion wins again", () => {
    const s1 = recordBoothWin("ACE", { championTag: "ACE", streak: 2, dethronedTag: null });
    expect(s1.championTag).toBe("ACE");
    expect(s1.streak).toBe(3);
    expect(s1.dethronedTag).toBeNull();
  });

  it("dethrones reigning champion and resets streak to 1 when a new challenger wins", () => {
    const s2 = recordBoothWin("kai", { championTag: "VEX", streak: 4, dethronedTag: null });
    expect(s2.championTag).toBe("KAI");
    expect(s2.streak).toBe(1);
    expect(s2.dethronedTag).toBe("VEX");
  });
});
