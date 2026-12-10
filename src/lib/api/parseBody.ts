// src/lib/api/parseBody.ts
// JSON Body 파서 및 필드 리더 (POST/PUT/PATCH 라우트용)
// 실패 시 ValidationError throw — details.field에 필드명을 담는다.
//
// 사용법:
//   const body = await parseJsonBody(req);
//   const name = requiredString(body, "name", { maxLength: 100 });
//   const link = requiredHttpUrl(body, "link");
//   const tags = stringArray(body, "tags", { maxItems: 20, maxItemLength: 50 });
//
// 에러 코드:
//   본문이 JSON 객체가 아님 / 필수 필드 누락  → MISSING_REQUIRED_FIELD (400)
//   타입 불일치 / 길이·개수 초과 / 형식 오류 → INVALID_FILTER_VALUE (400)

import { NextRequest } from "next/server";
import { isHttpUrl } from "@/lib/domain";
import { ValidationError } from "./errors";
import type { ErrorCode } from "./errorCodes";

export type JsonBody = Record<string, unknown>;

export interface StringRule {
  /** trim한 뒤의 최대 길이 */
  maxLength?: number;
}

export interface StringArrayRule {
  /** 배열 최대 개수 */
  maxItems: number;
  /** 항목 하나의 최대 길이 (trim한 뒤) */
  maxItemLength: number;
}

export interface OneOfRule<T extends string> {
  /** 필드가 없을 때 사용할 값. 없으면 필수 필드로 취급한다 */
  fallback?: T;
  /** 허용값이 아닐 때의 에러 코드 (기본 INVALID_FILTER_VALUE) */
  code?: ErrorCode;
}

/** URL 필드의 기본 최대 길이 */
export const MAX_URL_LENGTH = 2048;

// ── 내부 헬퍼 ──

/** 에러 details에 넣을 타입 이름 (typeof는 null·배열을 "object"로 뭉뚱그린다) */
const typeName = (value: unknown): string => {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
};

const isAbsent = (value: unknown): boolean => value === undefined || value === null;

const missing = (key: string): ValidationError =>
  new ValidationError(`필수 필드 '${key}'가 누락되었습니다`, "MISSING_REQUIRED_FIELD", {
    field: key,
  });

/** 문자열이면 trim해서 반환, 아니면 타입 에러. 길이 제한도 여기서 검사한다 */
const readString = (value: unknown, key: string, rule: StringRule): string => {
  if (typeof value !== "string") {
    throw new ValidationError(`'${key}'는 문자열이어야 합니다`, "INVALID_FILTER_VALUE", {
      field: key,
      expected: "string",
      received: typeName(value),
    });
  }
  const trimmed = value.trim();
  if (rule.maxLength !== undefined && trimmed.length > rule.maxLength) {
    throw new ValidationError(
      `'${key}'는 ${rule.maxLength}자 이하여야 합니다`,
      "INVALID_FILTER_VALUE",
      { field: key, maxLength: rule.maxLength, received: trimmed.length },
    );
  }
  return trimmed;
};

const assertHttpUrl = (value: string, key: string): string => {
  if (!isHttpUrl(value)) {
    throw new ValidationError(`'${key}'는 http(s) URL이어야 합니다`, "INVALID_FILTER_VALUE", {
      field: key,
    });
  }
  return value;
};

// ── Public API ──

/**
 * 요청 본문을 JSON 객체로 읽는다.
 * JSON이 아니거나, 객체가 아닌 값(null·배열·문자열·숫자)이면 400을 던진다.
 */
export const parseJsonBody = async (req: NextRequest): Promise<JsonBody> => {
  let parsed: unknown;
  try {
    parsed = await req.json();
  } catch {
    throw new ValidationError(
      "요청 본문이 비어있거나 JSON 형식이 아닙니다",
      "MISSING_REQUIRED_FIELD",
    );
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new ValidationError("요청 본문은 JSON 객체여야 합니다", "MISSING_REQUIRED_FIELD", {
      received: typeName(parsed),
    });
  }
  return parsed as JsonBody;
};

