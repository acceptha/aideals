import { describe, it, expect } from "vitest";
import { getPrioritySeasons } from "./season";

describe("getPrioritySeasons", () => {
  it("한겨울에는 winter만 반환한다", () => {
    expect(getPrioritySeasons(new Date(2026, 0, 15))).toEqual(["winter"]);
  });

  it("환절기에는 새 시즌을 1순위, 이전 시즌을 2순위로 반환한다", () => {
    expect(getPrioritySeasons(new Date(2026, 2, 1))).toEqual(["spring", "winter"]);
    expect(getPrioritySeasons(new Date(2026, 11, 10))).toEqual(["winter", "fall"]);
  });
});
