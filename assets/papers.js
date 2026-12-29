/* 졸업요건(graduation.html)과 논문(papers.html)이 함께 쓰는 부분. 두 페이지 모두 같은 기록(Store "grad")을 S 에 담아 쓴다.
   photos.js, shared.js 다음에 부른다. */
/* 논문 작성 단계: 학위논문 연구와 케이스 논문이 함께 쓴다 */
const WRITE_STAGES = ["Draft 초안 작성 중", "최종 Submission 준비 중", "Revision 1차 중", "투고 완료"];
const WRITE_DONE = WRITE_STAGES.length - 1;
/* 학위논문 연구: 연구 → 논문 작성 → 학위 심사 순서로 이어진 한 줄의 단계 */
const THESIS_GROUPS = [
  { label: "연구", stages: ["주제 확정", "실험 계획 완료", "IACUC 승인", "예비실험 예정", "예비실험 완료", "본실험 진행 중", "실험 완료", "데이터 분석"] },
  { label: "논문 작성", stages: WRITE_STAGES },
  { label: "학위 심사", stages: ["학위논문 심사", "최종 제출"] },
];
const THESIS_STAGES = THESIS_GROUPS.flatMap((g) => g.stages);
/* 케이스 논문 한 편 (stage -1 = 시작 전) */
const newPaper = () => ({ id: uid(), title: "", journal: "", role: "제1저자", stage: -1, sci: false });

/* 고칠 수 있는 사람: 관리자는 모두, 다른 사람은 이름이 내 계정 이름과 같은 학생(나)만 */
const ME = () => Shared.user;
const isAdmin = () => !Shared.on || ME()?.role === "admin";
const canEdit = (st) => !!st && (isAdmin() || (!!ME() && st.name === ME().name));
/* 졸업생(assets/app.js 의 GRADUATES)은 기록을 지우지 않고 화면에서만 뺀다 */
const current = () => S.students.filter((s) => !GRADUATES.includes(s.name));
const student = (id) => current().find((s) => s.id === id);

/* 연차로만 나눠 본다 (예전에 소속으로 골라 둔 필터는 '전체'로 본다). 전체 현황과 연구 주제 표가 함께 쓴다 */
function yearView() {
  const years = [...new Set(current().map((s) => String(s.year)))].sort((a, b) => b - a);
  const filter = years.includes(String(S.filter)) ? String(S.filter) : "";
  return {
    shown: current().filter((s) => !filter || String(s.year) === filter).sort((a, b) => b.year - a.year),
    chips: `<div class="chips no-print" style="margin-bottom:12px">
      ${["", ...years].map((y) => `<span class="chip ${filter === y ? "on" : ""}" data-act="filter" data-g="${y}">${y ? `${y}년차` : "전체"}</span>`).join("")}
    </div>`,
  };
}
const meBadge = (st) => (Shared.on && ME() && st.name === ME().name ? ` <span class="badge ok">나</span>` : "");

/* 논문 초안 파일: 기록에는 목록만 있고 내용은 사진과 같은 저장소에 이 이름으로 있다 */
const draftKey = (f) => `draft:${f.id}`;
const draftsOf = (st) => [st.thesis, ...st.papers].flatMap((o) => o.files || []);
const dropFiles = (files) => files.forEach((f) => PhotoDB.set(draftKey(f), null).catch(() => {}));
