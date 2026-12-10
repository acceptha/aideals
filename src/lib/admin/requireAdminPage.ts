// src/lib/admin/requireAdminPage.ts
// 관리자 페이지·레이아웃 공용 인증. 세션이 없으면 /login, admin이 아니면 /로 보낸다.
//
// 레이아웃은 탐색마다 다시 렌더링되지 않으므로(부분 렌더링) 레이아웃 검사만으로는
// 각 페이지 렌더가 보호된다고 볼 수 없다. 모든 admin page.tsx가 맨 위에서 이 함수를 호출한다.

import { cache } from "react";
import { redirect } from "next/navigation";
import type { Session } from "next-auth";
import { auth } from "@/lib/auth";

/**
 * next-auth의 auth()는 요청 단위로 중복 제거되지 않는다 (database 세션이라 호출마다 DB 조회).
 * cache()로 감싸 한 요청 안에서 레이아웃과 페이지가 세션을 한 번만 조회하게 한다.
 */
const getSession = cache(() => auth());

export const requireAdminPage = async (): Promise<Session> => {
  const session = await getSession();
  // user가 없는 세션 객체도 비로그인으로 본다
  if (!session?.user) redirect("/login");
  if (session.user.role !== "admin") redirect("/");
  return session;
};
