// src/lib/api/parseQueryParams.ts
// 쿼리 파라미터 파서 및 검증 유틸
// 실패 시 ValidationError throw

import { NextRequest } from "next/server";
import { ValidationError } from "./errors";
import type { ErrorCode } from "./errorCodes";

export interface ParamRule {
  type: "string" | "number" | "boolean";
  required?: boolean;
  default?: string | number | boolean;
  enum?: string[];
  min?: number;
  max?: number;
  /** 정수만 허용 (page·limit처럼 DB의 skip/take로 가는 number 파라미터용) */
  integer?: boolean;
  /** 문자열 최대 길이 (검색어처럼 자유 입력을 받는 파라미터용) */
  maxLength?: number;
}

export type ParamRules = Record<string, ParamRule>;

/**
 * page 상한. limit 최대 100과 곱해도 OFFSET이 100만 미만이라 DB 정수 범위를 넘지 않는다.
 * 실제 데이터 규모(수천 건)보다 충분히 크다.
 */
export const MAX_PAGE = 10_000;

const numberErrorCode = (key: string): ErrorCode =>
  key === "page" || key === "limit" ? "INVALID_PAGINATION" : "INVALID_FILTER_VALUE";

export const parseQueryParams = <T>(req: NextRequest, rules: ParamRules): T => {
  const searchParams = req.nextUrl.searchParams;
  const result: Record<string, unknown> = {};

  for (const [key, rule] of Object.entries(rules)) {
    const value = searchParams.get(key);
    // 숫자 파라미터의 빈 값(`page=`)은 0이 아니라 "보내지 않음"으로 본다
    const raw = rule.type === "number" && value?.trim() === "" ? null : value;

    if (raw === null) {
      if (rule.required) {
        throw new ValidationError(
          `필수 파라미터 '${key}'가 누락되었습니다`,
          "MISSING_REQUIRED_FIELD",
          { field: key },
        );
      }
      if (rule.default !== undefined) {
        result[key] = rule.default;
      }
      continue;
    }

    if (rule.type === "number") {
      const code = numberErrorCode(key);
      const num = Number(raw);
      // NaN뿐 아니라 Infinity도 숫자가 아닌 값으로 거부한다 (DB 쿼리까지 가면 500이 된다)
      if (!Number.isFinite(num)) {
        throw new ValidationError(
          `'${key}'는 숫자여야 합니다`,
          "INVALID_PAGINATION",
          { field: key, received: raw },
        );
      }
      if (rule.integer && !Number.isInteger(num)) {
        throw new ValidationError(
          `'${key}'는 정수여야 합니다`,
          code,
          { field: key, received: num },
        );
      }
      if (rule.min !== undefined && num < rule.min) {
        throw new ValidationError(
          `'${key}'는 최솟값 ${rule.min} 이상이어야 합니다`,
          code,
          { field: key, min: rule.min, received: num },
        );
      }
      if (rule.max !== undefined && num > rule.max) {
        throw new ValidationError(
          `'${key}'는 최댓값 ${rule.max} 이하여야 합니다`,
          code,
          { field: key, max: rule.max, received: num },
        );
      }
      result[key] = num;
      continue;
    }

    if (rule.type === "boolean") {
      result[key] = raw === "true" || raw === "1";
      continue;
    }

    // string
    if (rule.enum && !rule.enum.includes(raw)) {
      const code: ErrorCode =
        key === "sort" ? "INVALID_SORT_VALUE" : "INVALID_FILTER_VALUE";
      throw new ValidationError(
        `'${key}'의 값 '${raw}'은(는) 허용되지 않습니다`,
        code,
        { field: key, allowed: rule.enum, received: raw },
      );
    }
    if (rule.maxLength !== undefined && raw.length > rule.maxLength) {
      throw new ValidationError(
        `'${key}'는 ${rule.maxLength}자 이하여야 합니다`,
        "INVALID_FILTER_VALUE",
        { field: key, maxLength: rule.maxLength, received: raw.length },
      );
    }
    result[key] = raw;
  }

  return result as T;
};