/** 필수 문자열. trim한 값을 반환하며, 없거나 공백뿐이면 MISSING_REQUIRED_FIELD */
export const requiredString = (body: JsonBody, key: string, rule: StringRule = {}): string => {
  const value = body[key];
  if (isAbsent(value)) throw missing(key);
  const text = readString(value, key, rule);
  if (!text) throw missing(key);
  return text;
};

/** 선택 문자열. 없거나(null 포함) 공백뿐이면 undefined, 문자열이 아니면 에러 */
export const optionalString = (
  body: JsonBody,
  key: string,
  rule: StringRule = {},
): string | undefined => {
  const value = body[key];
  if (isAbsent(value)) return undefined;
  return readString(value, key, rule) || undefined;
};

/** 필수 http(s) URL. javascript:, data:, file: 등은 거부한다 */
export const requiredHttpUrl = (
  body: JsonBody,
  key: string,
  rule: StringRule = { maxLength: MAX_URL_LENGTH },
): string => assertHttpUrl(requiredString(body, key, rule), key);

/** 선택 http(s) URL. 없으면 undefined, 있으면 http(s)여야 한다 */
export const optionalHttpUrl = (
  body: JsonBody,
  key: string,
  rule: StringRule = { maxLength: MAX_URL_LENGTH },
): string | undefined => {
  const value = optionalString(body, key, rule);
  return value === undefined ? undefined : assertHttpUrl(value, key);
};

/**
 * 문자열 배열 (선택 필드 — 없으면 빈 배열).
 * 각 항목은 trim하고 빈 값·중복은 버린다. 개수·항목 길이를 넘으면 에러.
 */
export const stringArray = (body: JsonBody, key: string, rule: StringArrayRule): string[] => {
  const value = body[key];
  if (isAbsent(value)) return [];

  if (!Array.isArray(value)) {
    throw new ValidationError(`'${key}'는 문자열 배열이어야 합니다`, "INVALID_FILTER_VALUE", {
      field: key,
      expected: "string[]",
      received: typeName(value),
    });
  }
  // 개수는 trim·중복 제거 전의 원본 기준으로 먼저 검사한다 (거대한 배열을 순회하지 않도록)
  if (value.length > rule.maxItems) {
    throw new ValidationError(
      `'${key}'는 ${rule.maxItems}개 이하여야 합니다`,
      "INVALID_FILTER_VALUE",
      { field: key, maxItems: rule.maxItems, received: value.length },
    );
  }

  const items: string[] = [];
  value.forEach((item: unknown, index) => {
    if (typeof item !== "string") {
      throw new ValidationError(
        `'${key}'의 항목은 문자열이어야 합니다`,
        "INVALID_FILTER_VALUE",
        { field: key, index, expected: "string", received: typeName(item) },
      );
    }
    const trimmed = item.trim();
    if (trimmed.length > rule.maxItemLength) {
      throw new ValidationError(
        `'${key}'의 항목은 ${rule.maxItemLength}자 이하여야 합니다`,
        "INVALID_FILTER_VALUE",
        { field: key, index, maxItemLength: rule.maxItemLength, received: trimmed.length },
      );
    }
    if (trimmed) items.push(trimmed);
  });

  return [...new Set(items)];
};

/** 허용값 목록 중 하나여야 하는 문자열 필드. fallback이 있으면 선택 필드다 */
export const oneOf = <T extends string>(
  body: JsonBody,
  key: string,
  allowed: readonly T[],
  rule: OneOfRule<T> = {},
): T => {
  const value = body[key];
  if (isAbsent(value)) {
    if (rule.fallback !== undefined) return rule.fallback;
    throw missing(key);
  }

  if (typeof value !== "string" || !(allowed as readonly string[]).includes(value)) {
    throw new ValidationError(
      `'${key}'의 값은 허용되지 않습니다`,
      rule.code ?? "INVALID_FILTER_VALUE",
      {
        field: key,
        allowed: [...allowed],
        // 문자열이 아닌 값은 그대로 되돌려 주지 않고 타입만 알린다
        received: typeof value === "string" ? value.slice(0, 100) : typeName(value),
      },
    );
  }
  return value as T;
};
