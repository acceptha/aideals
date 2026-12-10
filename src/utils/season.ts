// src/utils/season.ts — 현재 계절 기준 정렬 우선순위

import type { Season } from "@/lib/domain";

/** 월별 우선 노출 시즌 (앞에 올수록 먼저 노출). 환절기는 이전 시즌을 2순위로 둔다 */
const SEASON_BY_MONTH: Record<number, Season[]> = {
  1: ["winter"],
  2: ["winter"],
  3: ["spring", "winter"],
  4: ["spring"],
  5: ["spring"],
  6: ["summer", "spring"],
  7: ["summer"],
  8: ["summer"],
  9: ["fall", "summer"],
  10: ["fall"],
  11: ["fall"],
  12: ["winter", "fall"],
};

/** 주어진 날짜(기본: 현재)의 우선 시즌 목록을 반환한다 */
export const getPrioritySeasons = (date: Date = new Date()): Season[] =>
  SEASON_BY_MONTH[date.getMonth() + 1] ?? [];
