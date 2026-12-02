// 개인정보 형식 차단(FR-11, T9). 주민등록번호·전화번호·이메일 형식이 있으면 분석·저장하지 않는다.

export type PiiKind = "주민등록번호" | "전화번호" | "이메일";

const PATTERNS: [PiiKind, RegExp][] = [
  ["주민등록번호", /(?<!\d)\d{6}\s*-\s*[1-8]\d{6}(?!\d)|(?<!\d)\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])[1-8]\d{6}(?!\d)/],
  ["전화번호", /(?<!\d)01[016789][\s.-]?\d{3,4}[\s.-]?\d{4}(?!\d)|(?<!\d)0(2|[3-6][1-5])[\s.)-]\s?\d{3,4}[\s.-]\d{4}(?!\d)/],
  ["이메일", /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/],
];

export function findPii(text: string): PiiKind[] {
  if (!text) return [];
  return PATTERNS.filter(([, re]) => re.test(text)).map(([k]) => k);
}

/** 여러 입력란을 한 번에 검사 */
export function findPiiIn(...texts: (string | null | undefined)[]): PiiKind[] {
  return [...new Set(texts.flatMap((t) => findPii(t ?? "")))];
}

export function piiMessage(kinds: PiiKind[]): string {
  return `개인정보 형식(${kinds.join(", ")})이 들어 있어 분석·저장하지 않았습니다. 가상·비식별 자료만 입력하세요.`;
}
