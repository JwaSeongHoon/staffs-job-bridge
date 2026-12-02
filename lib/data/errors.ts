// 저장 계층 공통 오류. 브라우저(mock)와 서버(Route Handler)가 함께 쓴다.
// 서버는 이 클래스를 HTTP 상태·오류 코드로 바꾼다(PRD §13.3). message는 화면에 그대로 보여 줄 수 있는 한국어 문장이다.

/** 400 invalid_request: 형식 오류·업무 규칙 위반 */
export class ValidationError extends Error {
  readonly code: string = "invalid_request";
}
/** 422 pii_detected: 개인정보 형식 검출(FR-11). 메시지는 "개인정보 형식"으로 시작한다(PiiWarning 표시 조건) */
export class PiiError extends ValidationError {
  readonly code = "pii_detected";
}
/** 404 not_found */
export class NotFoundError extends ValidationError {
  readonly code = "not_found";
}
/** 409 conflict: 다른 화면에서 먼저 저장함 */
export class ConflictError extends Error {
  readonly code = "conflict";
  constructor(message = "다른 화면에서 먼저 저장했습니다. 새로고침해 주세요.") {
    super(message);
  }
}
/** 저장 실패(localStorage 용량 초과, DB 연결 실패 등) */
export class StorageError extends Error {
  readonly code: string = "db_unavailable";
}
