import { describe, expect, it } from "vitest";
import { findPii, findPiiIn } from "@/lib/guard";
import { iapTexts } from "@/lib/domain/rules";
import { IapFieldsSchema } from "@/lib/domain/schemas";

describe("T9 개인정보 형식 차단", () => {
  it("주민등록번호·전화번호·이메일을 찾는다", () => {
    expect(findPii("주민번호 900101-1234567")).toEqual(["주민등록번호"]);
    expect(findPii("연락처 010-1234-5678")).toEqual(["전화번호"]);
    expect(findPii("연락처 01012345678")).toEqual(["전화번호"]);
    expect(findPii("사무실 02-123-4567")).toEqual(["전화번호"]);
    expect(findPii("메일 test.user@example.com")).toEqual(["이메일"]);
  });
  it("날짜·시각·금액·기간은 오탐하지 않는다", () => {
    expect(findPii("2026-11-20 입사, 평일 09~18시, 월 270만원, 2019~2023 근무, 편도 45분, 공고 J01A, 2026-12-02")).toEqual([]);
  });
  it("여러 입력란 동시 검사", () => {
    expect(findPiiIn("정상", null, "a@b.co")).toEqual(["이메일"]);
  });
  it("IAP 자유 입력 칸을 모두 검사 대상에 넣는다", () => {
    const clean = IapFieldsSchema.parse({ goal: "물류 사무", plan: "2026-12-02부터 구직기술 교육", intensive_period: { start: "2026-12-02", end: "2027-01-31" } });
    expect(findPiiIn(...iapTexts(clean))).toEqual([]);
    for (const k of ["goal", "scope", "career", "region", "wage", "hours", "employment_type", "support_note", "plan", "change_reason"] as const) {
      expect(findPiiIn(...iapTexts({ ...clean, [k]: "연락 010-1234-5678" }))).toEqual(["전화번호"]);
    }
  });
});
