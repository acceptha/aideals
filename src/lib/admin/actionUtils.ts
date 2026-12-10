// src/lib/admin/actionUtils.ts
// 관리자 Server Action 공용 유틸: 권한 확인 + 에러 변환 래퍼, FormData 필드 리더.
//
// 사용법:
//   export async function createXAction(formData: FormData) {
//     return runAdminAction("createX", async () => {
//       const name = requiredText(formData, "name", "이름");
//       await createX({ name });
//       revalidatePath("/admin/x");
//     });
//   }

import { Prisma } from "@prisma/client";
import { auth } from "@/lib/auth";
import { isHttpUrl } from "@/lib/domain";
import { logger } from "@/lib/logger";

export interface ActionResult {
  success: boolean;
  error?: string;
}

/** 사용자에게 그대로 보여줄 입력 검증 에러 */
export class FormError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FormError";
  }
}

/** Prisma 에러 코드 → 사용자 메시지 */
const PRISMA_ERROR_MESSAGE: Record<string, string> = {
  P2003: "연결된 하위 데이터가 있거나 상위 데이터가 없어 처리할 수 없습니다",
  P2025: "대상을 찾을 수 없습니다. 이미 삭제되었을 수 있습니다",
  P2002: "이미 같은 값이 존재합니다",
};

/**
 * admin 권한 확인 후 fn을 실행하고, 실패를 ActionResult로 변환한다.
 * 검증 에러와 알려진 DB 제약 에러는 구체적인 메시지로, 그 외는 로그를 남기고 일반 메시지로 응답한다.
 */
export const runAdminAction = async (
  name: string,
  fn: () => Promise<void>,
): Promise<ActionResult> => {
  const context = `admin:${name}`;
  // 로그에는 수행자 id만 남긴다 (이메일·이름은 개인정보라 기록하지 않는다)
  let userId: string | undefined;

  try {
    // 세션 조회도 try 안에서 한다 (DB 장애로 auth()가 던지면 로그를 남기고 일반 메시지로 응답)
    const session = await auth();
    userId = session?.user?.id;
    if (session?.user?.role !== "admin") {
      logger.warn("관리자 액션 권한 거부", {
        context,
        data: { userId, reason: session?.user ? "not_admin" : "unauthenticated" },
      });
      return { success: false, error: "권한이 없습니다" };
    }

    await fn();
    return { success: true };
  } catch (err) {
    // 입력 검증 실패는 정상 흐름이므로 로그를 남기지 않는다
    if (err instanceof FormError) {
      return { success: false, error: err.message };
    }

    const prismaCode =
      err instanceof Prisma.PrismaClientKnownRequestError ? err.code : undefined;
    const data = {
      userId,
      prismaCode,
      error: err instanceof Error ? err.message : String(err),
      stack: err instanceof Error ? err.stack : undefined,
    };

    // 알려진 DB 제약 위반은 사용자에게 안내 메시지가 나가는 예상 가능한 실패다
    const known = prismaCode ? PRISMA_ERROR_MESSAGE[prismaCode] : undefined;
    if (known) {
      logger.warn("관리자 액션 DB 제약 위반", { context, data });
      return { success: false, error: known };
    }

    logger.error("관리자 액션 실패", { context, data });
    return { success: false, error: "처리 중 오류가 발생했습니다. 잠시 후 다시 시도하세요" };
  }
};

// ── FormData 필드 리더 ──
// 검증 실패 시 FormError를 throw한다. label은 에러 메시지에 쓰는 한글 필드명.

/** 문자열 필드를 trim해서 반환 (없거나 파일이면 빈 문자열) */
export const text = (formData: FormData, key: string): string => {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
};

export const requiredText = (formData: FormData, key: string, label: string): string => {
  const value = text(formData, key);
  if (!value) throw new FormError(`${label}을(를) 입력하세요`);
  return value;
};

/** 비어 있으면 null (선택 필드를 비우면 DB 값도 지워진다) */
export const optionalText = (formData: FormData, key: string): string | null =>
  text(formData, key) || null;

export const requiredUrl = (formData: FormData, key: string, label: string): string => {
  const value = requiredText(formData, key, label);
  if (!isHttpUrl(value)) throw new FormError(`${label}은(는) http(s) URL이어야 합니다`);
  return value;
};

export const optionalUrl = (formData: FormData, key: string, label: string): string | null => {
  const value = text(formData, key);
  if (!value) return null;
  if (!isHttpUrl(value)) throw new FormError(`${label}은(는) http(s) URL이어야 합니다`);
  return value;
};

interface NumberRule {
  min?: number;
  max?: number;
  integer?: boolean;
  /** 필드가 비어 있을 때 사용할 값. 없으면 필수 필드로 취급한다 */
  fallback?: number;
}

/** 숫자 필드. 0도 유효한 값으로 취급하고, 숫자가 아니면 에러를 낸다 */
export const numberField = (
  formData: FormData,
  key: string,
  label: string,
  rule: NumberRule = {},
): number => {
  const raw = text(formData, key);
  if (!raw) {
    if (rule.fallback !== undefined) return rule.fallback;
    throw new FormError(`${label}을(를) 입력하세요`);
  }

  const value = Number(raw);
  if (!Number.isFinite(value)) throw new FormError(`${label}은(는) 숫자여야 합니다`);
  if (rule.integer && !Number.isInteger(value)) throw new FormError(`${label}은(는) 정수여야 합니다`);
  if (rule.min !== undefined && value < rule.min) throw new FormError(`${label}은(는) ${rule.min} 이상이어야 합니다`);
  if (rule.max !== undefined && value > rule.max) throw new FormError(`${label}은(는) ${rule.max} 이하여야 합니다`);
  return value;
};

/** 허용값 목록 중 하나여야 하는 필드 */
export const oneOf = <T extends string>(
  formData: FormData,
  key: string,
  label: string,
  allowed: readonly T[],
): T => {
  const value = requiredText(formData, key, label);
  if (!(allowed as readonly string[]).includes(value)) {
    throw new FormError(`${label} 값이 올바르지 않습니다`);
  }
  return value as T;
};

/**
 * 같은 name으로 여러 번 제출되는 필드(체크박스 그룹)를 허용값 목록으로 검증해 배열로 반환한다.
 * 각 값은 trim하고 빈 값·중복은 버린다. 하나도 선택하지 않으면 빈 배열이다 (선택 필드).
 */
export const listOf = <T extends string>(
  formData: FormData,
  key: string,
  label: string,
  allowed: readonly T[],
): T[] => {
  const values = formData
    .getAll(key)
    .map((value) => (typeof value === "string" ? value.trim() : ""))
    .filter(Boolean);

  for (const value of values) {
    if (!(allowed as readonly string[]).includes(value)) {
      throw new FormError(`${label} 값이 올바르지 않습니다`);
    }
  }
  return [...new Set(values)] as T[];
};
