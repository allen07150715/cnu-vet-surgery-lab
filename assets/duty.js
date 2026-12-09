/* 개당·토당 인증 (두 페이지가 함께 쓴다). 페이지마다 이 파일보다 먼저 DUTY 를 정한다:
   DUTY = { store: "dang", name: "개당", slots: [{ k: "am", label: "오전" }, ...] } */
const SLOTS = DUTY.slots;
const ONE = SLOTS.length === 1;   // 하루 한 번만 올리는 곳 (토당)
const DOW = ["일", "월", "화", "수", "목", "금", "토"];
const CAMERA = `<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.5" r="3.5"/></svg>`;
const CAMERA_SM = `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-3px"><path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.5" r="3.5"/></svg>`;

const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const nowHM = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
const dayLabel = (s) => { const [y, m, d] = s.split("-").map(Number); return `${m}월 ${d}일 (${DOW[new Date(y, m - 1, d).getDay()]})`; };

/* 기록: 날짜·시간대마다 하나 ({id:"2026-12-09:am", date, slot, who, at, pid}).
   오전과 오후를 따로 두어 두 사람이 같은 날 올려도 서로 덮어쓰지 않는다.
   me·month·sel 은 이 기기에서만 쓰는 값이라 공유되지 않는다. */
const DUTY_DEFAULT = { shots: [], notices: [], me: "", month: "", sel: "" };
let S = Store.get(DUTY.store, DUTY_DEFAULT);
S.month ||= ymd(new Date()).slice(0, 7);
S.sel ||= ymd(new Date());
S.me ||= Shared.user?.name || "";   // 처음에는 로그인한 사람 이름으로 채운다
S.notices ||= [];
const UI = { armed: null, busy: {}, box: null, draft: {}, zip: null,
  noteOpen: false, noteText: "", notePin: false, noteEdit: null, noteEditText: "", noteMore: false };
const PH = {};   // 사진 key → 사진 (화면에 보여줄 때 쓰는 임시 보관)

/* 한 시간대에 사진을 여러 장 올릴 수 있다: 사진 한 장이 기록 하나 (id "날짜:시간대:사진id").
   예전 기록(id "날짜:시간대", 한 장)도 그대로 같은 시간대 사진으로 본다 */
const shotsOf = (date, slot) => S.shots.filter((x) => x.date === date && x.slot === slot)
  .sort((a, b) => String(a.t || a.at).localeCompare(String(b.t || b.at)));
