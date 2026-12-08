/* 공통 기능: 상단 메뉴, 브라우저 저장, 내보내기/가져오기 */
const LAB = {
  name: "충남대학교 수의과대학 외과 연구실",   // 연구실 이름은 여기만 바꾸면 모든 페이지에 반영됩니다
  sub: "Chungnam National University · College of Veterinary Medicine",
};

/* 구성원 명단: 사람이 바뀌면 여기만 고치면 홈·졸업요건·체크리스트·보고서에 함께 반영됩니다 */
const GROUPS = [
  { id: "OSNS", label: "OS · NS", professors: ["이해범", "정재민"],
    students: { 3: ["성정현", "김영진"], 2: ["백현이", "문승연", "박정훈", "최예은"], 1: ["조명준", "김예호", "반지훈", "김재훈"] } },
  { id: "CS", label: "GS · CS", professors: ["김대현"],
    students: { 3: ["남중현"], 2: ["홍진서", "이다희"], 1: ["김민종", "이수아", "백종엽", "황나경"] } },
  { id: "GS", label: "GS", professors: ["정성목"],
    students: { 2: ["주민성"] } },
];

/* 학위 과정: 여기에 없는 학생은 DEFAULT_DEGREE 로 봅니다 */
const DEFAULT_DEGREE = "석사";
const DEGREE_OF = {
  "성정현": "석박사통합",
  "김영진": "석박사통합",
  "남중현": "박사",
};

/* 학생 명단을 [{name, group, year, advisor, degree}] 형태로 펼친다 (연차 높은 순) */
function rosterStudents() {
  const out = [];
  GROUPS.forEach((g) => Object.keys(g.students).sort((a, b) => b - a).forEach((y) =>
    g.students[y].forEach((name) => out.push({ name, group: g.label, year: Number(y),
      advisor: g.professors.join(", "), degree: DEGREE_OF[name] || DEFAULT_DEGREE }))));
  return out;
}
function allMemberNames() {
  return [...GROUPS.flatMap((g) => g.professors), ...rosterStudents().map((s) => s.name)];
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
  ["index.html", "홈"],
  ["graduation.html", "졸업요건"],
  ["preop.html", "수술 전 체크리스트"],
  ["checkout.html", "실습 물품 반출"],
  ["cadaver-summary.html", "카데바 실습 현황"],
];

function renderChrome() {
  const here = location.pathname.split("/").pop() || "index.html";
  /* 카데바 실습 보고서는 실습 물품 반출 기록에서 들어가는 페이지라 그 메뉴를 켠다 */
  const on = here === "cadaver.html" ? "checkout.html" : here;
  const header = document.createElement("header");
  header.className = "site-header";
  header.innerHTML = `<div class="inner">
      <a class="brand" href="index.html">${LAB.name}<small>${LAB.sub}</small></a>
      <nav class="site-nav">${NAV.map(([href, label]) =>
        `<a href="${href}" class="${href === on ? "active" : ""}">${label}</a>`).join("")}</nav>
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

function downloadJSON(filename, data) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

function importJSON(callback) {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "application/json,.json";
  input.onchange = () => {
    const file = input.files[0];
    if (!file) return;
    file.text().then((t) => {
      try { callback(JSON.parse(t)); }
      catch (e) { alert("파일을 읽지 못했습니다. 이 페이지에서 내보낸 JSON 파일인지 확인해 주세요."); }
    });
  };
  input.click();
}

function bar(fraction, warn) {
  const pct = Math.round(Math.max(0, Math.min(1, fraction)) * 100);
  return `<div class="bar ${warn ? "warn" : ""}" title="${pct}%"><span style="width:${pct}%"></span></div>`;
}

document.addEventListener("DOMContentLoaded", renderChrome);
