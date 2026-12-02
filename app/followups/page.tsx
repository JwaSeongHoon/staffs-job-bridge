import { Suspense } from "react";
import { FollowupsPage } from "@/components/FollowupsPage";

export default function Page() {
  return (
    <Suspense fallback={<div className="p-8 text-gray-500">불러오는 중…</div>}>
      <FollowupsPage />
    </Suspense>
  );
}
