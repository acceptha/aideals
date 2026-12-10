import { describe, it, expect, vi, beforeEach } from "vitest";
import { Prisma } from "@prisma/client";

// ── auth mock ──
let mockSession: unknown = { user: { id: "u1", role: "admin" } };
let mockAuthError: Error | null = null;
vi.mock("@/lib/auth", () => ({
  auth: () => (mockAuthError ? Promise.reject(mockAuthError) : Promise.resolve(mockSession)),
}));

// ── logger mock ──
const mockError = vi.fn();
const mockWarn = vi.fn();
vi.mock("@/lib/logger", () => ({
  logger: {
    info: vi.fn(),
    warn: (...args: unknown[]) => mockWarn(...args),
    error: (...args: unknown[]) => mockError(...args),
  },
}));

import {
  FormError,
  listOf,
  numberField,
  oneOf,
  optionalText,
  optionalUrl,
  requiredText,
  requiredUrl,
  runAdminAction,
} from "./actionUtils";

const form = (fields: Record<string, string>): FormData => {
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) formData.set(key, value);
  return formData;
};

describe("runAdminAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSession = { user: { id: "u1", role: "admin" } };
    mockAuthError = null;
  });

  it("admin이 아니면 fn을 실행하지 않고 거부한다", async () => {
    mockSession = { user: { id: "u2", role: "user" } };
    const fn = vi.fn();

    await expect(runAdminAction("test", fn)).resolves.toEqual({
      success: false,
      error: "권한이 없습니다",
    });
    expect(fn).not.toHaveBeenCalled();
  });

  it("비로그인이면 거부한다", async () => {
    mockSession = null;

    const result = await runAdminAction("test", vi.fn());

    expect(result.success).toBe(false);
  });

  it("user가 없는 세션 객체는 권한 에러로 거부하고 fn을 실행하지 않는다", async () => {
    mockSession = { expires: "2099-01-01T00:00:00.000Z" };
    const fn = vi.fn();

    await expect(runAdminAction("test", fn)).resolves.toEqual({
      success: false,
      error: "권한이 없습니다",
    });
    expect(fn).not.toHaveBeenCalled();
    expect(mockError).not.toHaveBeenCalled();
  });

  it("세션 조회가 실패하면 로그를 남기고 내부 메시지 없이 일반 실패를 반환한다", async () => {
    mockAuthError = new Error("Can't reach database server at 10.0.0.1:5432");
    const fn = vi.fn();

    const result = await runAdminAction("test", fn);

    expect(result.success).toBe(false);
    expect(result.error).not.toContain("10.0.0.1");
    expect(result.error).not.toBe("권한이 없습니다");
    expect(fn).not.toHaveBeenCalled();
    expect(mockError).toHaveBeenCalledOnce();
  });

  it("성공하면 success: true를 반환한다", async () => {
    await expect(runAdminAction("test", async () => {})).resolves.toEqual({ success: true });
  });

  it("FormError는 메시지를 그대로 전달한다", async () => {
    const result = await runAdminAction("test", async () => {
      throw new FormError("가격을(를) 입력하세요");
    });

    expect(result).toEqual({ success: false, error: "가격을(를) 입력하세요" });
    expect(mockError).not.toHaveBeenCalled();
  });

  it("FK 제약 위반(P2003)은 하위 데이터 안내 메시지로 변환한다", async () => {
    const result = await runAdminAction("test", async () => {
      throw new Prisma.PrismaClientKnownRequestError("fk", { code: "P2003", clientVersion: "5" });
    });

    expect(result.error).toContain("하위 데이터");
  });

  it("알 수 없는 에러는 로그를 남기고 내부 메시지를 노출하지 않는다", async () => {
    const result = await runAdminAction("test", async () => {
      throw new Error("connection refused at 10.0.0.1");
    });

    expect(result.success).toBe(false);
    expect(result.error).not.toContain("10.0.0.1");
    expect(mockError).toHaveBeenCalledOnce();
  });

  describe("로그", () => {
    it("실패 로그에 스택, Prisma 에러 코드, 수행자 id를 남긴다", async () => {
      const result = await runAdminAction("deleteStyle", async () => {
        throw new Prisma.PrismaClientKnownRequestError("pool timeout", {
          code: "P2024",
          clientVersion: "5",
        });
      });

      expect(result).toEqual({
        success: false,
        error: "처리 중 오류가 발생했습니다. 잠시 후 다시 시도하세요",
      });
      expect(mockError).toHaveBeenCalledOnce();
      const [message, options] = mockError.mock.calls[0];
      expect(message).toBe("관리자 액션 실패");
      expect(options.context).toBe("admin:deleteStyle");
      expect(options.data).toMatchObject({
        userId: "u1",
        prismaCode: "P2024",
        error: "pool timeout",
      });
      expect(options.data.stack).toEqual(expect.any(String));
    });

    it("로그에는 수행자 id만 남기고 이메일·이름은 남기지 않는다", async () => {
      mockSession = {
        user: { id: "u1", role: "admin", email: "admin@example.com", name: "홍길동" },
      };

      await runAdminAction("test", async () => {
        throw new Error("boom");
      });

      const logged = JSON.stringify(mockError.mock.calls[0]);
      expect(logged).toContain("u1");
      expect(logged).not.toContain("admin@example.com");
      expect(logged).not.toContain("홍길동");
    });

    it("권한 거부는 사용자 id와 함께 warn으로 남긴다", async () => {
      mockSession = { user: { id: "u2", role: "user" } };

      await runAdminAction("deleteStyle", vi.fn());

      expect(mockError).not.toHaveBeenCalled();
      expect(mockWarn).toHaveBeenCalledOnce();
      const [message, options] = mockWarn.mock.calls[0];
      expect(message).toBe("관리자 액션 권한 거부");
      expect(options.context).toBe("admin:deleteStyle");
      expect(options.data).toEqual({ userId: "u2", reason: "not_admin" });
    });

    it("비로그인 거부도 warn으로 남긴다", async () => {
      mockSession = null;

      await runAdminAction("test", vi.fn());

      expect(mockWarn).toHaveBeenCalledOnce();
      expect(mockWarn.mock.calls[0][1].data).toEqual({
        userId: undefined,
        reason: "unauthenticated",
      });
    });

    it("입력 검증 실패는 error도 warn도 남기지 않는다", async () => {
      await runAdminAction("test", async () => {
        throw new FormError("가격을(를) 입력하세요");
      });

      expect(mockError).not.toHaveBeenCalled();
      expect(mockWarn).not.toHaveBeenCalled();
    });

    it("알려진 DB 제약 위반은 error가 아니라 warn으로 남긴다", async () => {
      await runAdminAction("deleteCategory", async () => {
        throw new Prisma.PrismaClientKnownRequestError("fk", { code: "P2003", clientVersion: "5" });
      });

      expect(mockError).not.toHaveBeenCalled();
      expect(mockWarn).toHaveBeenCalledOnce();
      expect(mockWarn.mock.calls[0][1].data).toMatchObject({ userId: "u1", prismaCode: "P2003" });
    });
  });
});

