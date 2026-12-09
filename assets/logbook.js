/* 사진 기록부 (입원환자 물품, 산소 교체가 함께 쓴다). 페이지마다 이 파일보다 먼저 LOG 를 정한다:
   LOG = {
     store: "ward", name: "입원환자 물품",
     fields: [{ k: "chart", label: "차번", ph: "예: 12345" }, ...],   // 꼭 적어야 하는 칸
     choice: { k: "tank", label: "교체한 산소통", options: ["1번", "2번", ...] },   // 하나 고르는 버튼 (없어도 됨)
     multi: true,          // 사진 여러 장을 한 번에 올리기
     recent: true,         // 최근 환자 버튼 (차번·이름 빠르게 채우기)
     search: true,         // 기록 찾기 칸
   }
   기록 하나: {id, at(올린 시각 ISO), who, pids:[사진 id], ...fields, [choice.k]: 고른 번호}
   올린 시각은 사진을 올리는 순간 자동으로 적힌다. */
const DOW = ["일", "월", "화", "수", "목", "금", "토"];
const CAMERA = `<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.5" r="3.5"/></svg>`;
const CAMERA_SM = `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-3px"><path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.5" r="3.5"/></svg>`;
const PAGE = 30;   // 한 번에 보여 줄 기록 수

const LOG_DEFAULT = { items: [], me: "" };
let S = Store.get(LOG.store, LOG_DEFAULT);
S.me ||= Shared.user?.name || "";
const UI = { draft: {}, pick: null, busy: false, armed: null, box: null, q: "", shown: PAGE };
const PH = {};   // 사진 key → 사진 (화면에 보여줄 때 쓰는 임시 보관)

