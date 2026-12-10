import { describe, it, expect, vi, beforeEach } from "vitest";
import { Writable } from "node:stream";
import { NextRequest } from "next/server";
import type { RouteContext } from "@/lib/api/withErrorHandler";

// ── env mock ──
const mockEnv: Record<string, string | undefined> = {
  CRON_SECRET: "test-secret-1234567890",
};
vi.mock("@/lib/env", () => ({
  env: new Proxy({} as Record<string, string | undefined>, {
    get: (_, key: string) => mockEnv[key],
  }),
}));

// ── cloudinary mock ──
// upload_stream(options, callback) → Writable. 스트림을 끝까지 소비한 뒤
// mockUploadResult 결과로 callback을 호출한다 (Error면 실패 콜백).
let mockUploadResult: unknown;
const mockUploadStream = vi.fn(
  (_options: unknown, callback: (error?: unknown, res?: unknown) => void) =>
    new Writable({
      write(_chunk, _enc, next) {
        next();
      },
      final(done) {
        if (mockUploadResult instanceof Error) {
          callback({ message: mockUploadResult.message }, undefined);
        } else {
          callback(undefined, mockUploadResult);
        }
        done();
      },
    }),
);
let mockCloudinary: unknown = { uploader: { upload_stream: mockUploadStream } };
vi.mock("@/lib/cloudinary", () => ({
  get cloudinary() {
    return mockCloudinary;
  },
}));

// ── auth mock (토큰이 없을 때 관리자 세션으로 폴백) ──
let mockSession: unknown = null;
vi.mock("@/lib/auth", () => ({
  auth: () => Promise.resolve(mockSession),
}));

// ── logger mock ──
vi.mock("@/lib/logger", () => ({
  logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
}));

import { POST } from "./route";

const TOKEN = "test-secret-1234567890";
const dummyCtx: RouteContext = { params: Promise.resolve({}) };

function createFile(
  options?: Partial<{ name: string; type: string; sizeBytes: number }>,
): File {
  const {
    name = "test.jpg",
    type = "image/jpeg",
    sizeBytes = 100,
  } = options ?? {};
  return new File([new Uint8Array(sizeBytes)], name, { type });
}

function createReq(options?: {
  token?: string;
  file?: File | null;
  folder?: string;
  tags?: string;
  contentLength?: number;
}): NextRequest {
  const { token, file, folder, tags, contentLength } = options ?? {};
  const formData = new FormData();

  // file === undefined → 기본 파일 첨부, file === null → 파일 미첨부
  if (file !== null) {
    formData.append("file", file ?? createFile());
  }
  if (folder) formData.append("folder", folder);
  if (tags) formData.append("tags", tags);

  const headers: Record<string, string> = {};
  if (token) headers["authorization"] = `Bearer ${token}`;
  if (contentLength !== undefined) headers["content-length"] = String(contentLength);

  return new NextRequest("http://localhost:3000/api/admin/upload", {
    method: "POST",
    headers,
    body: formData,
  });
}

