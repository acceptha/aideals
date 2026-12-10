import { describe, it, expect, vi, beforeEach } from "vitest";
import { Prisma } from "@prisma/client";
import { COLORS } from "@/lib/domain";

// ── auth mock ──
const ADMIN_SESSION = { user: { id: "u1", role: "admin" } };
let mockSession: unknown = ADMIN_SESSION;
vi.mock("@/lib/auth", () => ({
  auth: () => Promise.resolve(mockSession),
}));

// ── logger mock ──
vi.mock("@/lib/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

// ── next/cache mock ──
const mockRevalidatePath = vi.fn();
vi.mock("next/cache", () => ({
  revalidatePath: (...args: unknown[]) => mockRevalidatePath(...args),
}));

// ── data 계층 mock ──
const dataMocks = vi.hoisted(() => ({
  createCategory: vi.fn(),
  updateCategory: vi.fn(),
  deleteCategory: vi.fn(),
  createStyle: vi.fn(),
  updateStyle: vi.fn(),
  deleteStyle: vi.fn(),
  createProduct: vi.fn(),
  updateProduct: vi.fn(),
  deleteProduct: vi.fn(),
  createLink: vi.fn(),
  updateLink: vi.fn(),
  deleteLink: vi.fn(),
}));
vi.mock("@/lib/data/admin", () => dataMocks);

import * as actions from "./actions";

type ActionResult = { success: boolean; error?: string };
type AnyAction = (...args: unknown[]) => Promise<ActionResult>;
type FormFields = Record<string, string | string[]>;

const PERMISSION_ERROR = { success: false, error: "권한이 없습니다" };

const ENTITY_PATH: Record<string, string> = {
  Category: "/admin/categories",
  Style: "/admin/styles",
  Product: "/admin/products",
  Link: "/admin/purchase-links",
};

const form = (fields: FormFields): FormData => {
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    for (const item of Array.isArray(value) ? value : [value]) formData.append(key, item);
  }
  return formData;
};

const CATEGORY: FormFields = { name: "아우터", iconUrl: "https://cdn.example.com/outer.png", sortOrder: "2" };

const STYLE: FormFields = {
  celebName: "제니",
  imageUrl: "https://cdn.example.com/jennie.jpg",
  categoryId: "cat1",
  gender: "female",
  season: "winter",
  colors: ["블랙", "네이비"],
};

const PRODUCT: FormFields = {
  styleId: "style1",
  brandName: "무신사 스탠다드",
  productName: "울 코트",
  productImageUrl: "https://cdn.example.com/coat.jpg",
  representativePrice: "129000",
  similarityScore: "0.85",
};

const LINK: FormFields = {
  productId: "prod1",
  platformName: "무신사",
  platformLogoUrl: "https://cdn.example.com/musinsa.png",
  price: "129000",
  productUrl: "https://www.musinsa.com/products/1",
  inStock: "true",
};

/** 어떤 액션에 넘겨도 검증을 통과하는 폼 (권한 검사가 빠진 액션이 data 계층까지 도달하도록) */
const EVERYTHING: FormFields = { ...CATEGORY, ...STYLE, ...PRODUCT, ...LINK };

const actionEntries = Object.entries(actions) as [string, AnyAction][];

/** 액션 이름 규칙(create/update/delete + 엔티티 + Action)에 맞춰 유효한 인자로 호출한다 */
const callAction = (name: string, action: AnyAction, fields: FormFields = EVERYTHING) => {
  if (name.startsWith("create")) return action(form(fields));
  if (name.startsWith("update")) return action("id1", form(fields));
  return action("id1");
};

const expectNoDataCall = () => {
  for (const fn of Object.values(dataMocks)) expect(fn).not.toHaveBeenCalled();
};

beforeEach(() => {
  vi.clearAllMocks();
  for (const fn of Object.values(dataMocks)) fn.mockReset();
  mockSession = ADMIN_SESSION;
});

