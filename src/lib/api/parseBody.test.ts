// src/lib/api/parseBody.test.ts
import { describe, it, expect } from "vitest";
import { NextRequest } from "next/server";
import { ValidationError } from "./errors";
import {
  MAX_URL_LENGTH,
  oneOf,
  optionalHttpUrl,
  optionalString,
  parseJsonBody,
  requiredHttpUrl,
  requiredString,
  stringArray,
} from "./parseBody";

const createRequest = (body?: string): NextRequest =>
  new NextRequest("http://localhost:3000/api/test", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
  });

describe("parseJsonBody", () => {
  it("JSON 객체를 그대로 반환한다", async () => {
    const body = await parseJsonBody(createRequest(JSON.stringify({ a: 1, b: "x" })));

    expect(body).toEqual({ a: 1, b: "x" });
  });

  it("JSON 형식이 아니면 400 MISSING_REQUIRED_FIELD를 던진다", async () => {
    const promise = parseJsonBody(createRequest("{not-json"));

    await expect(promise).rejects.toBeInstanceOf(ValidationError);
    await expect(parseJsonBody(createRequest("{not-json"))).rejects.toMatchObject({
      statusCode: 400,
      code: "MISSING_REQUIRED_FIELD",
    });
  });

  it("본문이 비어 있으면 400을 던진다", async () => {
    await expect(parseJsonBody(createRequest())).rejects.toMatchObject({
      statusCode: 400,
      code: "MISSING_REQUIRED_FIELD",
    });
  });

  it.each([
    ["null", "null", "null"],
    ["배열", "[1,2]", "array"],
    ["문자열", '"text"', "string"],
    ["숫자", "42", "number"],
    ["불리언", "true", "boolean"],
  ])("객체가 아닌 본문(%s)이면 400을 던진다", async (_label, raw, received) => {
    await expect(parseJsonBody(createRequest(raw))).rejects.toMatchObject({
      statusCode: 400,
      code: "MISSING_REQUIRED_FIELD",
      details: { received },
    });
  });
});

describe("requiredString", () => {
  it("문자열을 trim해서 반환한다", () => {
    expect(requiredString({ name: "  Jane  " }, "name")).toBe("Jane");
  });

  it.each([
    ["없음", {}],
    ["null", { name: null }],
    ["빈 문자열", { name: "" }],
    ["공백뿐", { name: "   " }],
  ])("값이 %s이면 MISSING_REQUIRED_FIELD와 필드명을 던진다", (_label, body) => {
    expect(() => requiredString(body, "name")).toThrow(
      expect.objectContaining({
        statusCode: 400,
        code: "MISSING_REQUIRED_FIELD",
        details: { field: "name" },
      }),
    );
  });

  it.each([
    ["숫자", 123, "number"],
    ["불리언", true, "boolean"],
    ["객체", { a: 1 }, "object"],
    ["배열", ["a"], "array"],
  ])("문자열이 아니면(%s) INVALID_FILTER_VALUE를 던진다", (_label, value, received) => {
    expect(() => requiredString({ name: value }, "name")).toThrow(
      expect.objectContaining({
        statusCode: 400,
        code: "INVALID_FILTER_VALUE",
        details: { field: "name", expected: "string", received },
      }),
    );
  });

  it("최대 길이 이하면 통과하고, 넘으면 INVALID_FILTER_VALUE를 던진다", () => {
    expect(requiredString({ name: "a".repeat(10) }, "name", { maxLength: 10 })).toHaveLength(10);
    expect(() => requiredString({ name: "a".repeat(11) }, "name", { maxLength: 10 })).toThrow(
      expect.objectContaining({
        code: "INVALID_FILTER_VALUE",
        details: { field: "name", maxLength: 10, received: 11 },
      }),
    );
  });

  it("길이는 trim한 뒤의 값으로 센다", () => {
    expect(requiredString({ name: `  ${"a".repeat(10)}  ` }, "name", { maxLength: 10 })).toHaveLength(10);
  });
});