describe("POST /api/admin/upload", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEnv.CRON_SECRET = TOKEN;
    mockSession = null;
    mockUploadResult = undefined;
    mockCloudinary = { uploader: { upload_stream: mockUploadStream } };
  });

  // ── 인증 ──

  it("토큰이 없으면 401을 반환한다", async () => {
    const res = await POST(createReq(), dummyCtx);
    const body = await res.json();

    expect(res.status).toBe(401);
    expect(body.code).toBe("AUTH_REQUIRED");
  });

  it("잘못된 토큰이면 401을 반환한다", async () => {
    const res = await POST(createReq({ token: "wrong" }), dummyCtx);
    const body = await res.json();

    expect(res.status).toBe(401);
    expect(body.code).toBe("AUTH_REQUIRED");
  });

  it("토큰이 없어도 관리자 세션이면 인증을 통과한다", async () => {
    mockSession = { user: { id: "u1", role: "admin" } };

    // 인증을 통과해 다음 단계(파일 검증)까지 진행된다
    const res = await POST(createReq({ file: null }), dummyCtx);
    const body = await res.json();

    expect(res.status).toBe(400);
    expect(body.code).toBe("UPLOAD_NO_FILE");
  });

  it("토큰이 없고 일반 사용자 세션이면 403을 반환한다", async () => {
    mockSession = { user: { id: "u2", role: "user" } };

    const res = await POST(createReq(), dummyCtx);
    const body = await res.json();

    expect(res.status).toBe(403);
    expect(body.code).toBe("AUTH_FORBIDDEN");
  });

  // ── Cloudinary 설정 ──

  it("Cloudinary가 미설정이면 503을 반환한다", async () => {
    mockCloudinary = null;

    const res = await POST(createReq({ token: TOKEN }), dummyCtx);
    const body = await res.json();

    expect(res.status).toBe(503);
    expect(body.code).toBe("CLOUDINARY_NOT_CONFIGURED");
  });

  // ── 파일 검증 ──

  it("파일이 없으면 400을 반환한다", async () => {
    const res = await POST(createReq({ token: TOKEN, file: null }), dummyCtx);
    const body = await res.json();

    expect(res.status).toBe(400);
    expect(body.code).toBe("UPLOAD_NO_FILE");
  });

  it("허용되지 않는 파일 형식이면 400을 반환한다", async () => {
    const file = createFile({ name: "test.gif", type: "image/gif" });

    const res = await POST(createReq({ token: TOKEN, file }), dummyCtx);
    const body = await res.json();

    expect(res.status).toBe(400);
    expect(body.code).toBe("UPLOAD_INVALID_TYPE");
    expect(body.details.allowed).toContain("image/jpeg");
  });

  it("파일 크기가 10MB를 초과하면 413을 반환한다", async () => {
    const file = createFile({ sizeBytes: 10 * 1024 * 1024 + 1 });

    const res = await POST(createReq({ token: TOKEN, file }), dummyCtx);
    const body = await res.json();

    expect(res.status).toBe(413);
    expect(body.code).toBe("UPLOAD_FILE_TOO_LARGE");
    expect(body.details.maxBytes).toBe(10 * 1024 * 1024);
  });

  it("Content-Length가 한도를 넘으면 본문을 읽지 않고 413을 반환한다", async () => {
    const req = createReq({
      token: TOKEN,
      contentLength: 10 * 1024 * 1024 + 64 * 1024 + 1,
    });
    const formDataSpy = vi.spyOn(req, "formData");

    const res = await POST(req, dummyCtx);
    const body = await res.json();

    expect(res.status).toBe(413);
    expect(body.code).toBe("UPLOAD_FILE_TOO_LARGE");
    expect(body.details.maxBytes).toBe(10 * 1024 * 1024);
    expect(formDataSpy).not.toHaveBeenCalled();
    expect(mockUploadStream).not.toHaveBeenCalled();
  });

  it("Content-Length가 multipart 여유분 이내면 본문 검증으로 넘어간다", async () => {
    const req = createReq({
      token: TOKEN,
      file: null,
      contentLength: 10 * 1024 * 1024 + 1024,
    });

    const res = await POST(req, dummyCtx);
    const body = await res.json();

    // Content-Length 검사를 통과해 파일 검증 단계까지 진행된다
    expect(res.status).toBe(400);
    expect(body.code).toBe("UPLOAD_NO_FILE");
  });

  it("Content-Length가 없어도 본문을 읽은 뒤 크기 검사로 413을 반환한다", async () => {
    const file = createFile({ sizeBytes: 10 * 1024 * 1024 + 1 });
    const req = createReq({ token: TOKEN, file });
    expect(req.headers.get("content-length")).toBeNull();

    const res = await POST(req, dummyCtx);
    const body = await res.json();

    expect(res.status).toBe(413);
    expect(body.details.actualBytes).toBe(10 * 1024 * 1024 + 1);
  });

  it("허용되지 않는 폴더면 400을 반환한다", async () => {
    const res = await POST(
      createReq({ token: TOKEN, folder: "hack" }),
      dummyCtx,
    );
    const body = await res.json();

    expect(res.status).toBe(400);
    expect(body.code).toBe("UPLOAD_INVALID_FOLDER");
    expect(body.details.allowed).toContain("styles");
  });

  // ── 성공 ──

  it("유효한 요청이면 업로드 결과를 반환한다", async () => {
    mockUploadResult = {
      secure_url:
        "https://res.cloudinary.com/xxx/image/upload/v1/aideals/products/test.jpg",
      public_id: "aideals/products/test",
      width: 400,
      height: 500,
      format: "jpg",
      bytes: 12345,
    };

    const res = await POST(
      createReq({ token: TOKEN, folder: "products", tags: "outer,winter" }),
      dummyCtx,
    );
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.data).toEqual({
      url: "https://res.cloudinary.com/xxx/image/upload/v1/aideals/products/test.jpg",
      publicId: "aideals/products/test",
      width: 400,
      height: 500,
      format: "jpg",
      bytes: 12345,
    });
    expect(mockUploadStream).toHaveBeenCalledWith(
      expect.objectContaining({
        folder: "aideals/products",
        tags: ["outer", "winter"],
        resource_type: "image",
      }),
      expect.any(Function),
    );
  });

  it("Cloudinary 호출에 20초 timeout 옵션을 전달한다", async () => {
    mockUploadResult = { secure_url: "u", public_id: "p", width: 1, height: 1, format: "jpg", bytes: 1 };

    await POST(createReq({ token: TOKEN }), dummyCtx);

    expect(mockUploadStream).toHaveBeenCalledWith(
      expect.objectContaining({ timeout: 20_000 }),
      expect.any(Function),
    );
  });

  // ── 실패 ──

  it("Cloudinary가 시간 초과되면 502 UPLOAD_FAILED를 반환한다", async () => {
    // SDK가 timeout 시 콜백에 넘기는 에러의 형태 (cloudinary/lib/uploader.js)
    mockUploadStream.mockImplementationOnce((_options, callback) => {
      queueMicrotask(() =>
        callback({ message: "Request Timeout", http_code: 499, name: "TimeoutError" }, undefined),
      );
      return new Writable({
        write(_chunk, _enc, next) {
          next();
        },
      });
    });

    const res = await POST(createReq({ token: TOKEN }), dummyCtx);
    const body = await res.json();

    expect(res.status).toBe(502);
    expect(body.code).toBe("UPLOAD_FAILED");
  });

  it("Cloudinary 업로드 실패 시 502를 반환한다", async () => {
    mockUploadResult = new Error("Cloudinary timeout");

    const res = await POST(createReq({ token: TOKEN }), dummyCtx);
    const body = await res.json();

    expect(res.status).toBe(502);
    expect(body.code).toBe("UPLOAD_FAILED");
  });
});