describe("관리자 Server Actions 공통", () => {
  it("export된 것은 모두 [create|update|delete][엔티티]Action 형식의 함수다", () => {
    expect(actionEntries.length).toBeGreaterThanOrEqual(12);
    for (const [name, action] of actionEntries) {
      expect(name).toMatch(/^(create|update|delete)(Category|Style|Product|Link)Action$/);
      expect(typeof action).toBe("function");
    }
  });

  it.each(actionEntries)("%s: 비로그인이면 권한 에러를 반환하고 data 계층을 호출하지 않는다", async (name, action) => {
    mockSession = null;

    await expect(callAction(name, action)).resolves.toEqual(PERMISSION_ERROR);

    expectNoDataCall();
    expect(mockRevalidatePath).not.toHaveBeenCalled();
  });

  it.each(actionEntries)("%s: 일반 사용자면 권한 에러를 반환하고 data 계층을 호출하지 않는다", async (name, action) => {
    mockSession = { user: { id: "u2", role: "user" } };

    await expect(callAction(name, action)).resolves.toEqual(PERMISSION_ERROR);

    expectNoDataCall();
    expect(mockRevalidatePath).not.toHaveBeenCalled();
  });

  it.each(actionEntries)("%s: 성공하면 자기 data 함수만 호출하고 해당 관리자 목록을 재검증한다", async (name, action) => {
    const dataFnName = name.replace(/Action$/, "") as keyof typeof dataMocks;
    const entity = name.replace(/^(create|update|delete)|Action$/g, "");

    await expect(callAction(name, action)).resolves.toEqual({ success: true });

    expect(dataMocks[dataFnName]).toHaveBeenCalledOnce();
    for (const [otherName, fn] of Object.entries(dataMocks)) {
      if (otherName !== dataFnName) expect(fn).not.toHaveBeenCalled();
    }
    expect(mockRevalidatePath.mock.calls).toEqual([[ENTITY_PATH[entity]]]);
  });

  it.each(actionEntries)("%s: data 계층이 P2025를 던지면 대상 없음 안내를 반환하고 재검증하지 않는다", async (name, action) => {
    const dataFnName = name.replace(/Action$/, "") as keyof typeof dataMocks;
    dataMocks[dataFnName].mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError("Record to update not found.", {
        code: "P2025",
        clientVersion: "5",
      }),
    );

    const result = await callAction(name, action);

    expect(result).toEqual({
      success: false,
      error: "대상을 찾을 수 없습니다. 이미 삭제되었을 수 있습니다",
    });
    expect(mockRevalidatePath).not.toHaveBeenCalled();
  });

  it("예상하지 못한 에러는 내부 메시지를 결과에 노출하지 않고 재검증하지 않는다", async () => {
    dataMocks.deleteProduct.mockRejectedValue(new Error("connect ECONNREFUSED 10.0.0.7:5432"));

    const result = await actions.deleteProductAction("prod1");

    expect(result.success).toBe(false);
    expect(result.error).toBeTruthy();
    expect(result.error).not.toContain("ECONNREFUSED");
    expect(result.error).not.toContain("10.0.0.7");
    expect(mockRevalidatePath).not.toHaveBeenCalled();
  });

  it("삭제·수정 액션은 전달받은 id를 그대로 data 계층에 넘긴다", async () => {
    await actions.deleteLinkAction("link-9");
    await actions.updateCategoryAction("cat-3", form(CATEGORY));

    expect(dataMocks.deleteLink).toHaveBeenCalledWith("link-9");
    expect(dataMocks.updateCategory.mock.calls[0][0]).toBe("cat-3");
  });
});

describe("구매처 액션 (createLinkAction / updateLinkAction)", () => {
  it("유효한 입력이면 숫자·불리언으로 변환한 값을 저장한다", async () => {
    await expect(actions.createLinkAction(form(LINK))).resolves.toEqual({ success: true });

    expect(dataMocks.createLink).toHaveBeenCalledWith({
      productId: "prod1",
      platformName: "무신사",
      platformLogoUrl: "https://cdn.example.com/musinsa.png",
      price: 129000,
      productUrl: "https://www.musinsa.com/products/1",
      inStock: true,
    });
  });

  it("수정 시에는 productId 없이 id와 파싱된 값만 넘긴다", async () => {
    await actions.updateLinkAction("link1", form({ ...LINK, platformLogoUrl: "" }));

    expect(dataMocks.updateLink).toHaveBeenCalledWith("link1", {
      platformName: "무신사",
      platformLogoUrl: null,
      price: 129000,
      productUrl: "https://www.musinsa.com/products/1",
      inStock: true,
    });
  });

  it.each([
    ["0", "1 이상"],
    ["-100", "1 이상"],
    ["1000.5", "정수"],
    ["", "입력하세요"],
    ["12,900", "숫자"],
  ])("가격이 '%s'이면 거부하고 저장하지 않는다", async (price, reason) => {
    const created = await actions.createLinkAction(form({ ...LINK, price }));
    const updated = await actions.updateLinkAction("link1", form({ ...LINK, price }));

    for (const result of [created, updated]) {
      expect(result.success).toBe(false);
      expect(result.error).toContain("가격");
      expect(result.error).toContain(reason);
    }
    expectNoDataCall();
    expect(mockRevalidatePath).not.toHaveBeenCalled();
  });

  it.each(["javascript:alert(1)", "data:text/html,<script>1</script>", "/products/1", "musinsa.com/products/1"])(
    "상품 URL이 '%s'이면 거부한다",
    async (productUrl) => {
      const created = await actions.createLinkAction(form({ ...LINK, productUrl }));
      const updated = await actions.updateLinkAction("link1", form({ ...LINK, productUrl }));

      for (const result of [created, updated]) {
        expect(result).toEqual({ success: false, error: "상품 URL은(는) http(s) URL이어야 합니다" });
      }
      expectNoDataCall();
      expect(mockRevalidatePath).not.toHaveBeenCalled();
    },
  );

  it("로고 URL이 http(s)가 아니면 거부한다", async () => {
    const result = await actions.createLinkAction(form({ ...LINK, platformLogoUrl: "javascript:alert(1)" }));

    expect(result.success).toBe(false);
    expect(result.error).toContain("로고 URL");
    expectNoDataCall();
  });

  it("inStock은 값이 'false'일 때만 false다", async () => {
    await actions.createLinkAction(form({ ...LINK, inStock: "false" }));
    await actions.updateLinkAction("link1", form({ ...LINK, inStock: "false" }));

    expect(dataMocks.createLink.mock.calls[0][0]).toMatchObject({ inStock: false });
    expect(dataMocks.updateLink.mock.calls[0][1]).toMatchObject({ inStock: false });
  });

  it.each([
    ["필드가 없으면", undefined],
    ["'true'이면", "true"],
    ["'on'이면", "on"],
  ])("inStock %s true다", async (_label, inStock) => {
    const fields: FormFields = { ...LINK };
    delete fields.inStock;
    if (inStock !== undefined) fields.inStock = inStock;

    await actions.createLinkAction(form(fields));

    expect(dataMocks.createLink.mock.calls[0][0]).toMatchObject({ inStock: true });
  });

  it("productId가 없으면 생성을 거부한다", async () => {
    const result = await actions.createLinkAction(form({ ...LINK, productId: " " }));

    expect(result.success).toBe(false);
    expectNoDataCall();
  });
});

