import { describe, it, expect } from "vitest";
import { getPrioritySeasons } from "./season";

describe("getPrioritySeasons", () => {
  // 실행 머신의 시간대에 좌우되지 않도록 모든 날짜를 UTC 시각으로 명시한다
  it("한겨울에는 winter만 반환한다", () => {
    expect(getPrioritySeasons(new Date("2026-01-15T03:00:00Z"))).toEqual(["winter"]);
  });

  it("환절기에는 새 시즌을 1순위, 이전 시즌을 2순위로 반환한다", () => {
    expect(getPrioritySeasons(new Date("2026-03-01T03:00:00Z"))).toEqual(["spring", "winter"]);
    expect(getPrioritySeasons(new Date("2026-12-10T03:00:00Z"))).toEqual(["winter", "fall"]);
  });

  it("한국 시간으로 12월 1일 0시가 되면 겨울 우선 순서로 바뀐다", () => {
    // 2026-11-30T15:00:00Z = 2026-12-01 00:00 KST
    expect(getPrioritySeasons(new Date("2026-11-30T15:00:00Z"))).toEqual(["winter", "fall"]);
  });

  it("한국 시간으로 11월 30일 23:59:59까지는 가을 순서를 유지한다", () => {
    expect(getPrioritySeasons(new Date("2026-11-30T14:59:59Z"))).toEqual(["fall"]);
  });

  it("UTC로는 이미 다음 달이어도 한국 시간 기준 월을 따른다", () => {
    // 2026-05-31T15:00:00Z = 2026-06-01 00:00 KST
    expect(getPrioritySeasons(new Date("2026-05-31T15:00:00Z"))).toEqual(["summer", "spring"]);
    expect(getPrioritySeasons(new Date("2026-05-31T14:59:59Z"))).toEqual(["spring"]);
  });
});