describe("FormData 필드 리더", () => {
  it("requiredText는 공백만 있으면 에러를 낸다", () => {
    expect(requiredText(form({ name: "  아우터 " }), "name", "카테고리명")).toBe("아우터");
    expect(() => requiredText(form({ name: "   " }), "name", "카테고리명")).toThrow(FormError);
  });

  it("optionalText는 비어 있으면 null을 반환한다", () => {
    expect(optionalText(form({ iconUrl: "" }), "iconUrl")).toBeNull();
    expect(optionalText(form({}), "iconUrl")).toBeNull();
  });

  it("numberField는 0을 유효한 값으로 취급한다", () => {
    expect(numberField(form({ score: "0" }), "score", "유사도", { min: 0, max: 1 })).toBe(0);
  });

  it("numberField는 숫자가 아니거나 범위를 벗어나면 에러를 낸다", () => {
    expect(() => numberField(form({ price: "abc" }), "price", "가격")).toThrow("숫자");
    expect(() => numberField(form({ price: "-1" }), "price", "가격", { min: 1 })).toThrow("1 이상");
    expect(() => numberField(form({ score: "1.5" }), "score", "유사도", { max: 1 })).toThrow("1 이하");
    expect(() => numberField(form({ price: "10.5" }), "price", "가격", { integer: true })).toThrow("정수");
  });

  it("numberField는 비어 있으면 fallback을 쓰고, fallback이 없으면 필수로 본다", () => {
    expect(numberField(form({}), "sortOrder", "정렬순서", { fallback: 0 })).toBe(0);
    expect(() => numberField(form({}), "price", "가격")).toThrow("입력하세요");
  });

  it("URL 필드는 http(s)만 허용한다", () => {
    expect(requiredUrl(form({ u: "https://www.musinsa.com/products/1" }), "u", "상품 URL")).toBe(
      "https://www.musinsa.com/products/1",
    );
    expect(() => requiredUrl(form({ u: "javascript:alert(1)" }), "u", "상품 URL")).toThrow(FormError);
    expect(() => optionalUrl(form({ u: "data:text/html,x" }), "u", "로고 URL")).toThrow(FormError);
    expect(optionalUrl(form({ u: "" }), "u", "로고 URL")).toBeNull();
  });

  it("oneOf는 허용값이 아니면 에러를 낸다", () => {
    expect(oneOf(form({ gender: "male" }), "gender", "성별", ["male", "female"])).toBe("male");
    expect(() => oneOf(form({ gender: "robot" }), "gender", "성별", ["male", "female"])).toThrow(FormError);
  });

  describe("listOf", () => {
    const allowed = ["블랙", "화이트", "네이비"] as const;

    const multi = (key: string, values: string[]): FormData => {
      const formData = new FormData();
      for (const value of values) formData.append(key, value);
      return formData;
    };

    it("같은 name으로 제출된 값들을 배열로 반환한다", () => {
      expect(listOf(multi("colors", ["블랙", "네이비"]), "colors", "색상", allowed)).toEqual(["블랙", "네이비"]);
    });

    it("값을 trim하고 빈 값과 중복을 버린다", () => {
      expect(
        listOf(multi("colors", [" 블랙 ", "", "   ", "블랙", "화이트"]), "colors", "색상", allowed),
      ).toEqual(["블랙", "화이트"]);
    });

    it("하나도 선택하지 않으면 빈 배열을 반환한다", () => {
      expect(listOf(form({}), "colors", "색상", allowed)).toEqual([]);
      expect(listOf(form({ colors: "" }), "colors", "색상", allowed)).toEqual([]);
    });

    it("허용값이 아닌 값이 섞여 있으면 에러를 낸다", () => {
      expect(() => listOf(multi("colors", ["블랙", "black"]), "colors", "색상", allowed)).toThrow(FormError);
      expect(() => listOf(multi("colors", ["블랙", "black"]), "colors", "색상", allowed)).toThrow(
        "색상 값이 올바르지 않습니다",
      );
    });

    it("쉼표로 이어 붙인 한 개의 값은 허용하지 않는다", () => {
      expect(() => listOf(form({ colors: "블랙,화이트" }), "colors", "색상", allowed)).toThrow(FormError);
    });
  });
});