describe("상품 액션 (createProductAction / updateProductAction)", () => {
  it("대표가격 0을 유효한 값으로 저장한다", async () => {
    const result = await actions.createProductAction(form({ ...PRODUCT, representativePrice: "0" }));

    expect(result).toEqual({ success: true });
    expect(dataMocks.createProduct).toHaveBeenCalledWith({
      styleId: "style1",
      brandName: "무신사 스탠다드",
      productName: "울 코트",
      productImageUrl: "https://cdn.example.com/coat.jpg",
      representativePrice: 0,
      similarityScore: 0.85,
    });
  });

  it("수정 시에는 styleId를 넘기지 않는다", async () => {
    await actions.updateProductAction("prod1", form(PRODUCT));

    const [id, data] = dataMocks.updateProduct.mock.calls[0];
    expect(id).toBe("prod1");
    expect(data).toEqual({
      brandName: "무신사 스탠다드",
      productName: "울 코트",
      productImageUrl: "https://cdn.example.com/coat.jpg",
      representativePrice: 129000,
      similarityScore: 0.85,
    });
  });

  it.each(["-1", "1000.5", ""])("대표가격이 '%s'이면 거부한다", async (representativePrice) => {
    const result = await actions.createProductAction(form({ ...PRODUCT, representativePrice }));

    expect(result.success).toBe(false);
    expect(result.error).toContain("대표가격");
    expectNoDataCall();
  });

  it.each(["1.01", "85", "-0.1"])("유사도가 허용 범위(0~1)를 벗어난 '%s'이면 거부한다", async (similarityScore) => {
    const created = await actions.createProductAction(form({ ...PRODUCT, similarityScore }));
    const updated = await actions.updateProductAction("prod1", form({ ...PRODUCT, similarityScore }));

    for (const result of [created, updated]) {
      expect(result.success).toBe(false);
      expect(result.error).toContain("유사도");
    }
    expectNoDataCall();
    expect(mockRevalidatePath).not.toHaveBeenCalled();
  });

  it("유사도 경계값 0과 1은 허용하고, 비어 있으면 0으로 저장한다", async () => {
    await actions.createProductAction(form({ ...PRODUCT, similarityScore: "1" }));
    await actions.createProductAction(form({ ...PRODUCT, similarityScore: "0" }));
    await actions.createProductAction(form({ ...PRODUCT, similarityScore: "" }));

    expect(dataMocks.createProduct.mock.calls.map(([data]) => data.similarityScore)).toEqual([1, 0, 0]);
  });

  it("상품 이미지 URL이 http(s)가 아니면 거부한다", async () => {
    const result = await actions.createProductAction(
      form({ ...PRODUCT, productImageUrl: "javascript:alert(1)" }),
    );

    expect(result.success).toBe(false);
    expectNoDataCall();
  });
});

