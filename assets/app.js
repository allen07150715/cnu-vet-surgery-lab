/* 공통 기능: 상단 메뉴, 브라우저 저장 */
const LAB = {
  name: "충남대학교 수의과대학 외과 연구실",   // 연구실 이름은 여기만 바꾸면 모든 페이지에 반영됩니다
  sub: "Chungnam National University · College of Veterinary Medicine",
};

/* 구성원 명단: 사람이 바뀌면 여기만 고치면 홈·졸업요건·체크리스트·보고서에 함께 반영됩니다 */
const PROFESSORS = ["정성목", "김대현", "이해범", "정재민"];
/* 대학원생: 연차별 */
const STUDENTS = {
  5: ["배승표"],
  3: ["성정현", "김영진", "남중현"],
  2: ["백현이", "문승연", "박정훈", "최예은", "홍진서", "이다희", "주민성"],
  1: ["조명준", "김예호", "반지훈", "김재훈", "김민종", "이수아", "백종엽", "황나경"],
};
/* 졸업생: 홈 구성원에만 보이고 졸업요건·실습 현황에는 들어가지 않는다 */
const GRADUATES = ["이원종", "윤종필"];

/* 학위 과정: 여기에 없는 학생은 DEFAULT_DEGREE 로 봅니다 */
const DEFAULT_DEGREE = "석사";
const DEGREE_OF = {
  "성정현": "석박사통합",
  "김영진": "석박사통합",
  "남중현": "박사",
  "배승표": "미정",   // 과정을 알면 여기에 적는다 (졸업요건 화면에서 직접 바꿔도 된다)
};

/* 학생 명단을 [{name, year, degree}] 형태로 펼친다 (연차 높은 순) */
function rosterStudents() {
  return Object.keys(STUDENTS).sort((a, b) => b - a).flatMap((y) =>
    STUDENTS[y].map((name) => ({ name, year: Number(y), degree: DEGREE_OF[name] || DEFAULT_DEGREE })));
}
function allMemberNames() {
  return [...PROFESSORS, ...rosterStudents().map((s) => s.name), ...GRADUATES];
}
/* 구성원 선택 상자 (명단에 없는 이름도 직접 입력 가능) */
function memberInput(bind, value, placeholder) {
  const listId = "members-list";
  if (!document.getElementById(listId)) {
    const dl = document.createElement("datalist");
    dl.id = listId;
    dl.innerHTML = allMemberNames().map((n) => `<option value="${n}">`).join("");
    document.body.append(dl);
  }
  return `<input type="text" list="${listId}" value="${esc(value)}" placeholder="${placeholder || "이름 선택 또는 입력"}" data-bind="${bind}">`;
}

const NAV = [
  ["cases.html", "케이스 수 조사"],
  ["index.html", "홈"],
  ["graduation.html", "졸업요건"],
  ["evaluation.html", "석사평가표"],
  ["preop.html", "수술 전 체크리스트"],
  ["checkout.html", "실습용 반출"],
  ["cadaver-summary.html", "실습 현황"],
  /* 바깥 사이트는 새 탭으로 연다 (연구실 홈페이지는 그대로 열어 둔다) */
  ["https://vet-surg-123.github.io/My-vet-journals/", "저널 검색", "ext"],
  ["gaedang.html", "개당"],
  ["todang.html", "토당"],
  ["ward.html", "입원 물품"],
  ["oxygen.html", "산소 교체"],
];

/* 수술 전 체크리스트: 제출 → 검토자(PREOP_REVIEWERS) → 최종확인 교수님(PREOP_PROFS) */
const PREOP_REVIEWERS = ["김영진", "성정현"];
const PREOP_PROFS = ["정재민", "이해범"];
const preopStage = (l) => (l.confirmedAt ? "confirmed" : l.reviewedAt ? "reviewed" : l.submittedAt ? "submitted" : "draft");

/* 교수님 계정에서는 대학원생 당번·물품 메뉴를 감춘다 (주소로 직접 열면 보인다) */
const PROF_HIDDEN = ["gaedang.html", "todang.html", "ward.html", "oxygen.html"];
function profView() {
  try { const u = JSON.parse(localStorage.getItem("labsync:user") || "null"); return !!u && PROFESSORS.includes(u.name); }
  catch (e) { return false; }
}

function renderChrome() {
  const hide = profView() ? PROF_HIDDEN : [];
  document.querySelectorAll("a.tool-card").forEach((a) => { if (hide.includes(a.getAttribute("href"))) a.hidden = true; });
  const here = location.pathname.split("/").pop() || "index.html";
  /* 카데바 실습 보고서는 실습용 반출 기록에서 들어가는 페이지라 그 메뉴를 켠다 */
  const on = here === "cadaver.html" ? "checkout.html" : here;
  const header = document.createElement("header");
  header.className = "site-header";
  header.innerHTML = `<div class="inner">
      <a class="brand" href="index.html">${LAB.name}<small>${LAB.sub}</small></a>
      <nav class="site-nav">${NAV.filter(([href]) => !hide.includes(href)).map(([href, label, ext]) =>
        `<a href="${href}" class="${href === on ? "active" : ""}"${ext ? ' target="_blank" rel="noopener"' : ""}>${label}</a>`).join("")}</nav>
    </div>`;
  document.body.prepend(header);
  const footer = document.createElement("footer");
  footer.className = "site-footer";
  footer.textContent = `© ${new Date().getFullYear()} ${LAB.name}`;
  document.body.append(footer);
  const flash = document.createElement("div");
  flash.className = "saved-flash";
  flash.id = "savedFlash";
  flash.textContent = "저장됨";
  document.body.append(flash);
}

