"use client";

import { useState } from "react";
import { CloudinaryImage } from "@/components/CloudinaryImage";
import { ImageSearchModal } from "@/components/admin/ImageSearchModal.client";
import { useAdminCrud } from "@/components/admin/useAdminCrud";
import {
  createStyleAction,
  updateStyleAction,
  deleteStyleAction,
} from "../actions";
import { COLORS, GENDERS, GENDER_LABEL, SEASONS, SEASON_LABEL } from "@/lib/domain";
import { isCloudinaryUrl } from "@/lib/image";
import type { ImageImportResult } from "@/types/api";

interface StyleRow {
  id: string;
  celebName: string;
  imageUrl: string;
  categoryId: string;
  colors: string[];
  gender: string;
  season: string;
  sourceUrl: string | null;
  photographer: string | null;
  sourceName: string | null;
  licenseType: string | null;
  createdAt: Date;
  category: { name: string };
  _count: { products: number };
}

interface Props {
  initialData: StyleRow[];
  categories: { id: string; name: string }[];
}

interface ImageState {
  imageUrl: string;
  sourceUrl: string;
  photographer: string;
  sourceName: string;
  licenseType: string;
}

const emptyImage: ImageState = {
  imageUrl: "",
  sourceUrl: "",
  photographer: "",
  sourceName: "",
  licenseType: "",
};

const fromImport = (r: ImageImportResult): ImageState => ({
  imageUrl: r.cloudinaryUrl,
  sourceUrl: r.sourceUrl,
  photographer: r.photographer,
  sourceName: r.sourceName,
  licenseType: r.licenseType ?? "",
});

const fromRow = (s: StyleRow): ImageState => ({
  imageUrl: s.imageUrl,
  sourceUrl: s.sourceUrl ?? "",
  photographer: s.photographer ?? "",
  sourceName: s.sourceName ?? "",
  licenseType: s.licenseType ?? "",
});

