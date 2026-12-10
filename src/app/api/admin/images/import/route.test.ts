import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import type { RouteContext } from "@/lib/api/withErrorHandler";

// ── auth mock ──
let mockSession: unknown = { user: { id: "u1", role: "admin" } };
vi.mock("@/lib/auth", () => ({
  auth: () => Promise.resolve(mockSession),
}));

// ── next/server mock (after만 교체 — NextRequest/NextResponse는 실제 구현) ──
// after()는 요청 스코프 밖에서 호출하면 throw하므로, 등록된 작업을 모아 두고
// 테스트에서 "응답 이후" 시점에 직접 실행한다.
type AfterTask = () => unknown;
const afterTasks: AfterTask[] = [];
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (task: AfterTask) => {
    afterTasks.push(task);
  },
}));

const runAfterTasks = async (): Promise<void> => {
  for (const task of afterTasks.splice(0)) await task();
};

// ── cloudinary mock ──
const mockUpload = vi.fn();
let mockCloudinary: unknown = { uploader: { upload: mockUpload } };
vi.mock("@/lib/cloudinary", () => ({
  get cloudinary() {
    return mockCloudinary;
  },
}));

// ── unsplash mock ──
const mockTrigger = vi.fn();
vi.mock("@/lib/unsplash", () => ({
  triggerUnsplashDownload: (url: string) => mockTrigger(url),
}));

// ── logger mock ──
vi.mock("@/lib/logger", () => ({
  logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
}));

import { logger } from "@/lib/logger";
import { POST } from "./route";

const dummyCtx: RouteContext = { params: Promise.resolve({}) };

const VALID_BODY = {
  imageUrl: "https://images.unsplash.com/photo-1?ixid=abc",
  sourceUrl: "https://unsplash.com/photos/p1",
  photographer: "Jane",
  sourceName: "Unsplash",
  licenseType: "unsplash",
  downloadTracker: "https://api.unsplash.com/photos/p1/download",
};

const UPLOAD_RESULT = {
  secure_url: "https://res.cloudinary.com/demo/image/upload/v1/aideals/styles/x.jpg",
  public_id: "aideals/styles/x",
  width: 1000,
  height: 1500,
};

