"use client";

import { useState } from "react";

/** 공유 접근 코드 입력(PRD §13.2). 로그인이 아니라 서버 API를 잠그는 최소한의 장치다. */
export default function AccessPage() {
  const [code, setCode] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg("");
    try {
      const res = await fetch("/api/access", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code }) });
      if (res.ok) {
        const next = new URLSearchParams(window.location.search).get("next") ?? "/";
        window.location.href = next.startsWith("/") && !next.startsWith("//") ? next : "/";
        return;
      }
      const j = await res.json().catch(() => null);
      setMsg(j?.error?.message ?? "접근 코드를 확인하지 못했습니다.");
    } catch {
      setMsg("서버에 연결하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-gray-50 p-6">
      <form onSubmit={submit} className="card w-full max-w-sm p-6">
        <h1 className="mb-1 text-lg font-bold text-gray-900">STEP-UP 상담 실무 지원</h1>
        <p className="mb-4 text-sm text-gray-500">공유받은 접근 코드를 입력하세요. 12시간 동안 유지됩니다.</p>
        <label className="label" htmlFor="access-code">접근 코드</label>
        <input id="access-code" type="password" className="input" value={code} onChange={(e) => setCode(e.target.value)} autoFocus autoComplete="current-password" />
        {msg && <p className="mt-2 text-sm text-red-600" role="alert">{msg}</p>}
        <button className="btn-primary mt-4 w-full" disabled={busy || !code}>{busy ? "확인 중…" : "들어가기"}</button>
      </form>
    </main>
  );
}
