"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { AppConfig } from "@/lib/config";
import { getDataSource } from "@/lib/data";
import type { DataSource } from "@/lib/data/DataSource";
import type { Prefs } from "@/lib/domain/types";
import { getToday } from "@/lib/today";
import { PiiWarning } from "./PiiWarning";

type ToastKind = "info" | "ok" | "error";
interface Toast { id: number; text: string; kind: ToastKind }

interface AppCtx {
  ds: DataSource;
  config: AppConfig;
  prefs: Prefs;
  setPrefs: (p: Partial<Prefs>) => void;
  today: string;
  notify: (text: string, kind?: ToastKind) => void;
  /** DataSource 호출 래퍼: 오류·저장소 알림을 화면에 띄우고 실패 시 undefined */
  run: <T>(fn: () => Promise<T>, okText?: string) => Promise<T | undefined>;
  version: number;
  bump: () => void;
}

const Ctx = createContext<AppCtx | null>(null);

export function useApp(): AppCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error("AppProvider 밖에서 사용됨");
  return v;
}

export function AppProvider({ config, children }: { config: AppConfig; children: React.ReactNode }) {
  const [mounted, setMounted] = useState(false);
  const [prefs, setPrefsState] = useState<Prefs>({ role: "상담사A", quick_mode: false, last_case_id: null });
  const [today, setToday] = useState("");
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [pii, setPii] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const seq = useRef(0);
  const ds = useMemo(() => getDataSource(), []);

  useEffect(() => {
    setPrefsState(ds.getPrefs());
    setToday(getToday());
    setMounted(true);
  }, [ds]);

  const notify = useCallback((text: string, kind: ToastKind = "info") => {
    const id = ++seq.current;
    setToasts((t) => [...t, { id, text, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === "error" ? 6000 : 3500);
  }, []);

  const flushNotices = useCallback(() => {
    for (const n of ds.consumeNotices()) notify(n, "error");
  }, [ds, notify]);

  const run = useCallback(
    async <T,>(fn: () => Promise<T>, okText?: string): Promise<T | undefined> => {
      try {
        const r = await fn();
        flushNotices();
        if (okText) notify(okText, "ok");
        return r;
      } catch (e) {
        flushNotices();
        const msg = e instanceof Error ? e.message : String(e);
        if (msg.startsWith("개인정보 형식")) setPii(msg);
        else notify(msg, "error");
        return undefined;
      }
    },
    [flushNotices, notify],
  );

  const setPrefs = useCallback((p: Partial<Prefs>) => {
    ds.setPrefs(p);
    setPrefsState(ds.getPrefs());
  }, [ds]);

  const value: AppCtx = { ds, config, prefs, setPrefs, today, notify, run, version, bump: () => setVersion((v) => v + 1) };

  return (
    <Ctx.Provider value={value}>
      {mounted ? children : <div className="p-8 text-gray-500">불러오는 중…</div>}
      {pii && <PiiWarning message={pii} onClose={() => setPii(null)} />}
      <div className="pointer-events-none fixed inset-x-3 bottom-20 z-50 flex flex-col gap-2 sm:inset-x-auto sm:right-4 sm:w-96" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto rounded-lg px-3 py-2 text-sm shadow-lg ${
              t.kind === "error" ? "bg-red-600 text-white" : t.kind === "ok" ? "bg-brand-600 text-white" : "bg-gray-900 text-white"
            }`}
          >
            {t.kind === "error" ? "⚠ " : t.kind === "ok" ? "✓ " : "ℹ "}
            {t.text}
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}
