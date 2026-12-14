/* 카데바 실습 보고서와 카데바 실습 현황 페이지가 함께 쓰는 정의 */
const PROCEDURES = ["TPLO", "TTA", "Extracapsular suture", "FHNO", "Trochlear wedge recession", "Tibial tuberosity transposition",
  "Hemilaminectomy", "Ventral slot", "Dorsal laminectomy", "Mini-hemilaminectomy", "Plate osteosynthesis", "Total hip replacement"];
/* 술기명은 쉼표로 이어 적어 여러 개를 함께 기록한다 (예: "TPLO, FHNO").
   예전 이름으로 적힌 기록도 지금 이름으로 읽는다 (FHO → FHNO) */
const PROC_RENAME = { fho: "FHNO" };
const procList = (v) => String(v || "").split(",").map((x) => x.trim()).filter(Boolean)
  .map((x) => PROC_RENAME[x.toLowerCase()] || x);
const procText = (v) => procList(v).join(", ");
/* 학생이 쓰는 여섯 칸. 다 쓰고 '제출'하면 교수님이 보고 피드백을 남기고, 피드백은 보고서 맨 끝에 붙는다 */
const SECTIONS = ["기본 정보", "수술 방법", "수술 후 사진", "반출 / 반납 기구 사진", "느낀점", "궁금한 점"];

/* 섹션별 작성 상태: done / partial / empty */
function sectionState(r, i) {
  const any = (...v) => v.some((x) => x && String(x).trim());
  const all = (...v) => v.every((x) => x && String(x).trim());
  const h = r.has || {}, steps = r.steps || [], qas = r.qa || [], notes = r.notes || {};
  const rules = [
    [all(r.trainee, r.year, r.date, r.cadaverNo, r.side, r.procedure), any(r.trainee, r.year, r.cadaverNo, r.side, r.procedure)],
    [all(r.approach) && steps.some((s) => (s.text || "").trim()), any(r.approach) || steps.some((s) => (s.text || "").trim())],
    [h.post1 || h.post2, any(notes.post1, notes.post2)],
    [h.out && h.in && all(r.outAt, r.inAt), h.out || h.in || any(r.outAt, r.inAt)],
    [all(r.good, r.improve), any(r.good, r.improve)],
    [qas.some((x) => (x.q || "").trim()), false],
  ];
  const [done, partial] = rules[i];
  return done ? "done" : partial ? "partial" : "empty";
}
const doneCount = (r) => SECTIONS.filter((_, i) => sectionState(r, i) === "done").length;
const STATUS_LABEL = { done: "완료", partial: "작성 중", empty: "미작성" };

/* 제출·피드백 단계: draft(작성 중) → submitted(제출됨, 피드백 대기) → reviewed(피드백 완료) */
const reviewState = (r) => (r.reviewedAt ? "reviewed" : r.submittedAt ? "submitted" : "draft");
const REVIEW_LABEL = { draft: "작성 중", submitted: "제출됨 · 피드백 대기", reviewed: "피드백 완료" };
const REVIEW_CLS = { draft: "", submitted: "warn", reviewed: "ok" };
/* 제출된 보고서를 홈 화면 노란 알림으로 받고 피드백을 쓰는 사람 */
const CADAVER_REVIEWERS = ["정재민", "이해범", "성정현", "김영진"];
/* 피드백을 쓸 수 있는 사람: 교수님(명단의 교수님 이름으로 가입한 계정), 위 담당자, 관리자 */
const isProf = (u) => !!u && (PROFESSORS.includes(u.name) || CADAVER_REVIEWERS.includes(u.name) || u.role === "admin");
