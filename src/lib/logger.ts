// src/lib/logger.ts
// 구조화 로거 모듈
// debug 레벨은 NODE_ENV=production 에서 무시된다 (별도 LOG_LEVEL 환경 변수는 없다).
// 직렬화는 실패하지 않는다: catch 블록 안에서 로그를 남기다가 원래 에러를 가리지 않도록
// BigInt·Error·순환 참조를 안전하게 처리한다.
// 상세 규칙: PROJECT_RULES.md > 8. 로깅 / 모니터링 규칙

import { isProduction } from "./env";

type LogLevel = "error" | "warn" | "info" | "debug";

interface LogEntry {
  level: LogLevel;
  message: string;
  context?: string;
  timestamp: string;
  data?: unknown;
  duration?: number;
}

interface LogOptions {
  context?: string;
  data?: unknown;
  duration?: number;
}

/** JSON.stringify가 처리하지 못하는 값을 변환한다 (BigInt → 문자열, Error → name/message/stack) */
const replacer = (_key: string, value: unknown): unknown => {
  if (typeof value === "bigint") return value.toString();
  if (value instanceof Error) {
    return { name: value.name, message: value.message, stack: value.stack };
  }
  return value;
};

/** 엔트리를 JSON 문자열로 만든다. data를 직렬화할 수 없으면 data를 빼고 그 사실을 남긴다 */
const serialize = (entry: LogEntry): string => {
  try {
    return JSON.stringify(entry, replacer);
  } catch (err) {
    // 순환 참조, 던지는 toJSON/getter 등. level·message·timestamp는 반드시 출력한다
    return JSON.stringify({
      ...entry,
      data: undefined,
      dataError: `data를 직렬화할 수 없습니다: ${err instanceof Error ? err.message : String(err)}`,
    });
  }
};

const log = (level: LogLevel, message: string, options?: LogOptions): void => {
  if (level === "debug" && isProduction) return;

  const entry: LogEntry = {
    level,
    message,
    timestamp: new Date().toISOString(),
    ...(options?.context && { context: options.context }),
    ...(options?.data !== undefined && { data: options.data }),
    ...(options?.duration !== undefined && { duration: options.duration }),
  };

  const output = serialize(entry);

  if (level === "error") {
    console.error(output);
  } else if (level === "warn") {
    console.warn(output);
  } else {
    console.log(output);
  }
};

export const logger = {
  error: (message: string, options?: LogOptions) =>
    log("error", message, options),
  warn: (message: string, options?: LogOptions) =>
    log("warn", message, options),
  info: (message: string, options?: LogOptions) =>
    log("info", message, options),
  debug: (message: string, options?: LogOptions) =>
    log("debug", message, options),
};