describe("스타일 액션 (createStyleAction / updateStyleAction)", () => {
  it("반복 제출된 colors를 배열로, 빈 선택 필드를 null로 저장한다", async () => {
    await expect(actions.createStyleAction(form(STYLE))).resolves.toEqual({ success: true });

    expect(dataMocks.createStyle).toHaveBeenCalledWith({
      celebName: "제니",
      imageUrl: "https://cdn.example.com/jennie.jpg",
      categoryId: "cat1",
      gender: "female",
      season: "winter",
      colors: ["블랙", "네이비"],
      sourceUrl: null,
      photographer: null,
      sourceName: null,
      licenseType: null,
    });
  });

  it("COLORS의 모든 값을 허용한다", async () => {
    await actions.updateStyleAction("style1", form({ ...STYLE, colors: [...COLORS] }));

    expect(dataMocks.updateStyle.mock.calls[0][0]).toBe("style1");
    expect(dataMocks.updateStyle.mock.calls[0][1].colors).toEqual([...COLORS]);
  });

  it("색상을 하나도 선택하지 않으면 빈 배열로 저장한다", async () => {
    const fields: FormFields = { ...STYLE };
    delete fields.colors;

    await actions.createStyleAction(form(fields));

    expect(dataMocks.createStyle.mock.calls[0][0].colors).toEqual([]);
  });

  it.each([
    ["COLORS에 없는 값", ["블랙", "black"]],
    ["쉼표로 이어 붙인 값", ["블랙,화이트"]],
  ])("colors에 %s이 있으면 거부한다", async (_label, colors) => {
    const created = await actions.createStyleAction(form({ ...STYLE, colors }));
    const updated = await actions.updateStyleAction("style1", form({ ...STYLE, colors }));

    for (const result of [created, updated]) {
      expect(result).toEqual({ success: false, error: "색상 값이 올바르지 않습니다" });
    }
    expectNoDataCall();
    expect(mockRevalidatePath).not.toHaveBeenCalled();
  });

  it.each(["unisex", "MALE", ""])("성별이 '%s'이면 거부한다", async (gender) => {
    const created = await actions.createStyleAction(form({ ...STYLE, gender }));
    const updated = await actions.updateStyleAction("style1", form({ ...STYLE, gender }));

    for (const result of [created, updated]) {
      expect(result.success).toBe(false);
      expect(result.error).toContain("성별");
    }
    expectNoDataCall();
  });

  it("시즌이 허용값이 아니면 거부한다", async () => {
    const result = await actions.createStyleAction(form({ ...STYLE, season: "all" }));

    expect(result).toEqual({ success: false, error: "시즌 값이 올바르지 않습니다" });
    expectNoDataCall();
  });

  it.each([
    ["imageUrl", "javascript:alert(1)"],
    ["sourceUrl", "data:text/html,x"],
  ])("%s이 http(s)가 아니면 거부한다", async (key, value) => {
    const result = await actions.createStyleAction(form({ ...STYLE, [key]: value }));

    expect(result.success).toBe(false);
    expect(result.error).toContain("http(s)");
    expectNoDataCall();
  });
});

describe("카테고리 액션 (createCategoryAction / updateCategoryAction)", () => {
  it("유효한 입력을 저장한다", async () => {
    await expect(actions.createCategoryAction(form(CATEGORY))).resolves.toEqual({ success: true });

    expect(dataMocks.createCategory).toHaveBeenCalledWith({
      name: "아우터",
      iconUrl: "https://cdn.example.com/outer.png",
      sortOrder: 2,
    });
  });

  it("아이콘 URL과 정렬순서가 비어 있으면 null과 0으로 저장한다", async () => {
    await actions.updateCategoryAction("cat1", form({ name: " 상의 ", iconUrl: "", sortOrder: "" }));

    expect(dataMocks.updateCategory).toHaveBeenCalledWith("cat1", {
      name: "상의",
      iconUrl: null,
      sortOrder: 0,
    });
  });

  it.each(["javascript:alert(1)", "/icons/outer.png"])("아이콘 URL이 '%s'이면 거부한다", async (iconUrl) => {
    const created = await actions.createCategoryAction(form({ ...CATEGORY, iconUrl }));
    const updated = await actions.updateCategoryAction("cat1", form({ ...CATEGORY, iconUrl }));

    for (const result of [created, updated]) {
      expect(result).toEqual({ success: false, error: "아이콘 URL은(는) http(s) URL이어야 합니다" });
    }
    expectNoDataCall();
    expect(mockRevalidatePath).not.toHaveBeenCalled();
  });

  it.each([
    ["카테고리명이 공백", { name: "   " }],
    ["정렬순서가 소수", { sortOrder: "1.5" }],
    ["정렬순서가 문자", { sortOrder: "첫번째" }],
  ])("%s이면 거부한다", async (_label, override) => {
    const result = await actions.createCategoryAction(form({ ...CATEGORY, ...override }));

    expect(result.success).toBe(false);
    expectNoDataCall();
  });
});
