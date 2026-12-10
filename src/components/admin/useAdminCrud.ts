"use client";

// src/components/admin/useAdminCrud.ts
// 관리자 목록 화면(카테고리·스타일·상품·구매처)이 공유하는 상태와 생성/수정/삭제 핸들러.
// 폼·테이블 JSX는 각 Manager에 두고, 화면마다 다른 후처리는 onCreated/onUpdated로 받는다.

import { useState, useTransition } from "react";
import type { ActionResult } from "@/lib/admin/actionUtils";

interface AdminCrudOptions {
  create: (formData: FormData) => Promise<ActionResult>;
  update: (id: string, formData: FormData) => Promise<ActionResult>;
  remove: (id: string) => Promise<ActionResult>;
  /** 삭제 확인 창에 띄울 문구 */
  confirmDeleteMessage: (name: string) => string;
  /** 생성 성공 후 추가 정리 (폼 전용 상태 초기화 등) */
  onCreated?: () => void;
  /** 수정 성공 후 추가 정리 */
  onUpdated?: () => void;
}

export const useAdminCrud = ({
  create,
  update,
  remove,
  confirmDeleteMessage,
  onCreated,
  onUpdated,
}: AdminCrudOptions) => {
  const [editId, setEditId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const handleCreate = (formData: FormData) => {
    startTransition(async () => {
      const result = await create(formData);
      if (!result.success) {
        setError(result.error ?? "생성 실패");
      } else {
        setShowForm(false);
        onCreated?.();
        setError(null);
      }
    });
  };

  const handleUpdate = (id: string, formData: FormData) => {
    startTransition(async () => {
      const result = await update(id, formData);
      if (!result.success) {
        setError(result.error ?? "수정 실패");
      } else {
        setEditId(null);
        onUpdated?.();
        setError(null);
      }
    });
  };

  const handleDelete = (id: string, name: string) => {
    if (!confirm(confirmDeleteMessage(name))) return;
    startTransition(async () => {
      const result = await remove(id);
      if (!result.success) setError(result.error ?? "삭제 실패");
      else setError(null);
    });
  };

  return {
    editId,
    setEditId,
    showForm,
    setShowForm,
    error,
    isPending,
    handleCreate,
    handleUpdate,
    handleDelete,
  };
};