describe("optionalString", () => {
  it("문자열을 trim해서 반환한다", () => {
    expect(optionalString({ note: " hi " }, "note")).toBe("hi");
  });

  it.each([
    ["없음", {}],
    ["null", { note: null }],
    ["빈 문자열", { note: "" }],
    ["공백뿐", { note: "  " }],
  ])("값이 %s이면 undefined를 반환한다", (_label, body) => {
    expect(optionalString(body, "note")).toBeUndefined();
  });

  it("문자열이 아니면 INVALID_FILTER_VALUE를 던진다", () => {
    expect(() => optionalString({ note: 0 }, "note")).toThrow(
      expect.objectContaining({ code: "INVALID_FILTER_VALUE", details: expect.objectContaining({ field: "note" }) }),
    );
  });

  it("최대 길이를 넘으면 INVALID_FILTER_VALUE를 던진다", () => {
    expect(() => optionalString({ note: "abcdef" }, "note", { maxLength: 5 })).toThrow(
      expect.objectContaining({ code: "INVALID_FILTER_VALUE" }),
    );
  });
});

describe("requiredHttpUrl", () => {
  it.each(["https://example.com/a?b=1", "http://example.com"])("http(s) URL(%s)을 반환한다", (url) => {
    expect(requiredHttpUrl({ url }, "url")).toBe(url);
  });

  it.each([
    "javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "file:///etc/passwd",
    "ftp://example.com/a.png",
    "//example.com/a.png",
    "not a url",
  ])("http(s)가 아닌 값(%s)이면 INVALID_FILTER_VALUE와 필드명을 던진다", (url) => {
    expect(() => requiredHttpUrl({ url }, "url")).toThrow(
      expect.objectContaining({
        statusCode: 400,
        code: "INVALID_FILTER_VALUE",
        details: { field: "url" },
      }),
    );
  });

  it("없으면 MISSING_REQUIRED_FIELD를 던진다", () => {
    expect(() => requiredHttpUrl({}, "url")).toThrow(
      expect.objectContaining({ code: "MISSING_REQUIRED_FIELD", details: { field: "url" } }),
    );
  });

  it("문자열이 아니면 TypeError가 아니라 INVALID_FILTER_VALUE를 던진다", () => {
    expect(() => requiredHttpUrl({ url: 123 }, "url")).toThrow(
      expect.objectContaining({ code: "INVALID_FILTER_VALUE" }),
    );
  });

  it(`기본 최대 길이(${MAX_URL_LENGTH}자)를 넘으면 INVALID_FILTER_VALUE를 던진다`, () => {
    const url = `https://example.com/${"a".repeat(MAX_URL_LENGTH)}`;

    expect(() => requiredHttpUrl({ url }, "url")).toThrow(
      expect.objectContaining({
        code: "INVALID_FILTER_VALUE",
        details: expect.objectContaining({ field: "url", maxLength: MAX_URL_LENGTH }),
      }),
    );
  });
});

describe("optionalHttpUrl", () => {
  it("없으면 undefined를 반환한다", () => {
    expect(optionalHttpUrl({}, "url")).toBeUndefined();
    expect(optionalHttpUrl({ url: null }, "url")).toBeUndefined();
    expect(optionalHttpUrl({ url: " " }, "url")).toBeUndefined();
  });

  it("http(s) URL이면 반환한다", () => {
    expect(optionalHttpUrl({ url: "https://example.com" }, "url")).toBe("https://example.com");
  });

  it("값이 있는데 http(s)가 아니면 INVALID_FILTER_VALUE를 던진다", () => {
    expect(() => optionalHttpUrl({ url: "javascript:alert(1)" }, "url")).toThrow(
      expect.objectContaining({ code: "INVALID_FILTER_VALUE", details: { field: "url" } }),
    );
  });
});