const Store = {
  get(key, fallback) {
    try {
      const raw = localStorage.getItem("lab:" + key);
      if (!raw) return structuredClone(fallback);
      const v = JSON.parse(raw);
      /* 저장된 값에 빠진 칸은 기본값으로 채운다 (공유 저장소에서 일부만 받아 온 경우) */
      const plain = (x) => x && typeof x === "object" && !Array.isArray(x);
      return plain(v) && plain(fallback) ? Object.assign(structuredClone(fallback), v) : v;
    } catch (e) {
      return structuredClone(fallback);
    }
  },
  set(key, value) {
    localStorage.setItem("lab:" + key, JSON.stringify(value));
    const f = document.getElementById("savedFlash");
    if (f) { f.classList.add("show"); clearTimeout(f._t); f._t = setTimeout(() => f.classList.remove("show"), 900); }
  },
};

const uid = () => Math.random().toString(36).slice(2, 9);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const today = () => new Date().toISOString().slice(0, 10);

/* data-bind="a.b.<id>.c" 형식의 경로로 상태 객체의 값을 읽고 쓴다 (배열은 id로 찾음) */
function resolvePath(root, path) {
  const parts = path.split(".");
  let o = root;
  for (let i = 0; i < parts.length - 1; i++) {
    const k = parts[i];
    o = Array.isArray(o) ? o.find((x) => x.id === k) : o[k];
    if (o == null) return [null, null];
  }
  return [o, parts[parts.length - 1]];
}

/* 화면을 다시 그릴 때 마우스를 누르고 있으면 뗀 뒤로 미룬다 (누르던 버튼이 사라져 클릭이 무시되지 않도록) */
let pointerIsDown = false, pendingRender = null;
addEventListener("pointerdown", () => (pointerIsDown = true), true);
addEventListener("pointerup", () => setTimeout(() => {
  pointerIsDown = false;
  if (pendingRender) { const f = pendingRender; pendingRender = null; f(); }
}, 0), true);
function scheduleRender(fn) {
  if (pointerIsDown) pendingRender = fn; else setTimeout(fn, 0);
}

/* 다시 그린 뒤에도 입력 중이던 칸과 스크롤 위치를 그대로 둔다 */
function keepFocus(render) {
  const a = document.activeElement;
  const key = a && a !== document.body ? (a.dataset?.bind || a.id) : null;
  let ss = null, se = null;
  try { ss = a.selectionStart; se = a.selectionEnd; } catch (e) {}
  /* 아직 칸을 떠나지 않아 저장되지 않은 글자 (다른 사람이 고친 내용을 받아 다시 그려도 지워지지 않게) */
  const typing = a && (a.tagName === "TEXTAREA" || (a.tagName === "INPUT" && !["checkbox", "radio", "file", "button", "submit"].includes(a.type))) ? a.value : null;
  const y = window.scrollY;
  render();
  if (key) {
    const el = document.querySelector(`[data-bind="${CSS.escape(key)}"]`) || document.getElementById(key);
    if (el && el !== document.activeElement) {
      if (typing != null && "value" in el && el.value !== typing) el.value = typing;
      el.focus({ preventScroll: true });
      try { if (ss != null) el.setSelectionRange(ss, se); } catch (e) {}
    }
  }
  window.scrollTo(0, y);
}

/* 입력칸이 바뀌면 상태에 반영하고 저장한다 */
function bindInputs(getState, onChange) {
  document.addEventListener("change", (e) => {
    const el = e.target;
    if (!el.dataset || !el.dataset.bind) return;
    const [o, k] = resolvePath(getState(), el.dataset.bind);
    if (!o) return;
    let v = el.type === "checkbox" ? el.checked : el.value;
    if (el.type === "number") v = Number(v) || 0;
    o[k] = v;
    scheduleRender(() => onChange(el));
  });
}

/* 버튼 클릭을 data-act 이름으로 처리한다 */
function bindActions(handlers) {
  document.addEventListener("click", (e) => {
    const el = e.target.closest("[data-act]");
    if (!el) return;
    const fn = handlers[el.dataset.act];
    if (fn) { e.preventDefault(); fn(el.dataset, el); }
  });
}

function bar(fraction, warn) {
  const pct = Math.round(Math.max(0, Math.min(1, fraction)) * 100);
  return `<div class="bar ${warn ? "warn" : ""}" title="${pct}%"><span style="width:${pct}%"></span></div>`;
}

document.addEventListener("DOMContentLoaded", renderChrome);

/* 휴대폰 앱(홈 화면에 설치)으로 쓸 수 있게 한다 */
if ("serviceWorker" in navigator && location.protocol !== "file:") {
  addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
}
