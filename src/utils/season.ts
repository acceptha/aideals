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

/** 한국 표준시(UTC+9, 서머타임 없음) 오프셋 */
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

/**
 * 주어진 날짜(기본: 현재)의 우선 시즌 목록을 반환한다.
 * 월은 서버 시간대(운영은 UTC)가 아니라 사용자가 있는 한국 시간 기준으로 계산한다.
 */
export const getPrioritySeasons = (date: Date = new Date()): Season[] => {
  const kstMonth = new Date(date.getTime() + KST_OFFSET_MS).getUTCMonth() + 1;
  return SEASON_BY_MONTH[kstMonth] ?? [];
};