function createReq(body: unknown): NextRequest {
  return new NextRequest("http://localhost:3000/api/admin/images/import", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

describe("POST /api/admin/images/import", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    afterTasks.length = 0;
    mockSession = { user: { id: "u1", role: "admin" } };
    mockCloudinary = { uploader: { upload: mockUpload } };
  });

  // ── 인증 ──

  it("로그인하지 않으면 401을 반환한다", async () => {
    mockSession = null;

    const res = await POST(createReq(VALID_BODY), dummyCtx);
    const body = await res.json();

    expect(res.status).toBe(401);
    expect(body.code).toBe("AUTH_REQUIRED");
  });

  it("관리자가 아니면 403을 반환한다", async () => {
    mockSession = { user: { id: "u1", role: "user" } };

    const res = await POST(createReq(VALID_BODY), dummyCtx);
    const body = await res.json();

    expect(res.status).toBe(403);
    expect(body.code).toBe("AUTH_FORBIDDEN");
  });

  // ── 설정/검증 ──

  it("Cloudinary가 미설정이면 503을 반환한다", async () => {
    mockCloudinary = null;

    const res = await POST(createReq(VALID_BODY), dummyCtx);

    expect(res.status).toBe(503);
  });

  it("JSON이 아니면 400을 반환한다", async () => {
    const res = await POST(createReq("not-json"), dummyCtx);
    const body = await res.json();

    expect(res.status).toBe(400);
    expect(body.code).toBe("MISSING_REQUIRED_FIELD");
  });

  it.each([
    ["배열", [VALID_BODY]],
    ["null", null],
    ["문자열", "text"],
    ["숫자", 1],
  ])("본문이 객체가 아니면(%s) 400을 반환한다", async (_label, payload) => {
    const res = await POST(createReq(payload), dummyCtx);
    const body = await res.json();

    expect(res.status).toBe(400);
    expect(body.code).toBe("MISSING_REQUIRED_FIELD");
    expect(mockUpload).not.toHaveBeenCalled();
  });

  it("imageUrl이 문자열이 아니면 500이 아니라 400을 반환한다", async () => {
    const res = await POST(createReq({ ...VALID_BODY, imageUrl: 123 }), dummyCtx);
    const body = await res.json();

    expect(res.status).toBe(400);
    expect(body.code).toBe("INVALID_FILTER_VALUE");
    expect(body.details.field).toBe("imageUrl");
    expect(mockUpload).not.toHaveBeenCalled();
  });

  it.each(["sourceUrl", "photographer", "sourceName", "licenseType", "downloadTracker", "folder"])(
    "%s가 문자열이 아니면 400을 반환한다",
    async (field) => {
      const res = await POST(createReq({ ...VALID_BODY, [field]: { a: 1 } }), dummyCtx);
      const body = await res.json();

      expect(res.status).toBe(400);
      expect(body.details.field).toBe(field);
      expect(mockUpload).not.toHaveBeenCalled();
    },
  );

  it.each(["javascript:alert(1)", "data:text/html,<script>alert(1)</script>", "not a url"])(
    "http(s)가 아닌 sourceUrl(%s)은 400을 반환한다",
    async (sourceUrl) => {
      const res = await POST(createReq({ ...VALID_BODY, sourceUrl }), dummyCtx);
      const body = await res.json();

      expect(res.status).toBe(400);
      expect(body.code).toBe("INVALID_FILTER_VALUE");
      expect(body.details.field).toBe("sourceUrl");
      expect(mockUpload).not.toHaveBeenCalled();
    },
  );

  it("sourceName이 100자를 넘으면 400을 반환한다 (Cloudinary 태그로 쓰이는 값)", async () => {
    const res = await POST(createReq({ ...VALID_BODY, sourceName: "a".repeat(101) }), dummyCtx);
    const body = await res.json();

    expect(res.status).toBe(400);
    expect(body.code).toBe("INVALID_FILTER_VALUE");
    expect(body.details.field).toBe("sourceName");
    expect(mockUpload).not.toHaveBeenCalled();
  });

  it("photographer가 200자를 넘으면 400을 반환한다", async () => {
    const res = await POST(createReq({ ...VALID_BODY, photographer: "a".repeat(201) }), dummyCtx);
    const body = await res.json();

    expect(res.status).toBe(400);
    expect(body.details.field).toBe("photographer");
  });

  it("필수 필드가 없으면 400과 필드명을 반환한다", async () => {
    const res = await POST(createReq({ ...VALID_BODY, photographer: " " }), dummyCtx);
    const body = await res.json();

    expect(res.status).toBe(400);
    expect(body.details.field).toBe("photographer");
  });

  it("http(s)가 아닌 imageUrl은 400을 반환한다", async () => {
    const res = await POST(createReq({ ...VALID_BODY, imageUrl: "file:///etc/passwd" }), dummyCtx);
    const body = await res.json();

    expect(res.status).toBe(400);
    expect(body.details.field).toBe("imageUrl");
    expect(mockUpload).not.toHaveBeenCalled();
  });

  it("허용되지 않는 폴더면 400을 반환한다", async () => {
    const res = await POST(createReq({ ...VALID_BODY, folder: "hack" }), dummyCtx);
    const body = await res.json();

    expect(res.status).toBe(400);
    expect(body.code).toBe("UPLOAD_INVALID_FOLDER");
  });

  // ── 성공/실패 ──

  it("Cloudinary로 복사하고 출처 메타데이터를 함께 반환한다", async () => {
    mockUpload.mockResolvedValue({
      secure_url: "https://res.cloudinary.com/demo/image/upload/v1/aideals/styles/x.jpg",
      public_id: "aideals/styles/x",
      width: 1000,
      height: 1500,
    });

    const res = await POST(createReq(VALID_BODY), dummyCtx);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data).toEqual({
      cloudinaryUrl: "https://res.cloudinary.com/demo/image/upload/v1/aideals/styles/x.jpg",
      publicId: "aideals/styles/x",
      width: 1000,
      height: 1500,
      photographer: "Jane",
      sourceUrl: "https://unsplash.com/photos/p1",
      sourceName: "Unsplash",
      licenseType: "unsplash",
    });
    expect(mockUpload).toHaveBeenCalledWith(
      VALID_BODY.imageUrl,
      expect.objectContaining({ folder: "aideals/styles", tags: ["imported", "unsplash"] }),
    );
  });

  it("Cloudinary 호출에 20초 timeout 옵션을 전달한다", async () => {
    mockUpload.mockResolvedValue(UPLOAD_RESULT);

    await POST(createReq(VALID_BODY), dummyCtx);

    expect(mockUpload).toHaveBeenCalledWith(
      VALID_BODY.imageUrl,
      expect.objectContaining({ timeout: 20_000 }),
    );
  });

  it("Cloudinary 호출에 허용 형식(allowed_formats)을 전달한다", async () => {
    mockUpload.mockResolvedValue(UPLOAD_RESULT);

    await POST(createReq(VALID_BODY), dummyCtx);

    expect(mockUpload).toHaveBeenCalledWith(
      VALID_BODY.imageUrl,
      expect.objectContaining({ allowed_formats: ["jpg", "png", "webp", "avif"] }),
    );
  });

  it("licenseType이 없으면 null로 응답한다", async () => {
    mockUpload.mockResolvedValue(UPLOAD_RESULT);

    const res = await POST(createReq({ ...VALID_BODY, licenseType: undefined }), dummyCtx);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data.licenseType).toBeNull();
  });

  it("Cloudinary가 시간 초과되면 502 UPLOAD_FAILED를 반환한다", async () => {
    // SDK가 timeout 시 reject하는 값의 형태 (cloudinary/lib/uploader.js)
    mockUpload.mockRejectedValue({
      error: { message: "Request Timeout", http_code: 499, name: "TimeoutError" },
    });

    const res = await POST(createReq(VALID_BODY), dummyCtx);
    const body = await res.json();

    expect(res.status).toBe(502);
    expect(body.code).toBe("UPLOAD_FAILED");
  });

  it("다운로드 트리거를 기다리지 않고 응답한 뒤 after에서 실행한다", async () => {
    mockUpload.mockResolvedValue(UPLOAD_RESULT);
    // 끝나지 않는 트리거 — 응답이 이를 기다린다면 테스트가 타임아웃된다
    mockTrigger.mockReturnValue(new Promise<void>(() => {}));

    const res = await POST(createReq(VALID_BODY), dummyCtx);

    expect(res.status).toBe(200);
    expect(mockTrigger).not.toHaveBeenCalled();
    expect(afterTasks).toHaveLength(1);

    void afterTasks[0]();
    expect(mockTrigger).toHaveBeenCalledWith(VALID_BODY.downloadTracker);
  });

  it("다운로드 트리거가 실패해도 요청은 성공하고 로그만 남긴다", async () => {
    mockUpload.mockResolvedValue(UPLOAD_RESULT);
    mockTrigger.mockRejectedValue(new Error("unsplash down"));

    const res = await POST(createReq(VALID_BODY), dummyCtx);

    expect(res.status).toBe(200);
    await expect(runAfterTasks()).resolves.toBeUndefined();
    expect(logger.warn).toHaveBeenCalledWith(
      "Unsplash 다운로드 트리거 실패",
      expect.objectContaining({ context: "images/import" }),
    );
  });

  it("downloadTracker가 없으면 트리거를 예약하지 않는다", async () => {
    mockUpload.mockResolvedValue(UPLOAD_RESULT);

    const res = await POST(createReq({ ...VALID_BODY, downloadTracker: undefined }), dummyCtx);

    expect(res.status).toBe(200);
    expect(afterTasks).toHaveLength(0);
  });

  it("Cloudinary 복사 실패 시 502를 반환한다", async () => {
    mockUpload.mockRejectedValue(new Error("fetch failed"));

    const res = await POST(createReq(VALID_BODY), dummyCtx);
    const body = await res.json();

    expect(res.status).toBe(502);
    expect(body.code).toBe("UPLOAD_FAILED");
    expect(afterTasks).toHaveLength(0);
    expect(mockTrigger).not.toHaveBeenCalled();
  });
});