export const StyleManager = ({ initialData, categories }: Props) => {
  // 새 스타일 폼의 이미지 상태 (검색 결과 또는 직접 URL 입력)
  const [createImage, setCreateImage] = useState<ImageState>(emptyImage);
  // 수정 폼의 이미지 상태 (편집 진입 시 기존 값으로 초기화)
  const [editImage, setEditImage] = useState<ImageState>(emptyImage);

  // 이미지 검색 모달 — "create" | "edit" | null
  const [searchTarget, setSearchTarget] = useState<"create" | "edit" | null>(null);

  const {
    editId,
    setEditId,
    showForm,
    setShowForm,
    error,
    isPending,
    handleCreate,
    handleUpdate,
    handleDelete,
  } = useAdminCrud({
    create: createStyleAction,
    update: updateStyleAction,
    remove: deleteStyleAction,
    confirmDeleteMessage: (name) => `"${name}" 스타일을 삭제하시겠습니까?`,
    onCreated: () => setCreateImage(emptyImage),
    onUpdated: () => setEditImage(emptyImage),
  });

  const handleImported = (r: ImageImportResult) => {
    if (searchTarget === "create") setCreateImage(fromImport(r));
    else if (searchTarget === "edit") setEditImage(fromImport(r));
  };

  const startEdit = (style: StyleRow) => {
    setEditId(style.id);
    setEditImage(fromRow(style));
    setShowForm(false);
  };

  return (
    <div>
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold text-gray-900">스타일 관리</h1>
        <button
          onClick={() => {
            setShowForm(!showForm);
            setEditId(null);
            setCreateImage(emptyImage);
          }}
          className="rounded-md bg-gray-900 px-4 py-2 text-sm text-white hover:bg-gray-800"
        >
          {showForm ? "취소" : "추가"}
        </button>
      </div>

      {error && (
        <div className="mt-4 rounded-md bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
      )}

      {showForm && (
        <form action={handleCreate} className="mt-4 rounded-lg border border-gray-200 bg-white p-4">
          <h2 className="mb-3 text-sm font-semibold text-gray-700">새 스타일</h2>

          <ImagePicker
            image={createImage}
            onChange={setCreateImage}
            onSearch={() => setSearchTarget("create")}
          />

          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
            <input name="celebName" placeholder="셀럽명" required className="rounded-md border border-gray-300 px-3 py-2 text-sm" />
            <select name="categoryId" required className="rounded-md border border-gray-300 px-3 py-2 text-sm">
              <option value="">카테고리 선택</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
            <select name="gender" required className="rounded-md border border-gray-300 px-3 py-2 text-sm">
              <option value="">성별</option>
              {GENDERS.map((g) => <option key={g} value={g}>{GENDER_LABEL[g]}</option>)}
            </select>
            <select name="season" required className="rounded-md border border-gray-300 px-3 py-2 text-sm">
              <option value="">시즌</option>
              {SEASONS.map((s) => <option key={s} value={s}>{SEASON_LABEL[s]}</option>)}
            </select>
          </div>

          <ColorCheckboxes selected={[]} />

          <button type="submit" disabled={isPending} className="mt-3 rounded-md bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700 disabled:opacity-50">
            {isPending ? "저장 중..." : "저장"}
          </button>
        </form>
      )}

      <div className="mt-6 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-200 text-left text-gray-500">
              <th className="pb-2 font-medium">셀럽</th>
              <th className="pb-2 font-medium">카테고리</th>
              <th className="pb-2 font-medium">성별</th>
              <th className="pb-2 font-medium">시즌</th>
              <th className="pb-2 font-medium">색상</th>
              <th className="pb-2 font-medium">출처</th>
              <th className="pb-2 font-medium">상품 수</th>
              <th className="pb-2 font-medium">작업</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {initialData.map((style) =>
              editId === style.id ? (
                <tr key={style.id} className="bg-yellow-50">
                  <td colSpan={8} className="p-3">
                    <form action={(fd) => handleUpdate(style.id, fd)} className="space-y-3">
                      <ImagePicker
                        image={editImage}
                        onChange={setEditImage}
                        onSearch={() => setSearchTarget("edit")}
                      />
                      <div className="flex flex-wrap items-center gap-3">
                        <input name="celebName" defaultValue={style.celebName} required className="rounded-md border border-gray-300 px-3 py-1.5 text-sm" />
                        <select name="categoryId" defaultValue={style.categoryId} className="rounded-md border border-gray-300 px-3 py-1.5 text-sm">
                          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </select>
                        <select name="gender" defaultValue={style.gender} className="rounded-md border border-gray-300 px-3 py-1.5 text-sm">
                          {GENDERS.map((g) => <option key={g} value={g}>{GENDER_LABEL[g]}</option>)}
                        </select>
                        <select name="season" defaultValue={style.season} className="rounded-md border border-gray-300 px-3 py-1.5 text-sm">
                          {SEASONS.map((s) => <option key={s} value={s}>{SEASON_LABEL[s]}</option>)}
                        </select>
                        <ColorCheckboxes selected={style.colors} />
                        <button type="submit" disabled={isPending} className="rounded-md bg-blue-600 px-3 py-1.5 text-sm text-white disabled:opacity-50">저장</button>
                        <button type="button" onClick={() => setEditId(null)} className="text-sm text-gray-500">취소</button>
                      </div>
                    </form>
                  </td>
                </tr>
              ) : (
                <tr key={style.id} className="hover:bg-gray-50">
                  <td className="py-3 font-medium text-gray-900">{style.celebName}</td>
                  <td className="py-3 text-gray-500">{style.category.name}</td>
                  <td className="py-3 text-gray-500">{GENDER_LABEL[style.gender] ?? style.gender}</td>
                  <td className="py-3 text-gray-500">{SEASON_LABEL[style.season] ?? style.season}</td>
                  <td className="py-3 text-gray-500">{style.colors.join(", ")}</td>
                  <td className="py-3 text-xs text-gray-400">
                    {style.photographer ? `${style.photographer} / ${style.sourceName ?? ""}` : "-"}
                  </td>
                  <td className="py-3 text-gray-500">{style._count.products}</td>
                  <td className="py-3">
                    <button onClick={() => startEdit(style)} className="mr-2 text-blue-600 hover:text-blue-800">수정</button>
                    <button onClick={() => handleDelete(style.id, style.celebName)} disabled={isPending} className="text-red-600 hover:text-red-800 disabled:opacity-50">삭제</button>
                  </td>
                </tr>
              ),
            )}
          </tbody>
        </table>
      </div>

      <ImageSearchModal
        open={searchTarget !== null}
        folder="styles"
        onClose={() => setSearchTarget(null)}
        onImported={handleImported}
      />
    </div>
  );
};