const shot = (date, slot) => shotsOf(date, slot)[0];
const UP_AT_ONCE = 3;   // 동시에 올리는 사진 수
const photoKey = (x) => `${DUTY.store}:${x.id}:${x.pid}`;
const slotLabel = (k) => SLOTS.find((sl) => sl.k === k)?.label || k;
const safe = (t) => String(t || "").replace(/[\\/:*?"<>|]/g, "_").trim();
/* 내려받는 파일 이름: 개당_2026-12-09_오전_김영진.jpg (토당은 시간대 없이) */
const fileName = (x, n) => [DUTY.name, x.date, ONE ? "" : slotLabel(x.slot), safe(x.who), n ? String(n) : ""].filter(Boolean).join("_") + ".jpg";
const save = () => { Store.set(DUTY.store, S); keepFocus(render); };

function armed(key) {
  if (UI.armed === key) { UI.armed = null; return true; }
  UI.armed = key;
  clearTimeout(UI.armT);
  UI.armT = setTimeout(() => { UI.armed = null; keepFocus(render); }, 4000);
  keepFocus(render);
  return false;
}
const ask = (key, normal, sure) => (UI.armed === key ? sure : normal);

/* ---------- 달력 ---------- */
function renderCal() {
  const [y, m] = S.month.split("-").map(Number);
  const first = new Date(y, m - 1, 1);
  const start = new Date(y, m - 1, 1 - first.getDay());
  const weeks = Math.ceil((first.getDay() + new Date(y, m, 0).getDate()) / 7);
  const today = ymd(new Date());
  /* 빠진 날 표시는 처음 기록이 생긴 날부터 (그 전 날짜는 비워 둔다) */
  const since = S.shots.reduce((a, x) => (x.date < a ? x.date : a), today);
  let cells = "";
  for (let i = 0; i < weeks * 7; i++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const s = ymd(d), past = s < today;
    const got = SLOTS.map((sl) => shot(s, sl.k));
    const names = [...new Set(S.shots.filter((x) => x.date === s).map((x) => x.who).filter(Boolean))];
    const cnt = SLOTS.map((sl) => shotsOf(s, sl.k).length);
    const tags = SLOTS.map((sl, j) => got[j] ? `<span class="slot-tag ok" title="${cnt[j]}장">${sl.label} ✓${cnt[j] > 1 ? cnt[j] : ""}</span>`
      : (past && s >= since) || (s === today && sl.k === "am" && new Date().getHours() >= 12) ? `<span class="slot-tag miss">${sl.label}</span>`
      : s === today ? `<span class="slot-tag">${sl.label}</span>` : "").join("");
    cells += `<div class="day ${d.getMonth() !== m - 1 ? "other" : ""} ${s === today ? "today" : ""} ${s === S.sel ? "sel" : ""} ${d.getDay() === 0 ? "sun" : d.getDay() === 6 ? "sat" : ""}"
      data-act="pick" data-d="${s}" title="${dayLabel(s)}">
      <span class="num">${d.getDate()}</span>
      ${names.length ? `<span class="who">${names.map(esc).join(", ")}</span>` : ""}
      <div class="slots">${tags}</div></div>`;
  }
  const inMonth = S.shots.filter((x) => x.date.startsWith(S.month));
  document.getElementById("calCard").innerHTML = `
    <div class="cal-head">
      <button class="small" data-act="month" data-v="-1" title="이전 달">◀</button>
      <h2>${y}년 ${m}월</h2>
      <button class="small" data-act="month" data-v="1" title="다음 달">▶</button>
      <button class="small" data-act="goToday">오늘</button>
      <span class="spacer"></span>
      <span class="muted">이번 달 인증 · ${SLOTS.map((sl) => `${ONE ? "" : sl.label + " "}${new Set(inMonth.filter((x) => x.slot === sl.k).map((x) => x.date)).size}회`).join(" · ")} · 사진 ${inMonth.length}장</span>
      ${UI.zip ? `<span class="badge ok">${esc(UI.zip)}</span>`
        : `<button class="small" data-act="zipMonth" ${inMonth.length ? "" : "disabled"} title="이번 달 사진을 날짜별 폴더로 묶어 내려받기">⬇ ${m}월 사진 전체 내려받기</button>`}
    </div>
    <div class="cal">${DOW.map((w, i) => `<div class="dow ${i === 0 ? "sun" : i === 6 ? "sat" : ""}">${w}</div>`).join("")}${cells}</div>
    <p class="muted" style="margin:8px 0 0"><span class="slot-tag ok">${SLOTS[0].label} ✓</span> 사진 올림 · <span class="slot-tag miss">${SLOTS[0].label}</span> 지난 ${ONE ? "날" : "시간"}인데 사진 없음</p>`;
}

/* ---------- 고른 날짜 ---------- */
function pickBox(key, label) {
  return `<label class="drop only-mouse" data-drop="${key}">${CAMERA}<span>${ONE ? "" : label + " "}인증 사진 올리기</span><span style="font-size:.74rem">누르거나 사진을 끌어다 놓기 · 여러 장 한 번에</span>
    <input type="file" accept="image/*" multiple data-up="${key}"></label>
  <div class="pick-touch only-touch">
    <label class="btn primary">${CAMERA_SM} 카메라로 찍기<input type="file" accept="image/*" capture="environment" data-up="${key}"></label>
    <label class="btn">앨범에서 여러 장 고르기<input type="file" accept="image/*" multiple data-up="${key}"></label>
  </div>`;
}

function slotCard(date, sl) {
  const list = shotsOf(date, sl.k), x = list[0], key = `${date}:${sl.k}`;
  const name = UI.draft[key] ?? (x ? x.who : S.me);
  const busy = UI.busy[key];
  const who = [...new Set(list.map((y) => y.who).filter(Boolean))];
  return `<div class="slot-card">
    <h3>${ONE ? "" : sl.label} ${x ? `<span class="badge ok">인증 완료 · ${list.length}장</span>` : `<span class="badge">아직 없음</span>`}</h3>
    ${list.length ? `<div class="thumbs">${list.map((y, n) => { const k = photoKey(y), src = PH[k];
      return `<div class="thumb">${src ? `<img src="${src}" alt="${sl.label} 인증 사진 ${n + 1}" data-act="zoom" data-k="${k}" data-g="${key}">`
          : `<span class="loading">${src === null ? "불러오지 못함" : "불러오는 중…"}</span>`}
        <button class="thumb-del" data-act="delShot" data-k="${y.id}" title="이 사진 지우기">${ask(`del:${y.id}`, "✕", "지울까요?")}</button></div>`; }).join("")}</div>
      <p class="shot-meta"><b>${who.map(esc).join(", ") || "이름 없음"}</b> · ${esc(list[list.length - 1].at)} 마지막으로 올림
        ${list.some((y) => PH[photoKey(y)]) ? ` · <button class="link" data-act="zipSlot" data-k="${key}">⬇ 이 ${ONE ? "날" : "시간대"} 사진 ${list.length > 1 ? "모두 " : ""}내려받기</button>` : ""}</p>` : ""}
    <label class="field">${DUTY.name}자${memberInput(`draft.${key}`, name, "이름 선택 또는 입력")}</label>
    ${busy ? `<p class="busy">${esc(busy)}</p>` : pickBox(key, sl.label)}
    ${x ? `<p class="muted" style="font-size:.8rem;margin:6px 0 0">더 올리면 사진이 추가됩니다. 사진의 ✕를 두 번 누르면 그 사진만 지웁니다.</p>` : ""}
  </div>`;
}

function renderDay() {
  const d = S.sel;
  document.getElementById("dayCard").innerHTML = `
    <div class="row-between">
      <h2 style="margin:0">${dayLabel(d)}${d === ymd(new Date()) ? ` <span class="badge ok">오늘</span>` : ""}</h2>
    </div>
    <p class="muted" style="margin:4px 0 12px">${DUTY.name}자 이름을 고르고 사진을 올리면 바로 저장됩니다. 고른 이름은 다음에도 그대로 채워집니다.</p>
    <div class="slot-grid ${ONE ? "one" : ""}">${SLOTS.map((sl) => slotCard(d, sl)).join("")}</div>`;
}

/* 크게 보기: 같은 시간대 사진은 ◀ ▶ (키보드 ← →)로 넘겨 본다 */
function boxList() {
  if (!UI.boxG) return [UI.box];
  const [date, slot] = UI.boxG.split(":");
  return shotsOf(date, slot).map(photoKey);
}
function renderBox() {
  const list = UI.box ? boxList() : [], i = list.indexOf(UI.box);
  document.getElementById("lightbox").innerHTML = UI.box ? `<div class="lightbox" data-act="closeBox"><img src="${PH[UI.box] || ""}" alt="">
    ${list.length > 1 ? `<button class="lb-nav prev" data-act="boxStep" data-v="-1" title="이전 사진">‹</button>
      <button class="lb-nav next" data-act="boxStep" data-v="1" title="다음 사진">›</button>
      <span class="lb-count">${i + 1} / ${list.length}</span>` : ""}</div>` : "";
}

/* ---------- 공지사항 ---------- */
/* 공지 한 건: {id, at, who, whoId, text, pin, edited}. 쓴 사람과 관리자만 고치거나 지울 수 있다 */
const NOTE_SHOW = 3;
const meUser = () => Shared.user;
const canNote = (n) => !Shared.on || meUser()?.role === "admin" || (!!n.whoId && n.whoId === meUser()?.id);
const when = (iso) => { const d = new Date(iso); return `${d.getMonth() + 1}월 ${d.getDate()}일 ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
const linkify = (t) => esc(t).replace(/https?:\/\/[^\s<]+/g, (u) => `<a href="${u}" target="_blank" rel="noopener">${u}</a>`);
function renderNotice() {
  /* 예전 페이지(공지 칸이 없는 HTML)가 캐시에 남아 있어도 달력 위에 공지 칸을 만들어 그린다 */
  let card = document.getElementById("noticeCard");
  if (!card) {
    const cal = document.getElementById("calCard");
    if (!cal) return;
    card = document.createElement("div");
    card.className = "card notice-card"; card.id = "noticeCard";
    cal.before(card);
  }
  const list = [...S.notices].sort((a, b) => (b.pin ? 1 : 0) - (a.pin ? 1 : 0) || String(b.at).localeCompare(String(a.at)));
  const shown = UI.noteMore ? list : list.slice(0, NOTE_SHOW);
  document.getElementById("noticeCard").innerHTML = `
    <div class="row-between"><h2 style="margin:0">${DUTY.name} 공지사항 <span class="muted" style="font-size:.9rem;font-weight:400">${list.length ? `${list.length}건` : ""}</span></h2>
      ${UI.noteOpen ? "" : `<button class="primary small" data-act="noteOpen">+ 공지 쓰기</button>`}</div>
    ${UI.noteOpen ? `<div class="note-form">
      <textarea id="noteText" rows="3" placeholder="${DUTY.name} 관련 공지를 적어 주세요 (예: 이번 주 ${DUTY.name} 바뀐 사람, 주의할 점)">${esc(UI.noteText)}</textarea>
      <div class="toolbar" style="margin-top:8px">
        <label class="toolbar"><input type="checkbox" id="notePin" ${UI.notePin ? "checked" : ""}> 맨 위에 고정</label>
        <span class="spacer" style="flex:1"></span>
        <button class="small" data-act="noteCancel">취소</button>
        <button class="primary small" data-act="notePost">올리기</button></div></div>` : ""}
    ${list.length ? `<ul class="note-list">${shown.map((n) => noteItem(n)).join("")}</ul>
      ${list.length > NOTE_SHOW ? `<button class="link" data-act="noteMore">${UI.noteMore ? "접기" : `이전 공지 ${list.length - NOTE_SHOW}건 더 보기`}</button>` : ""}`
      : UI.noteOpen ? "" : `<p class="muted" style="margin:8px 0 0">아직 공지가 없습니다.</p>`}`;
}
function noteItem(n) {
  const mine = canNote(n), editing = UI.noteEdit === n.id;
  return `<li class="note ${n.pin ? "pin" : ""}">
    <div class="note-meta">${n.pin ? `<span class="badge ok">고정</span> ` : ""}<b>${esc(n.who || "이름 없음")}</b> · ${when(n.at)}${n.edited ? " · 수정됨" : ""}
      ${mine && !editing ? `<span class="note-acts">
        <button class="link" data-act="notePinToggle" data-id="${n.id}">${n.pin ? "고정 해제" : "고정"}</button>
        <button class="link" data-act="noteEditStart" data-id="${n.id}">수정</button>
        <button class="link danger-text" data-act="noteDel" data-id="${n.id}">${ask(`note:${n.id}`, "삭제", "한 번 더 누르면 삭제")}</button></span>` : ""}</div>
    ${editing ? `<textarea id="noteEditText" rows="3">${esc(UI.noteEditText)}</textarea>
      <div class="toolbar" style="margin-top:6px"><button class="small" data-act="noteEditCancel">취소</button>
        <button class="primary small" data-act="noteEditSave" data-id="${n.id}">저장</button></div>`
      : `<div class="note-text">${linkify(n.text)}</div>`}
  </li>`;
}
document.addEventListener("input", (e) => {
  if (e.target.id === "noteText") UI.noteText = e.target.value;
  if (e.target.id === "noteEditText") UI.noteEditText = e.target.value;
});
document.addEventListener("change", (e) => { if (e.target.id === "notePin") UI.notePin = e.target.checked; });

function render() {
  /* 한 부분에서 문제가 생겨도 나머지(달력·사진)는 그린다 */
  [renderNotice, renderCal, renderDay, renderBox].forEach((f) => { try { f(); } catch (e) { console.error(e); } });
}

/* 고른 날짜의 사진을 불러온다 (이 기기에 없으면 공유 저장소에서) */
async function loadPhotos() {
  const want = S.shots.filter((x) => x.date === S.sel && !(photoKey(x) in PH));
  if (!want.length) return;
  want.forEach((x) => (PH[photoKey(x)] = undefined));
  let n = 0;
  const step = async () => {
    for (let x; (x = want.shift()); ) {
      PH[photoKey(x)] = (await PhotoDB.get(photoKey(x)).catch(() => null)) || null;
      if (++n % 4 === 0) keepFocus(render);   // 몇 장씩 받을 때마다 화면에 보여 준다
    }
  };
  await Promise.all([step(), step(), step(), step()]);
  keepFocus(render);
}

async function upload(key, files) {
  const imgs = [...files].filter((f) => f.type.startsWith("image/") || /\.(jpe?g|png|heic|heif|webp)$/i.test(f.name));
  if (!imgs.length) return alert("사진 파일(JPG, PNG)만 올릴 수 있습니다.");
  const [date, slot] = key.split(":");
  const who = String(UI.draft[key] ?? (shot(date, slot)?.who || S.me) ?? "").trim();
  if (!who) { alert(`${DUTY.name}자 이름을 먼저 골라 주세요.`); document.querySelector(`[data-bind="draft.${CSS.escape(key)}"]`)?.focus(); return; }
  if (UI.busy[key]) return;
  let done = 0, failed = 0;
  const say = () => { UI.busy[key] = `사진을 올리는 중입니다… ${done} / ${imgs.length}장${failed ? ` (실패 ${failed}장)` : ""}`; keepFocus(render); };
  say();
  S.me = who; delete UI.draft[key];
  const queue = imgs.map((f, i) => ({ f, i }));
  const base = Date.now();
  async function worker() {
    for (let job; (job = queue.shift()); ) {
      try {
        const data = await compressImage(job.f);
        const pid = uid();
        const x = { id: `${key}:${pid}`, date, slot, who, at: `${ymd(new Date()).slice(5).replace("-", "/")} ${nowHM()}`,
          t: new Date(base + job.i).toISOString(), pid };   // t: 고른 순서대로 보이게
        await PhotoDB.set(photoKey(x), data);   // 사진을 먼저 올려야 다른 사람이 기록을 받자마자 사진도 볼 수 있다
        PH[photoKey(x)] = data;
        S.shots.push(x);
        Store.set(DUTY.store, S);   // 한 장씩 저장해 두어 중간에 끊겨도 올린 것은 남는다
      } catch (e) { failed++; }
      done++; say();
    }
  }
  await Promise.all(Array.from({ length: Math.min(UP_AT_ONCE, imgs.length) }, worker));
  delete UI.busy[key];
  save();
  if (failed) alert(`${failed}장은 올리지 못했습니다. 아이폰 HEIC 사진이면 JPG로 바꾸거나, 인터넷 연결을 확인하고 그 사진만 다시 올려 주세요.`);
}

/* 고른 시간대 사진을 한 번에 내려받는다 (한 장이면 사진 그대로, 여러 장이면 ZIP) */
async function zipSlot(key) {
  const [date, slot] = key.split(":");
  const list = shotsOf(date, slot).filter((x) => PH[photoKey(x)]);
  if (!list.length) return;
  if (list.length === 1) {
    const a = document.createElement("a"); a.href = PH[photoKey(list[0])]; a.download = fileName(list[0]); a.click(); return;
  }
  const files = list.map((x, n) => ({ path: fileName(x, n + 1), data: dataURLBytes(PH[photoKey(x)]) }));
  const a = document.createElement("a");
  a.href = URL.createObjectURL(makeZip(files));
  a.download = `${[DUTY.name, date, ONE ? "" : slotLabel(slot)].filter(Boolean).join("_")}.zip`; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

/* ---------- 월 일괄 내려받기 ----------
   이번 달 사진을 날짜별 폴더로 묶어 ZIP 하나로 내려받는다:
   개당_2026년12월/2026-12-09 (수)/오전_김영진.jpg
   사진이 이 기기에 없으면 공유 저장소에서 받아 온다. */
async function zipMonth() {
  if (UI.zip) return;
  const [y, m] = S.month.split("-").map(Number);
  const list = S.shots.filter((x) => x.date.startsWith(S.month))
    .sort((a, b) => (a.date + a.slot).localeCompare(b.date + b.slot) || String(a.t || a.at).localeCompare(String(b.t || b.at)));
  const nth = {};   // 같은 날·시간대 사진이 여러 장이면 _1, _2 … 를 붙인다
  list.forEach((x) => { const g = x.date + x.slot; x._n = (nth[g] = (nth[g] || 0) + 1); });
  const many = (x) => list.filter((y) => y.date === x.date && y.slot === x.slot).length > 1;
  if (!list.length) return;
  const top = `${DUTY.name}_${y}년${m}월`;
  const files = [];
  let missing = 0, done = 0;
  const say = () => { UI.zip = `사진 모으는 중 ${done} / ${list.length}`; renderCal(); };
  say();
  const queue = [...list];
  async function worker() {
    for (let x; (x = queue.shift()); ) {
      const k = photoKey(x);
      const data = PH[k] || (await PhotoDB.get(k));
      if (data) {
        const [d] = [`${x.date} (${DOW[new Date(x.date + "T00:00").getDay()]})`];
        const name = (ONE ? safe(x.who) || "사진" : `${slotLabel(x.slot)}_${safe(x.who) || "이름없음"}`) + (many(x) ? `_${x._n}` : "") + ".jpg";
        files.push({ path: `${top}/${d}/${name}`, data: dataURLBytes(data) });
      } else missing++;
      done++; say();
    }
  }
  try {
    await Promise.all([worker(), worker(), worker()]);   // 세 장씩 동시에 받아 온다
    files.sort((a, b) => a.path.localeCompare(b.path));
    const blob = makeZip(files);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = `${top}.zip`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    if (missing) alert(`${missing}장은 사진을 찾지 못해 빠졌습니다. 나머지 ${files.length}장을 내려받았습니다.`);
  } catch (e) {
    alert("내려받기를 만들지 못했습니다. 인터넷 연결을 확인하고 다시 눌러 주세요.");
  }
  UI.zip = null; renderCal();
}
function dataURLBytes(u) {
  const b = atob(u.slice(u.indexOf(",") + 1)), out = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
}
/* 압축 없이 묶는 ZIP (JPEG 는 이미 압축되어 있어 더 줄지 않는다). 한글 파일 이름은 UTF-8 로 표시한다 */
const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(a) { let c = 0xffffffff; for (let i = 0; i < a.length; i++) c = CRC_TABLE[(c ^ a[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function makeZip(files) {
  const enc = new TextEncoder(), parts = [], central = [];
  const d = new Date(), time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.path), crc = crc32(f.data), size = f.data.length;
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
    h.setUint16(10, time, true); h.setUint16(12, date, true); h.setUint32(14, crc, true);
    h.setUint32(18, size, true); h.setUint32(22, size, true); h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
    parts.push(h, name, f.data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
    c.setUint16(10, 0, true); c.setUint16(12, time, true); c.setUint16(14, date, true); c.setUint32(16, crc, true);
    c.setUint32(20, size, true); c.setUint32(24, size, true); c.setUint16(28, name.length, true);
    c.setUint32(42, offset, true);
    central.push(c, name);
    offset += 30 + name.length + size;
  }
  const csize = central.reduce((n, p) => n + p.byteLength, 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
  e.setUint32(12, csize, true); e.setUint32(16, offset, true);
  return new Blob([...parts, ...central, e], { type: "application/zip" });
}

/* 이름 칸은 S 가 아니라 UI.draft 에 담는다 (사진을 올릴 때 기록에 들어간다) */
document.addEventListener("change", (e) => {
  const b = e.target.dataset?.bind;
  if (b && b.startsWith("draft.")) {
    const key = b.slice(6), v = e.target.value;
    UI.draft[key] = v;
    /* 올린 뒤 이름만 고치기: 한 사람이 올린 사진들이면 모두 그 이름으로 바꾼다 */
    const list = shotsOf(...key.split(":"));
    const one = new Set(list.map((y) => y.who)).size === 1;
    if (list.length && one && v.trim() && v.trim() !== list[0].who) { list.forEach((y) => (y.who = v.trim())); S.me = v.trim(); delete UI.draft[key]; save(); }
  }
  const t = e.target.dataset?.up;
  if (t) { upload(t, e.target.files); e.target.value = ""; }
});
document.addEventListener("dragover", (e) => { const d = e.target.closest?.(".drop"); if (d) { e.preventDefault(); d.classList.add("over"); } });
document.addEventListener("dragleave", (e) => e.target.closest?.(".drop")?.classList.remove("over"));
document.addEventListener("drop", (e) => {
  const d = e.target.closest?.(".drop");
  if (!d) return;
  e.preventDefault(); d.classList.remove("over");
  upload(d.dataset.drop, e.dataTransfer.files);
});
document.addEventListener("keydown", (e) => {
  if (!UI.box) return;
  if (e.key === "Escape") { UI.box = null; renderBox(); }
  if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
    const l = boxList(), i = l.indexOf(UI.box);
    UI.box = l[(i + (e.key === "ArrowRight" ? 1 : -1) + l.length) % l.length]; renderBox();
  }
});

bindActions({
  pick(d) {
    S.sel = d.d; UI.armed = null;
    if (!d.d.startsWith(S.month)) S.month = d.d.slice(0, 7);
    save(); loadPhotos();
    if (matchMedia("(max-width: 700px)").matches) document.getElementById("dayCard").scrollIntoView({ behavior: "smooth" });
  },
  month(d) {
    const [y, m] = S.month.split("-").map(Number);
    S.month = ymd(new Date(y, m - 1 + Number(d.v), 1)).slice(0, 7); save();
  },
  goToday() { S.sel = ymd(new Date()); S.month = S.sel.slice(0, 7); save(); loadPhotos(); },
  delShot(d) {
    if (!armed(`del:${d.k}`)) return;
    const x = S.shots.find((s) => s.id === d.k);
    if (x) PhotoDB.set(photoKey(x), null);
    S.shots = S.shots.filter((s) => s.id !== d.k);
    save();
  },
  zipMonth() { zipMonth(); },
  noteOpen() { UI.noteOpen = true; keepFocus(render); document.getElementById("noteText")?.focus(); },
  noteCancel() { UI.noteOpen = false; UI.noteText = ""; UI.notePin = false; keepFocus(render); },
  notePost() {
    const text = UI.noteText.trim();
    if (!text) { document.getElementById("noteText")?.focus(); return; }
    const u = meUser();
    S.notices.push({ id: uid(), at: new Date().toISOString(), who: u?.name || S.me || "", whoId: u?.id || "", text, pin: UI.notePin });
    UI.noteOpen = false; UI.noteText = ""; UI.notePin = false;
    document.activeElement?.blur(); save();
  },
  noteMore() { UI.noteMore = !UI.noteMore; keepFocus(render); },
  notePinToggle(d) { const n = S.notices.find((x) => x.id === d.id); if (n && canNote(n)) { n.pin = !n.pin; save(); } },
  noteEditStart(d) { const n = S.notices.find((x) => x.id === d.id); if (!n || !canNote(n)) return; UI.noteEdit = n.id; UI.noteEditText = n.text; keepFocus(render); document.getElementById("noteEditText")?.focus(); },
  noteEditCancel() { UI.noteEdit = null; keepFocus(render); },
  noteEditSave(d) {
    const n = S.notices.find((x) => x.id === d.id), text = UI.noteEditText.trim();
    if (!n || !canNote(n) || !text) return;
    if (text !== n.text) { n.text = text; n.edited = new Date().toISOString(); }
    UI.noteEdit = null; document.activeElement?.blur(); save();
  },
  noteDel(d) {
    const n = S.notices.find((x) => x.id === d.id);
    if (!n || !canNote(n) || !armed(`note:${d.id}`)) return;
    S.notices = S.notices.filter((x) => x.id !== d.id); save();
  },
  zoom(d) { UI.box = d.k; UI.boxG = d.g || null; renderBox(); },
  boxStep(d) { const l = boxList(), i = l.indexOf(UI.box); UI.box = l[(i + Number(d.v) + l.length) % l.length]; renderBox(); },
  zipSlot(d) { zipSlot(d.k); },
  closeBox() { UI.box = null; renderBox(); },
});

/* 다른 사람이 올린 기록을 받아 오면 다시 그린다 (이 기기에서만 쓰는 값은 그대로 둔다) */
addEventListener("storage", (e) => {
  if (e.key !== "lab:" + DUTY.store || !e.newValue) return;
  const keep = { me: S.me, month: S.month, sel: S.sel };
  S = Object.assign(Store.get(DUTY.store, DUTY_DEFAULT), keep);
  keepFocus(render); loadPhotos();
});
document.addEventListener("DOMContentLoaded", () => { render(); loadPhotos(); });
