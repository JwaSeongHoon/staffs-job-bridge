"use client";

/** 개인정보 형식 차단 경고(FR-11, T9) */
export function PiiWarning({ message, onClose }: { message: string; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" role="alertdialog" aria-modal="true" aria-labelledby="pii-title">
      <div className="card w-full max-w-[440px] border-red-300 p-5 shadow-xl">
        <h2 id="pii-title" className="mb-2 text-base font-bold text-red-700">⚠ 개인정보 형식이 감지되었습니다</h2>
        <p className="mb-3 text-sm text-gray-700">{message}</p>
        <p className="mb-4 text-xs text-gray-500">주민등록번호·전화번호·이메일 형식을 지우거나 가명으로 바꾼 뒤 다시 시도하세요. 이 앱은 가상·비식별 자료만 다룹니다.</p>
        <div className="text-right">
          <button className="btn-primary" onClick={onClose} autoFocus>확인</button>
        </div>
      </div>
    </div>
  );
}
