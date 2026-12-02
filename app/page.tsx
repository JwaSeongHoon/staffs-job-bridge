import { Suspense } from "react";
import { Workbench } from "@/components/workbench/Workbench";

/** S1 상담 작업대 — 앱을 열면 사례 목록이 아니라 작업대가 나온다. */
export default function Page() {
  return (
    <Suspense fallback={<div className="p-8 text-gray-500">불러오는 중…</div>}>
      <Workbench />
    </Suspense>
  );
}