describe("stringArray", () => {
  const rule = { maxItems: 3, maxItemLength: 5 };

  it("각 항목을 trim하고 빈 값·중복을 버린다", () => {
    expect(stringArray({ tags: [" a ", "b", "", "  ", "a"] }, "tags", { maxItems: 10, maxItemLength: 5 })).toEqual([
      "a",
      "b",
    ]);
  });

  it("없거나 null이면 빈 배열을 반환한다", () => {
    expect(stringArray({}, "tags", rule)).toEqual([]);
    expect(stringArray({ tags: null }, "tags", rule)).toEqual([]);
  });

  it.each([
    ["문자열", "a,b", "string"],
    ["객체", { 0: "a" }, "object"],
    ["숫자", 1, "number"],
  ])("배열이 아니면(%s) INVALID_FILTER_VALUE를 던진다", (_label, value, received) => {
    expect(() => stringArray({ tags: value }, "tags", rule)).toThrow(
      expect.objectContaining({
        statusCode: 400,
        code: "INVALID_FILTER_VALUE",
        details: { field: "tags", expected: "string[]", received },
      }),
    );
  });

  it("문자열이 아닌 항목이 있으면 인덱스와 함께 INVALID_FILTER_VALUE를 던진다", () => {
    expect(() => stringArray({ tags: ["a", 2] }, "tags", rule)).toThrow(
      expect.objectContaining({
        code: "INVALID_FILTER_VALUE",
        details: expect.objectContaining({ field: "tags", index: 1, received: "number" }),
      }),
    );
  });

  it("최대 개수까지는 통과하고, 넘으면 INVALID_FILTER_VALUE를 던진다", () => {
    expect(stringArray({ tags: ["a", "b", "c"] }, "tags", rule)).toHaveLength(3);
    expect(() => stringArray({ tags: ["a", "b", "c", "d"] }, "tags", rule)).toThrow(
      expect.objectContaining({
        code: "INVALID_FILTER_VALUE",
        details: { field: "tags", maxItems: 3, received: 4 },
      }),
    );
  });

  it("항목이 최대 길이까지는 통과하고, 넘으면 INVALID_FILTER_VALUE를 던진다", () => {
    expect(stringArray({ tags: ["abcde"] }, "tags", rule)).toEqual(["abcde"]);
    expect(() => stringArray({ tags: ["ok", "abcdef"] }, "tags", rule)).toThrow(
      expect.objectContaining({
        code: "INVALID_FILTER_VALUE",
        details: { field: "tags", index: 1, maxItemLength: 5, received: 6 },
      }),
    );
  });
});

describe("oneOf", () => {
  const allowed = ["styles", "products"] as const;

  it("허용값이면 그대로 반환한다", () => {
    expect(oneOf({ folder: "products" }, "folder", allowed)).toBe("products");
  });

  it("없으면 fallback을 반환한다", () => {
    expect(oneOf({}, "folder", allowed, { fallback: "styles" })).toBe("styles");
    expect(oneOf({ folder: null }, "folder", allowed, { fallback: "styles" })).toBe("styles");
  });

  it("없고 fallback도 없으면 MISSING_REQUIRED_FIELD를 던진다", () => {
    expect(() => oneOf({}, "folder", allowed)).toThrow(
      expect.objectContaining({ code: "MISSING_REQUIRED_FIELD", details: { field: "folder" } }),
    );
  });

  it("허용값이 아니면 INVALID_FILTER_VALUE와 허용 목록을 던진다", () => {
    expect(() => oneOf({ folder: "hack" }, "folder", allowed)).toThrow(
      expect.objectContaining({
        statusCode: 400,
        code: "INVALID_FILTER_VALUE",
        details: { field: "folder", allowed: ["styles", "products"], received: "hack" },
      }),
    );
  });

  it("빈 문자열은 fallback으로 대체하지 않고 거부한다", () => {
    expect(() => oneOf({ folder: "" }, "folder", allowed, { fallback: "styles" })).toThrow(
      expect.objectContaining({ code: "INVALID_FILTER_VALUE" }),
    );
  });

  it("문자열이 아니면 값 대신 타입만 알리고 거부한다", () => {
    expect(() => oneOf({ folder: ["styles"] }, "folder", allowed)).toThrow(
      expect.objectContaining({
        code: "INVALID_FILTER_VALUE",
        details: expect.objectContaining({ field: "folder", received: "array" }),
      }),
    );
  });

  it("code를 지정하면 그 에러 코드로 던진다", () => {
    expect(() => oneOf({ folder: "hack" }, "folder", allowed, { code: "UPLOAD_INVALID_FOLDER" })).toThrow(
      expect.objectContaining({ statusCode: 400, code: "UPLOAD_INVALID_FOLDER" }),
    );
  });
});