interface ColorCheckboxesProps {
  /** 미리 체크할 색상. COLORS에 없는 레거시 값은 체크되지 않고, 저장하면 제거된다 */
  selected: string[];
}

// 같은 name의 체크박스 여러 개 → 서버에서 listOf(formData.getAll)로 읽는다
const ColorCheckboxes = ({ selected }: ColorCheckboxesProps) => (
  <fieldset className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5">
    <legend className="mb-1 text-xs font-semibold text-gray-500">색상</legend>
    {COLORS.map((color) => (
      <label key={color} className="flex items-center gap-1 text-sm text-gray-700">
        <input
          type="checkbox"
          name="colors"
          value={color}
          defaultChecked={selected.includes(color)}
          className="rounded border-gray-300"
        />
        {color}
      </label>
    ))}
  </fieldset>
);

interface ImagePickerProps {
  image: ImageState;
  onChange: (image: ImageState) => void;
  onSearch: () => void;
}

const ImagePicker = ({ image, onChange, onSearch }: ImagePickerProps) => (
  <div className="rounded-md border border-gray-200 bg-gray-50 p-3">
    <div className="flex items-start gap-3">
      <div className="relative h-24 w-24 flex-shrink-0 overflow-hidden rounded-md bg-gray-200">
        {image.imageUrl ? (
          // Cloudinary URL은 96px 썸네일 변환으로 요청한다. 직접 붙여 넣은 그 외 URL은
          // 쿼리를 덧붙이면 깨질 수 있어(서명 URL 등) 원본 그대로 불러온다
          <CloudinaryImage
            src={image.imageUrl}
            alt="미리보기"
            fill
            sizes="96px"
            className="object-cover"
            unoptimized={!isCloudinaryUrl(image.imageUrl)}
          />
        ) : (
          <div className="flex h-full items-center justify-center text-[10px] text-gray-400">
            이미지 없음
          </div>
        )}
      </div>

      <div className="flex-1 space-y-2">
        <div className="flex gap-2">
          <input
            type="text"
            value={image.imageUrl}
            onChange={(e) => onChange({ ...image, imageUrl: e.target.value })}
            placeholder="이미지 URL (직접 입력 또는 검색)"
            required
            name="imageUrl"
            className="flex-1 rounded-md border border-gray-300 px-3 py-1.5 text-sm"
          />
          <button
            type="button"
            onClick={onSearch}
            className="rounded-md bg-gray-900 px-3 py-1.5 text-sm text-white hover:bg-gray-800"
          >
            🔍 검색
          </button>
        </div>

        {image.photographer && (
          <p className="text-[11px] text-gray-500">
            출처: {image.photographer} / {image.sourceName}
          </p>
        )}

        <input type="hidden" name="sourceUrl" value={image.sourceUrl} />
        <input type="hidden" name="photographer" value={image.photographer} />
        <input type="hidden" name="sourceName" value={image.sourceName} />
        <input type="hidden" name="licenseType" value={image.licenseType} />
      </div>
    </div>
  </div>
);