const two = (n) => String(n).padStart(2, "0");
const ymd = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
/* 화면에 보이는 시각: 12/09 (수) 14:32 (올해가 아니면 연도도) */
function when(iso) {
  const d = new Date(iso), y = d.getFullYear() !== new Date().getFullYear() ? `${d.getFullYear()}/` : "";
  return `${y}${two(d.getMonth() + 1)}/${two(d.getDate())} (${DOW[d.getDay()]}) ${two(d.getHours())}:${two(d.getMinutes())}`;
}
const dayHead = (iso) => { const d = new Date(iso); return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 (${DOW[d.getDay()]})`; };
const ago = (iso) => {
  const m = Math.round((Date.now() - new Date(iso)) / 60000);
  return m < 1 ? "방금" : m < 60 ? `${m}분 전` : m < 1440 ? `${Math.floor(m / 60)}시간 전` : `${Math.floor(m / 1440)}일 전`;
};
const photoKey = (x, pid) => `${LOG.store}:${x.id}:${pid}`;
const safe = (t) => String(t || "").replace(/[\\/:*?"<>|]/g, "_").trim();
const stamp = (iso) => { const d = new Date(iso); return `${ymd(d)}_${two(d.getHours())}${two(d.getMinutes())}`; };
/* 내려받는 파일 이름: 입원환자물품_12345_초코_2026-12-09_1432_1.jpg */
const fileName = (x, i) => [LOG.name.replace(/\s/g, ""), ...LOG.fields.map((f) => safe(x[f.k])),
  LOG.choice ? safe(LOG.choice.options[x[LOG.choice.k]]) : "", stamp(x.at), x.pids.length > 1 ? i + 1 : ""].filter(Boolean).join("_") + ".jpg";
const dots = (n) => LOG.choice.options.map((_, i) => (i === n ? "●" : "○")).join("");
const save = () => { Store.set(LOG.store, S); keepFocus(render); };

function armed(key) {
  if (UI.armed === key) { UI.armed = null; return true; }
  UI.armed = key;
  clearTimeout(UI.armT);
  UI.armT = setTimeout(() => { UI.armed = null; keepFocus(render); }, 4000);
  keepFocus(render);
  return false;
}
const ask = (key, normal, sure) => (UI.armed === key ? sure : normal);
const val = (k) => String(UI.draft[k] ?? "").trim();

/* ---------- 올리기 ---------- */
function pickBox() {
  const m = LOG.multi ? "multiple" : "";
  return `<label class="drop only-mouse" data-drop="1">${CAMERA}<span>사진 올리기${LOG.multi ? " (여러 장 가능)" : ""}</span><span style="font-size:.74rem">누르거나 사진을 끌어다 놓기</span>
    <input type="file" accept="image/*" ${m} data-up="1"></label>
  <div class="pick-touch only-touch">
    <label class="btn primary">${CAMERA_SM} 카메라로 찍기<input type="file" accept="image/*" capture="environment" data-up="1"></label>
    <label class="btn">앨범에서 고르기<input type="file" accept="image/*" ${m} data-up="1"></label>
  </div>`;
}

function renderForm() {
  const c = LOG.choice;
  const recent = LOG.recent ? [...new Map([...S.items].sort((a, b) => b.at.localeCompare(a.at))
    .map((x) => [LOG.fields.map((f) => x[f.k]).join("\u0001"), x])).values()].slice(0, 8) : [];
  document.getElementById("formCard").innerHTML = `
    <h2>새로 올리기</h2>
    ${recent.length ? `<div class="recent"><span class="muted">최근 환자</span>
      ${recent.map((x) => `<button class="small" data-act="fill" data-id="${x.id}">${LOG.fields.map((f) => esc(x[f.k])).join(" · ")}</button>`).join("")}</div>` : ""}
    <div class="log-fields">
      ${LOG.fields.map((f) => `<label class="field">${f.label}<input type="text" data-bind="draft.${f.k}" value="${esc(UI.draft[f.k] ?? "")}" placeholder="${f.ph || ""}"></label>`).join("")}
      <label class="field">올리는 사람${memberInput("me", S.me, "이름 선택 또는 입력")}</label>
    </div>
    ${c ? `<p class="field-label">${c.label}</p>
      <div class="choice">${c.options.map((o, i) => `<button type="button" class="choice-btn ${UI.pick === i ? "on" : ""}" data-act="choose" data-i="${i}">
        <span class="dot">${UI.pick === i ? "●" : "○"}</span>${esc(o)}</button>`).join("")}</div>` : ""}
    ${UI.busy ? `<p class="busy">${esc(UI.busy)}</p>` : pickBox()}
    <p class="muted" style="margin:8px 0 0;font-size:.82rem">사진을 고르면 바로 저장되고, 올린 시각이 자동으로 적힙니다.</p>`;
}

/* 산소통마다 언제 바꿨는지 (최근 교체부터). 각 교체 옆에는 그 통을 다음에 바꿀 때까지 쓴 기간을 적는다 */
const span = (ms) => {
  const h = Math.floor(ms / 3600000), d = Math.floor(h / 24);
  return d ? `${d}일${h % 24 ? ` ${h % 24}시간` : ""}` : h ? `${h}시간` : `${Math.max(1, Math.round(ms / 60000))}분`;
};
const TANK_SHOW = 5;
function renderStatus() {
  const el = document.getElementById("statusCard");
  if (!el) return;
  const c = LOG.choice;
  const newest = S.items.reduce((a, x) => (!a || x.at > a.at ? x : a), null);
  const tanks = c.options.map((o, i) => {
    const h = S.items.filter((x) => x[c.k] === i).sort((a, b) => b.at.localeCompare(a.at));
    const open = UI.open?.[i], rows = open ? h : h.slice(0, TANK_SHOW);
    return `<div class="tank ${newest && newest[c.k] === i ? "last" : ""} ${UI.tank === i ? "picked" : ""}">
      <div class="tank-head"><b>${esc(o)} 산소통</b><span class="dots">${dots(i)}</span></div>
      ${h.length ? `<p class="tank-now">${when(h[0].at)}<br><span class="muted">${ago(h[0].at)} · ${esc(h[0].who)} · 사용 ${span(Date.now() - new Date(h[0].at))}째</span></p>
        <ol class="tank-hist">${rows.map((x, j) => j === 0 ? "" : `<li><span>${when(x.at)}</span><span class="muted">${esc(x.who)} · ${span(new Date(h[j - 1].at) - new Date(x.at))} 사용</span></li>`).join("")}</ol>
        <div class="tank-foot">
          <span class="muted">교체 ${h.length}회</span>
          ${h.length > TANK_SHOW ? `<button class="small link" data-act="tankMore" data-i="${i}">${open ? "접기" : "전체 보기"}</button>` : ""}
          <button class="small" data-act="tankOnly" data-i="${i}">${UI.tank === i ? "모든 통 보기" : "사진 기록 보기"}</button>
        </div>`
      : `<p class="muted" style="margin:6px 0 0">기록 없음</p>`}
    </div>`;
  }).join("");
  el.innerHTML = `<h2>산소통별 교체 기록</h2>
    ${newest ? `<p style="margin:0 0 10px">마지막 교체: <b>${esc(c.options[newest[c.k]])} 산소통</b> <span class="dots">${dots(newest[c.k])}</span>
      <span class="muted">· ${when(newest.at)} · ${esc(newest.who)}</span></p>` : `<p class="muted" style="margin:0 0 10px">아직 기록이 없습니다.</p>`}
    <div class="tank-grid">${tanks}</div>`;
}

async function upload(files) {
  const list = [...files].filter((f) => f.type.startsWith("image/"));
  if (!list.length) return alert("사진 파일(JPG, PNG)만 올릴 수 있습니다.");
  for (const f of LOG.fields) {
    if (!val(f.k)) { alert(`${f.label}을 먼저 적어 주세요.`); document.querySelector(`[data-bind="draft.${f.k}"]`)?.focus(); return; }
  }
  if (LOG.choice && UI.pick == null) return alert(`${LOG.choice.label}을 먼저 골라 주세요.`);
  const who = String(document.querySelector('[data-bind="me"]')?.value || S.me || "").trim();
  if (!who) { alert("올리는 사람 이름을 골라 주세요."); document.querySelector('[data-bind="me"]')?.focus(); return; }
  const x = { id: uid(), at: new Date().toISOString(), who, pids: [] };
  LOG.fields.forEach((f) => (x[f.k] = val(f.k)));
  if (LOG.choice) x[LOG.choice.k] = UI.pick;
  try {
    for (let i = 0; i < list.length; i++) {
      UI.busy = `사진을 올리는 중입니다… ${list.length > 1 ? `(${i + 1} / ${list.length})` : ""}`; keepFocus(render);
      const data = await compressImage(list[i]), pid = uid();
      await PhotoDB.set(photoKey(x, pid), data);   // 사진을 먼저 올려야 다른 사람이 기록을 받자마자 사진도 볼 수 있다
      PH[photoKey(x, pid)] = data;
      x.pids.push(pid);
    }
  } catch (e) {
    alert("사진을 읽지 못했습니다. 아이폰 HEIC 사진이면 JPG로 바꿔서 올려 주세요.");
  }
  UI.busy = false;
  if (x.pids.length) {
    S.items.push(x);
    S.me = who;
    if (LOG.choice) UI.pick = null;   // 산소통은 매번 새로 고른다 (차번·이름은 같은 환자를 이어 올리기 쉽게 남겨 둔다)
    UI.flash = x.id; setTimeout(() => { UI.flash = null; keepFocus(render); }, 2500);
  }
  save();
}

/* ---------- 기록 ---------- */
function matches(x) {
  if (LOG.choice && UI.tank != null && x[LOG.choice.k] !== UI.tank) return false;
  const q = UI.q.trim().toLowerCase();
  if (!q) return true;
  return [...LOG.fields.map((f) => x[f.k]), x.who].some((v) => String(v || "").toLowerCase().includes(q));
}

function itemCard(x) {
  const c = LOG.choice;
  const title = c ? `${esc(c.options[x[c.k]])} 산소통 교체 <span class="dots">${dots(x[c.k])}</span>`
    : LOG.fields.map((f, i) => (i ? `<span class="muted">${esc(x[f.k])}</span>` : `<b>${esc(f.label)} ${esc(x[f.k])}</b>`)).join(" · ");
  return `<div class="log-item ${UI.flash === x.id ? "flash" : ""}">
    <div class="log-photos">${x.pids.map((pid) => {
      const k = photoKey(x, pid);
      return `<div class="thumb">${PH[k] ? `<img src="${PH[k]}" alt="" data-act="zoom" data-k="${k}">` : `<span>${PH[k] === null ? "사진 없음" : "불러오는 중…"}</span>`}</div>`;
    }).join("")}</div>
    <div class="log-body">
      <p class="log-title">${title}</p>
      <p class="muted" style="margin:2px 0 6px"><b class="log-time">${when(x.at)}</b> 올림 · ${esc(x.who)}</p>
      <div class="toolbar">
        ${x.pids.map((pid, i) => PH[photoKey(x, pid)] ? `<a class="small-link" href="${PH[photoKey(x, pid)]}" download="${esc(fileName(x, i))}">⬇ 사진${x.pids.length > 1 ? ` ${i + 1}` : ""}</a>` : "").join("")}
        <span class="spacer"></span>
        <button class="small link" data-act="del" data-id="${x.id}">${ask(`del:${x.id}`, "지우기", "한 번 더 누르면 지웁니다")}</button>
      </div>
    </div>
  </div>`;
}

function visible() { return S.items.filter(matches).sort((a, b) => b.at.localeCompare(a.at)); }

function renderList() {
  const all = visible(), list = all.slice(0, UI.shown);
  let html = "", day = "";
  for (const x of list) {
    const d = dayHead(x.at);
    if (d !== day) { html += `<h3 class="log-day">${d}</h3>`; day = d; }
    html += itemCard(x);
  }
  document.getElementById("listCard").innerHTML = `
    <div class="row-between" style="gap:8px;flex-wrap:wrap">
      <h2 style="margin:0">${LOG.choice && UI.tank != null ? `${esc(LOG.choice.options[UI.tank])} 산소통 ` : ""}기록 <span class="muted">(${all.length}건)</span></h2>
      ${LOG.choice && UI.tank != null ? `<button class="small" data-act="tankOnly" data-i="${UI.tank}">모든 통 보기</button>` : ""}
      ${LOG.search ? `<input type="search" id="logQ" value="${esc(UI.q)}" placeholder="차번·이름·올린 사람으로 찾기" style="flex:1;max-width:320px">` : ""}
    </div>
    ${list.length ? html : `<p class="muted" style="margin:12px 0 0">${UI.q ? "찾는 기록이 없습니다." : "아직 올린 사진이 없습니다."}</p>`}
    ${all.length > list.length ? `<button data-act="more" style="width:100%;margin-top:10px">더 보기 (${all.length - list.length}건 남음)</button>` : ""}`;
}

function renderBox() {
  document.getElementById("lightbox").innerHTML = UI.box ? `<div class="lightbox" data-act="closeBox"><img src="${PH[UI.box] || ""}" alt=""></div>` : "";
}

function render() { renderForm(); renderStatus(); renderList(); renderBox(); }

/* 보이는 기록의 사진을 불러온다 (이 기기에 없으면 공유 저장소에서) */
let loading = false;
async function loadPhotos() {
  if (loading) return;
  loading = true;
  const want = visible().slice(0, UI.shown).flatMap((x) => x.pids.map((pid) => photoKey(x, pid))).filter((k) => !(k in PH));
  for (let i = 0; i < want.length; i += 4) {
    await Promise.all(want.slice(i, i + 4).map(async (k) => { PH[k] = (await PhotoDB.get(k)) || null; }));
    keepFocus(render);
  }
  loading = false;
  if (visible().slice(0, UI.shown).some((x) => x.pids.some((pid) => !(photoKey(x, pid) in PH)))) loadPhotos();
}

/* 차번·이름 칸은 S 가 아니라 UI.draft 에 담는다 (사진을 올릴 때 기록에 들어간다) */
document.addEventListener("change", (e) => {
  const b = e.target.dataset?.bind;
  if (b && b.startsWith("draft.")) UI.draft[b.slice(6)] = e.target.value;
  if (b === "me") { S.me = e.target.value.trim(); Store.set(LOG.store, S); }
  if (e.target.dataset?.up) { upload(e.target.files); e.target.value = ""; }
});
document.addEventListener("input", (e) => {
  const b = e.target.dataset?.bind;
  if (b && b.startsWith("draft.")) UI.draft[b.slice(6)] = e.target.value;
  if (e.target.id === "logQ") { UI.q = e.target.value; UI.shown = PAGE; keepFocus(renderList); loadPhotos(); }
});
document.addEventListener("dragover", (e) => { const d = e.target.closest?.(".drop"); if (d) { e.preventDefault(); d.classList.add("over"); } });
document.addEventListener("dragleave", (e) => e.target.closest?.(".drop")?.classList.remove("over"));
document.addEventListener("drop", (e) => {
  const d = e.target.closest?.(".drop");
  if (!d) return;
  e.preventDefault(); d.classList.remove("over");
  upload(LOG.multi ? e.dataTransfer.files : [...e.dataTransfer.files].slice(0, 1));
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && UI.box) { UI.box = null; renderBox(); } });

bindActions({
  choose(d) { UI.pick = Number(d.i); keepFocus(render); },
  fill(d) {
    const x = S.items.find((i) => i.id === d.id);
    if (x) LOG.fields.forEach((f) => (UI.draft[f.k] = x[f.k]));
    keepFocus(render);
  },
  del(d) {
    if (!armed(`del:${d.id}`)) return;
    const x = S.items.find((i) => i.id === d.id);
    if (x) x.pids.forEach((pid) => PhotoDB.set(photoKey(x, pid), null));
    S.items = S.items.filter((i) => i.id !== d.id);
    save();
  },
  more() { UI.shown += PAGE; keepFocus(render); loadPhotos(); },
  tankMore(d) { UI.open ||= {}; UI.open[d.i] = !UI.open[d.i]; keepFocus(render); },
  tankOnly(d) {
    const i = Number(d.i);
    UI.tank = UI.tank === i ? null : i; UI.shown = PAGE;
    keepFocus(render); loadPhotos();
    if (UI.tank != null) document.getElementById("listCard").scrollIntoView({ behavior: "smooth" });
  },
  zoom(d) { UI.box = d.k; renderBox(); },
  closeBox() { UI.box = null; renderBox(); },
});

/* 다른 사람이 올린 기록을 받아 오면 다시 그린다 (올리는 사람 이름은 이 기기 값을 그대로 둔다) */
addEventListener("storage", (e) => {
  if (e.key !== "lab:" + LOG.store || !e.newValue) return;
  const me = S.me;
  S = Object.assign(Store.get(LOG.store, LOG_DEFAULT), { me });
  keepFocus(render); loadPhotos();
});
/* 산소통 "몇 분 전" 표시를 1분마다 새로 고친다 */
if (LOG.choice) setInterval(() => keepFocus(renderStatus), 60000);
document.addEventListener("DOMContentLoaded", () => { render(); loadPhotos(); });
