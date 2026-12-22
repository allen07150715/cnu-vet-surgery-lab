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
/* 피드백을 쓸 수 있는 사람: 교수님 네 분과 아래 사람들 (그리고 관리자).
   바꾸면 server/apps-script.gs 의 FB_REVIEWERS 도 같이 고친다 */
const CADAVER_REVIEWERS = [...PROFESSORS, "성정현", "윤종필", "배승표", "김영진", "남중현"];
/* 제출된 보고서를 노란 알림·휴대폰 알림으로 받는 사람 (서버의 PUSH_CADAVER 와 같게) */
const CADAVER_ALERT = ["정재민", "이해범", "성정현", "김영진"];
const isProf = (u) => !!u && (CADAVER_REVIEWERS.includes(u.name) || u.role === "admin");

/* 피드백: 한 보고서에 여러 사람이 이어서 단다. 동시에 써도 서로 덮어쓰지 않게 보고서와 따로, 한 건씩 저장한다
   (cadfb.items: {id, report, by, at, text, editedAt}). 예전 방식(보고서 안의 feedback 한 칸)은 맨 앞 한 건으로 보여 준다 */
const FB_DEFAULT = { items: [] };
const OLD_FB = "old";
function fbOf(r, items) {
  const old = r.reviewedAt && (r.feedback || "").trim() ? [{ id: OLD_FB, report: r.id, by: r.reviewer || "", at: r.reviewedAt, text: r.feedback }] : [];
  return [...old, ...(items || []).filter((x) => x.report === r.id).sort((a, b) => (a.at || "").localeCompare(b.at || ""))];
}
/* 가장 최근 피드백 시각: 학생의 '피드백 도착' 알림은 이 시각이 바뀌면 다시 뜬다 */
const lastFbAt = (r, items) => fbOf(r, items).reduce((m, x) => ((x.at || "") > m ? x.at : m), r.reviewedAt || "");
