// src/lib/api/parseQueryParams.test.ts
import { describe, it, expect } from "vitest";
import { NextRequest } from "next/server";
import { MAX_PAGE, parseQueryParams } from "./parseQueryParams";
import { ValidationError } from "./errors";
import type { ParamRules } from "./parseQueryParams";

const createRequest = (params: Record<string, string> = {}) => {
  const url = new URL("http://localhost:3000/api/test");
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  return new NextRequest(url);
};

describe("parseQueryParams — maxLength", () => {
  it("문자열이 최대 길이를 넘으면 INVALID_FILTER_VALUE를 던진다", () => {
    const req = new NextRequest(`http://localhost:3000/api/search?q=${"a".repeat(51)}`);

    expect(() => parseQueryParams(req, { q: { type: "string", maxLength: 50 } })).toThrow(
      expect.objectContaining({ code: "INVALID_FILTER_VALUE" }),
    );
  });

  it("최대 길이 이하면 통과한다", () => {
    const req = new NextRequest(`http://localhost:3000/api/search?q=${"a".repeat(50)}`);

    expect(parseQueryParams<{ q: string }>(req, { q: { type: "string", maxLength: 50 } }).q).toHaveLength(50);
  });
});

describe("parseQueryParams", () => {
  describe("필수 파라미터", () => {
    it("required 파라미터가 누락되면 ValidationError를 throw한다", () => {
      const rules: ParamRules = {
        categoryId: { type: "string", required: true },
      };

      expect(() => parseQueryParams(createRequest(), rules)).toThrow(
        ValidationError,
      );
    });

    it("required 파라미터가 존재하면 정상 파싱한다", () => {
      const rules: ParamRules = {
        categoryId: { type: "string", required: true },
      };

      const result = parseQueryParams<{ categoryId: string }>(
        createRequest({ categoryId: "seed-cat-outer" }),
        rules,
      );
      expect(result.categoryId).toBe("seed-cat-outer");
    });
  });

  describe("기본값", () => {
    it("파라미터가 없으면 default 값을 사용한다", () => {
      const rules: ParamRules = {
        page: { type: "number", default: 1 },
        limit: { type: "number", default: 20 },
      };

      const result = parseQueryParams<{ page: number; limit: number }>(
        createRequest(),
        rules,
      );
      expect(result.page).toBe(1);
      expect(result.limit).toBe(20);
    });

    it("파라미터가 있으면 default 대신 전달된 값을 사용한다", () => {
      const rules: ParamRules = {
        page: { type: "number", default: 1 },
      };

      const result = parseQueryParams<{ page: number }>(
        createRequest({ page: "3" }),
        rules,
      );
      expect(result.page).toBe(3);
    });
  });

  describe("number 타입", () => {
    it("숫자가 아닌 값이면 ValidationError를 throw한다", () => {
      const rules: ParamRules = { page: { type: "number" } };

      expect(() =>
        parseQueryParams(createRequest({ page: "abc" }), rules),
      ).toThrow(ValidationError);
    });

    it("min보다 작으면 ValidationError를 throw한다", () => {
      const rules: ParamRules = { page: { type: "number", min: 1 } };

      try {
        parseQueryParams(createRequest({ page: "0" }), rules);
        expect.fail("ValidationError가 throw되어야 한다");
      } catch (err) {
        expect(err).toBeInstanceOf(ValidationError);
        expect((err as ValidationError).code).toBe("INVALID_PAGINATION");
      }
    });

    it("max보다 크면 ValidationError를 throw한다", () => {
      const rules: ParamRules = { limit: { type: "number", max: 100 } };

      try {
        parseQueryParams(createRequest({ limit: "200" }), rules);
        expect.fail("ValidationError가 throw되어야 한다");
      } catch (err) {
        expect(err).toBeInstanceOf(ValidationError);
        expect((err as ValidationError).code).toBe("INVALID_PAGINATION");
      }
    });

    it("pagination이 아닌 number 필드는 INVALID_FILTER_VALUE 코드를 사용한다", () => {
      const rules: ParamRules = { price: { type: "number", min: 0 } };

      try {
        parseQueryParams(createRequest({ price: "-1" }), rules);
        expect.fail("ValidationError가 throw되어야 한다");
      } catch (err) {
        expect(err).toBeInstanceOf(ValidationError);
        expect((err as ValidationError).code).toBe("INVALID_FILTER_VALUE");
      }
    });

    it("min과 max 범위 내의 값은 정상 파싱한다", () => {
      const rules: ParamRules = {
        page: { type: "number", min: 1, max: 100 },
      };

      const result = parseQueryParams<{ page: number }>(
        createRequest({ page: "50" }),
        rules,
      );
      expect(result.page).toBe(50);
    });

    it("integer 규칙이 있으면 소수를 INVALID_PAGINATION으로 거부한다", () => {
      const rules: ParamRules = {
        page: { type: "number", min: 1, integer: true },
        limit: { type: "number", min: 1, max: 100, integer: true },
      };

      expect(() => parseQueryParams(createRequest({ limit: "1.5" }), rules)).toThrow(
        expect.objectContaining({ code: "INVALID_PAGINATION" }),
      );
      expect(() => parseQueryParams(createRequest({ page: "1.3" }), rules)).toThrow(
        expect.objectContaining({ code: "INVALID_PAGINATION" }),
      );
    });

    it("integer 규칙이 없으면 소수를 그대로 받는다", () => {
      const rules: ParamRules = { price: { type: "number", min: 0 } };

      expect(
        parseQueryParams<{ price: number }>(createRequest({ price: "1.5" }), rules).price,
      ).toBe(1.5);
    });

    it("pagination이 아닌 필드의 소수는 INVALID_FILTER_VALUE로 거부한다", () => {
      const rules: ParamRules = { perPage: { type: "number", integer: true } };

      expect(() => parseQueryParams(createRequest({ perPage: "2.5" }), rules)).toThrow(
        expect.objectContaining({ code: "INVALID_FILTER_VALUE" }),
      );
    });

    it("Infinity는 max 규칙이 없어도 숫자가 아닌 값으로 거부한다", () => {
      const rules: ParamRules = { page: { type: "number", min: 1 } };

      for (const value of ["Infinity", "-Infinity"]) {
        expect(() => parseQueryParams(createRequest({ page: value }), rules)).toThrow(
          expect.objectContaining({ code: "INVALID_PAGINATION" }),
        );
      }
    });

    it("1e30처럼 max를 넘는 page는 INVALID_PAGINATION으로 거부한다", () => {
      const rules: ParamRules = {
        page: { type: "number", min: 1, max: MAX_PAGE, integer: true },
      };

      for (const value of ["1e30", String(MAX_PAGE + 1)]) {
        expect(() => parseQueryParams(createRequest({ page: value }), rules)).toThrow(
          expect.objectContaining({
            code: "INVALID_PAGINATION",
            details: expect.objectContaining({ field: "page", max: MAX_PAGE }),
          }),
        );
      }
      expect(
        parseQueryParams<{ page: number }>(createRequest({ page: String(MAX_PAGE) }), rules).page,
      ).toBe(MAX_PAGE);
    });

    it("빈 값은 보내지 않은 것으로 보고 default를 사용한다", () => {
      const rules: ParamRules = {
        page: { type: "number", default: 1, min: 1, integer: true },
        limit: { type: "number", min: 1, integer: true },
      };

      const result = parseQueryParams<{ page: number; limit?: number }>(
        createRequest({ page: "", limit: "  " }),
        rules,
      );
      expect(result.page).toBe(1);
      expect(result.limit).toBeUndefined();
    });

    it("required인 number가 빈 값이면 MISSING_REQUIRED_FIELD를 던진다", () => {
      const rules: ParamRules = { page: { type: "number", required: true, min: 1 } };

      expect(() => parseQueryParams(createRequest({ page: "" }), rules)).toThrow(
        expect.objectContaining({ code: "MISSING_REQUIRED_FIELD" }),
      );
    });
  });

  describe("string enum", () => {
    it("허용되지 않는 값이면 ValidationError를 throw한다", () => {
      const rules: ParamRules = {
        gender: { type: "string", enum: ["male", "female"] },
      };

      try {
        parseQueryParams(createRequest({ gender: "unknown" }), rules);
        expect.fail("ValidationError가 throw되어야 한다");
      } catch (err) {
        expect(err).toBeInstanceOf(ValidationError);
        expect((err as ValidationError).code).toBe("INVALID_FILTER_VALUE");
      }
    });

    it("sort 필드의 enum 위반은 INVALID_SORT_VALUE 코드를 사용한다", () => {
      const rules: ParamRules = {
        sort: { type: "string", enum: ["price", "brand", "similarity"] },
      };

      try {
        parseQueryParams(createRequest({ sort: "invalid" }), rules);
        expect.fail("ValidationError가 throw되어야 한다");
      } catch (err) {
        expect(err).toBeInstanceOf(ValidationError);
        expect((err as ValidationError).code).toBe("INVALID_SORT_VALUE");
      }
    });

    it("허용된 enum 값은 정상 파싱한다", () => {
      const rules: ParamRules = {
        gender: { type: "string", enum: ["male", "female"] },
      };

      const result = parseQueryParams<{ gender: string }>(
        createRequest({ gender: "male" }),
        rules,
      );
      expect(result.gender).toBe("male");
    });
  });

  describe("boolean 타입", () => {
    it("'true'는 true로 변환한다", () => {
      const rules: ParamRules = { active: { type: "boolean" } };

      const result = parseQueryParams<{ active: boolean }>(
        createRequest({ active: "true" }),
        rules,
      );
      expect(result.active).toBe(true);
    });

    it("'1'은 true로 변환한다", () => {
      const rules: ParamRules = { active: { type: "boolean" } };

      const result = parseQueryParams<{ active: boolean }>(
        createRequest({ active: "1" }),
        rules,
      );
      expect(result.active).toBe(true);
    });

    it("그 외 값은 false로 변환한다", () => {
      const rules: ParamRules = { active: { type: "boolean" } };

      const result = parseQueryParams<{ active: boolean }>(
        createRequest({ active: "false" }),
        rules,
      );
      expect(result.active).toBe(false);
    });
  });

  describe("선택적 파라미터", () => {
    it("required가 아니고 default도 없으면 결과에 포함되지 않는다", () => {
      const rules: ParamRules = {
        color: { type: "string" },
      };

      const result = parseQueryParams<{ color?: string }>(
        createRequest(),
        rules,
      );
      expect(result.color).toBeUndefined();
    });
  });
});
