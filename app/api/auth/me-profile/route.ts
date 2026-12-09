import { NextResponse } from "next/server";
import { getBearerToken, getEffectiveProfileByToken } from "@/lib/server-auth";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, private",
  Pragma: "no-cache",
  Vary: "Authorization",
};

function formatDetail(error: unknown) {
  if (!error) return "neznámý detail";
  if (error instanceof Error) {
    const anyErr = error as Error & { code?: string; status?: number; cause?: unknown };
    const parts = [anyErr.message];
    if (anyErr.code) parts.push(`kód=${anyErr.code}`);
    if (anyErr.status) parts.push(`status=${anyErr.status}`);
    if (anyErr.cause) parts.push(`příčina=${String((anyErr.cause as any)?.message || anyErr.cause)}`);
    return parts.filter(Boolean).join(" | ");
  }
  if (typeof error === "object") {
    try { return JSON.stringify(error); } catch { return String(error); }
  }
  return String(error);
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const hasAuthHeader = Boolean(req.headers.get("authorization") || req.headers.get("Authorization"));
  try {
    const token = getBearerToken(req);
    if (!token) {
      return NextResponse.json({
        error: `[CHYBA 401 | /api/auth/me-profile | chybí Bearer token] Chybí autorizační hlavička Authorization: Bearer <token>. hasAuthHeader=${hasAuthHeader}, path=${url.pathname}`
      }, { status: 401, headers: NO_STORE_HEADERS });
    }
    const { user, profile } = await getEffectiveProfileByToken(token);
    return NextResponse.json(
      { profile: profile || null, userId: user?.id || null },
      { headers: NO_STORE_HEADERS }
    );
  } catch (error: unknown) {
    const detail = formatDetail(error);
    const isAuthErr = detail.includes("Unauthorized") || detail.includes("JWT") || detail.includes("token") || detail.includes("GET_USER_SELHAL");
    const status = isAuthErr ? 401 : 500;
    return NextResponse.json({
      error: `[CHYBA ${status} | /api/auth/me-profile | ověření tokenu a načtení profilu] Nepodařilo se ověřit relaci nebo načíst efektivní profil uživatele. Detail: ${detail} | hasAuthHeader=${hasAuthHeader} | tokenLen=${(getBearerToken(req) || "").length}`
    }, { status, headers: NO_STORE_HEADERS });
  }
}
