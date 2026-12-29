/* 공유 저장소 연결: 연구실 사람들이 같은 기록과 사진을 함께 보고 고친다.
   SHARED_API_URL 이 비어 있으면 예전처럼 이 브라우저에만 저장한다.
   기록은 Google 스프레드시트, 사진은 Google 드라이브에 저장된다 (server/apps-script.gs).
   각자 아이디·비밀번호로 로그인하고, 회원가입은 관리자가 수락해야 쓸 수 있다. */
const SHARED_API_URL = "https://script.google.com/macros/s/AKfycbz6yXbzI6nrkS62pKDpILiw3Rgl3nEp6t_JWGjPIEnBuw2sNy4a-UwQIRC73cqQR0k_7A/exec";

/* 페이지마다 함께 쓰는 부분. lists 는 항목(id)마다, docs 는 통째로 주고받는다.
   여기 없는 값(고른 항목, 걸러 보기, 작성 중인 반출 등록 칸)은 사람마다 따로 둔다. */
const SHARED_SPEC = {
  grad: { lists: ["students"], docs: ["settings"] },
  preop: { lists: ["lists", "presets", "roomPresets"], docs: ["catalog", "confirmTemplate"] },
  cadaver: { lists: ["reports"], docs: [] },
  cadfb: { lists: ["items"], docs: [] },   // 카데바 보고서 피드백
  checkout: { lists: ["entries"], docs: [] },
  cases: { lists: ["items"], docs: [] },   // 케이스 (대학원생)
  casegoal: { lists: ["items"], docs: [] },   // 케이스: 사람별로 채워야 하는 수 (관리자)
  evals: { lists: ["items"], docs: [] },   // 석사평가표 (교수님)
  dang: { lists: ["shots", "notices"], docs: [] },
  todang: { lists: ["shots", "notices"], docs: [] },
  ward: { lists: ["items"], docs: [] },
  oxygen: { lists: ["items"], docs: [] },
};

const Shared = (() => {
  const url = SHARED_API_URL.trim();
  const on = !!url;
  const META = "labsync:meta", TOK = "labsync:tok", USER = "labsync:user";
  localStorage.removeItem("labsync:pw");   // 예전 공용 비밀번호 방식에서 남은 값
  const POLL_MS = 15000;
  const STORES = Object.keys(SHARED_SPEC).join(",");
  let meta = readMeta();
  let pushTimer = null, busy = false, again = false, status = "ok", lastErr = "";
  let synced = false;
  const waiting = [];   // 첫 동기화가 끝나면 부를 함수들

  function readMeta() {
    try {
      const m = JSON.parse(localStorage.getItem(META) || "null");
      if (m && m.url === url) {
        /* 함께 쓰는 부분이 새로 생기면, 예전 화면이 모르고 지나친 기록까지 처음부터 다시 받는다 */
        if (m.stores !== STORES) { m.stores = STORES; m.rev = 0; }
        return m;
      }
    } catch (e) {}
    return { url, rev: 0, snap: {}, ready: false, stores: STORES };
  }
  const saveMeta = () => localStorage.setItem(META, JSON.stringify(meta));
  const tok = () => localStorage.getItem(TOK) || "";
  const user = () => { try { return JSON.parse(localStorage.getItem(USER) || "null"); } catch (e) { return null; } };

  /* 짧은 해시 (바뀌었는지만 비교) */
  function hash(s) {
    let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
  }

  async function call(body) {
    const res = await fetch(url, { method: "POST", body: JSON.stringify({ ...body, tok: tok() }) });
    const data = await res.json();
    if (!data.ok) { const e = new Error(data.error || "server"); e.code = data.error; throw e; }
    return data;
  }

  /* 상태 → { "가게/필드/id": JSON } */
  function records(store, st) {
    const spec = SHARED_SPEC[store], out = {};
    if (!st) return out;
    spec.lists.forEach((f) => (Array.isArray(st[f]) ? st[f] : []).forEach((it) => {
      if (it && it.id != null) out[`${store}/${f}/${it.id}`] = JSON.stringify(it);
    }));
    spec.docs.forEach((f) => { if (st[f] !== undefined) out[`${store}/${f}`] = JSON.stringify(st[f]); });
    return out;
  }
  const local = (store) => { try { return JSON.parse(localStorage.getItem("lab:" + store) || "null"); } catch (e) { return null; } };
  const mine = (k) => k.split("/")[0];

  /* 내 기기에서 바뀐 것만 골라 올린다 */
  async function push() {
    if (!on || !meta.ready || !tok()) return;
    const items = [], next = {};
    Object.keys(SHARED_SPEC).forEach((store) => {
      const rec = records(store, local(store));
      Object.entries(rec).forEach(([k, v]) => { const h = hash(v); if (meta.snap[k] !== h) { items.push({ k, v }); next[k] = h; } });
      Object.keys(meta.snap).filter((k) => mine(k) === store && !(k in rec)).forEach((k) => { items.push({ k, del: true }); next[k] = null; });
    });
    if (!items.length) return;
    setStatus("saving");
    const denied = [];
    for (let i = 0; i < items.length; i += 40) {
      const r = await call({ op: "push", items: items.slice(i, i + 40) });
      if (r.denied) denied.push(...r.denied);
    }
    const no = new Set(denied.map((d) => d.k));
    Object.entries(next).forEach(([k, h]) => { if (no.has(k)) return; if (h == null) delete meta.snap[k]; else meta.snap[k] = h; });
    /* 고칠 권한이 없는 기록은 공유 저장소의 내용으로 되돌린다 */
    if (denied.length) { applyItems(denied, true); toast("다른 사람의 기록은 고칠 수 없어 원래대로 되돌렸습니다."); }
    saveMeta();
  }

  /* 받아 온 기록을 내 기록에 합친다. force 가 아니면 아직 못 올린 내 수정은 건드리지 않는다 */
  function applyItems(items, force) {
    const byStore = {};
    items.forEach((it) => (byStore[mine(it.k)] ||= []).push(it));
    Object.entries(byStore).forEach(([store, list]) => {
      if (!SHARED_SPEC[store]) return;
      const st = local(store) || {};
      const cur = records(store, st);
      let changed = false;
      list.forEach((it) => {
        const mineH = cur[it.k] === undefined ? undefined : hash(cur[it.k]);
        /* 내 기기에서 고친 뒤 아직 못 올린 것 → 내 것을 나중에 올린다.
           한 번도 공유된 적 없는 내 것(페이지가 처음 만든 기본값)은 공유 기록을 따른다 */
        if (!force && meta.snap[it.k] !== undefined && mineH !== meta.snap[it.k]) return;
        if (!it.del && cur[it.k] === it.v) { meta.snap[it.k] = hash(it.v); return; }   // 이미 같은 내용
        if (it.del && cur[it.k] === undefined) { delete meta.snap[it.k]; return; }
        const [, f, id] = it.k.split("/");
        if (id === undefined) {
          if (it.del) delete st[f]; else st[f] = JSON.parse(it.v);
        } else {
          const arr = Array.isArray(st[f]) ? st[f] : (st[f] = []);
          const i = arr.findIndex((x) => x && String(x.id) === id);
          if (it.del) { if (i >= 0) arr.splice(i, 1); }
          else if (i >= 0) arr[i] = JSON.parse(it.v);
          else arr.push(JSON.parse(it.v));
        }
        if (it.del) delete meta.snap[it.k]; else meta.snap[it.k] = hash(it.v);
        changed = true;
      });
      if (changed) {
        const raw = JSON.stringify(st);
        localStorage.setItem("lab:" + store, raw);
        /* 페이지는 다른 탭에서 바뀐 것과 똑같이 받아서 다시 그린다 */
        dispatchEvent(new StorageEvent("storage", { key: "lab:" + store, newValue: raw }));
      }
    });
  }

  /* 다른 사람이 바꾼 것을 받아 와서 내 기록에 합친다 */
  async function pull() {
    const data = await call({ op: "pull", since: meta.rev });
    applyItems(data.items, false);
    meta.rev = data.rev;
    saveMeta();
  }

  /* 이 기기에서 처음 연결할 때: 공유 기록으로 내 기록을 바꾼다. 공유 저장소에 아직 없는 부분만 내 것을 올린다 */
  async function firstSync() {
    const data = await call({ op: "pull", since: 0 });
    const known = new Set(data.items.map((it) => it.k.split("/").slice(0, 2).join("/")));
    const snap = {};
    Object.entries(SHARED_SPEC).forEach(([store, spec]) => {
      const st = local(store);
      const fields = [...spec.lists, ...spec.docs];
      const fromServer = fields.filter((f) => known.has(`${store}/${f}`));
      if (!fromServer.length) return;
      const next = st || {};
      fromServer.forEach((f) => {
        const its = data.items.filter((it) => it.k.split("/").slice(0, 2).join("/") === `${store}/${f}`);
        if (spec.lists.includes(f)) next[f] = its.filter((it) => !it.del).map((it) => JSON.parse(it.v));
        else { const it = its.find((x) => !x.del); if (it) next[f] = JSON.parse(it.v); else delete next[f]; }
        its.filter((it) => !it.del).forEach((it) => (snap[it.k] = hash(it.v)));
      });
      localStorage.setItem("lab:" + store, JSON.stringify(next));
    });
    meta = { url, rev: data.rev, snap, ready: true, stores: STORES };
    saveMeta();
    await push();   // 공유 저장소에 아직 없던 부분(처음 쓰는 페이지)은 내 것을 올린다
  }

  async function cycle() {
    if (!on || !meta.ready || !tok()) return;
    if (busy) { again = true; return; }
    busy = true;
    meta = readMeta();   // 같은 브라우저의 다른 탭이 먼저 받아 간 내용을 반영한다
    try {
      await pull();   // 먼저 받아야 이 기기가 처음 만든 기본값으로 다른 사람의 기록을 덮어쓰지 않는다
      await push();
      setStatus("ok");
      if (!synced) { synced = true; waiting.splice(0).forEach((f) => f()); }
    } catch (e) {
      if (e.code === "auth") { localStorage.removeItem(TOK); showLogin("로그인이 끝났습니다. 다시 로그인해 주세요."); }
      setStatus("off", e.code === "auth" ? "로그인 필요" : "연결 안 됨");
    } finally {
      busy = false;
      if (again) { again = false; setTimeout(cycle, 0); }
    }
  }
  const soon = () => { clearTimeout(pushTimer); pushTimer = setTimeout(cycle, 700); };

  /* ---------- 화면: 연결 상태 표시, 로그인·회원가입, 내 계정 ---------- */
  function toast(msg) {
    const t = document.createElement("div");
    t.className = "sync-toast"; t.textContent = msg;
    document.body.append(t);
    setTimeout(() => t.remove(), 4000);
  }
  function setStatus(s, msg = "") {
    status = s; lastErr = msg;
    const b = document.getElementById("syncBadge");
    if (!b) return;
    const u = user(), who = u && tok() ? ` · ${u.name}` : "";
    b.className = `sync-badge ${s}`;
    b.textContent = s === "saving" ? `공유 저장 중…${who}` : msg === "로그인 필요" ? "로그인 필요" : s === "off" ? `공유 ${msg || "연결 안 됨"} · 이 기기에 임시 저장` : `공유됨${who}`;
    b.title = s === "off" ? "연결되면 이 기기에서 고친 내용을 자동으로 올립니다." : "누르면 내 계정 메뉴가 열립니다.";
  }

  const ERR = {
    auth: "아이디 또는 비밀번호가 맞지 않습니다.",
    pending: "아직 관리자가 가입을 수락하지 않았습니다. 수락되면 로그인할 수 있습니다.",
    locked: "비밀번호를 여러 번 틀려 잠시 막혔습니다. 10분 뒤에 다시 해 주세요.",
    id: "아이디는 영어 소문자·숫자·_·- 로 3~20자입니다.",
    name: "이름을 적어 주세요.",
    pw: "비밀번호는 6자 이상입니다.",
    taken: "이미 쓰는 아이디입니다. 다른 아이디를 골라 주세요.",
    old: "지금 비밀번호가 맞지 않습니다.",
  };
  const errText = (e) => ERR[e.code] || "공유 저장소에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요.";
  const escH = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function showLogin(msg = "", mode = "login") {
    document.getElementById("syncLogin")?.remove();
    const names = typeof allMemberNames === "function" ? allMemberNames() : [];
    const box = document.createElement("div");
    box.id = "syncLogin";
    box.className = "sync-login";
    box.innerHTML = `<form class="card" novalidate>
        <h2>${typeof LAB !== "undefined" ? escH(LAB.name) : "연구실"}</h2>
        <div class="chips" style="margin:6px 0 4px">
          <span class="chip ${mode === "login" ? "on" : ""}" data-mode="login">로그인</span>
          <span class="chip ${mode === "signup" ? "on" : ""}" data-mode="signup">회원가입</span>
        </div>
        ${mode === "login" ? `
          <p class="muted">연구실 사람들이 함께 쓰는 기록입니다. 내 아이디로 로그인해 주세요.</p>
          <input type="text" id="syncId" autocomplete="username" autocapitalize="off" placeholder="아이디" required>
          <input type="password" id="syncPw" autocomplete="current-password" placeholder="비밀번호" required>`
        : `
          <p class="muted">가입을 신청하면 관리자가 수락한 뒤부터 로그인할 수 있습니다.</p>
          <input type="text" id="syncName" list="syncNames" placeholder="이름 (예: 김영진)" required>
          <datalist id="syncNames">${names.map((n) => `<option value="${escH(n)}">`).join("")}</datalist>
          <input type="text" id="syncId" autocomplete="username" autocapitalize="off" placeholder="아이디 (영어 소문자·숫자 3~20자)" required>
          <input type="password" id="syncPw" autocomplete="new-password" placeholder="비밀번호 (6자 이상)" required>
          <input type="password" id="syncPw2" autocomplete="new-password" placeholder="비밀번호 확인" required>`}
        <p class="errors" id="syncLoginMsg">${escH(msg)}</p>
        <button class="primary" type="submit">${mode === "login" ? "로그인" : "가입 신청"}</button>
      </form>`;
    document.body.append(box);
    box.querySelectorAll("[data-mode]").forEach((c) => c.addEventListener("click", () => showLogin("", c.dataset.mode)));
    const first = box.querySelector(mode === "login" ? "#syncId" : "#syncName");
    setTimeout(() => first.focus(), 50);
    box.querySelector("form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = box.querySelector("button"), m = box.querySelector("#syncLoginMsg");
      const v = (id) => (box.querySelector(id)?.value || "");
      const id = v("#syncId").trim().toLowerCase(), pw = v("#syncPw");
      if (mode === "signup" && pw !== v("#syncPw2")) { m.textContent = "비밀번호 확인이 맞지 않습니다."; return; }
      btn.disabled = true; m.textContent = "확인하는 중…";
      try {
        if (mode === "signup") {
          const r = await call({ op: "signup", id, pw, name: v("#syncName").trim() });
          if (r.status === "pending") {
            box.querySelector("form").innerHTML = `<h2>가입 신청을 보냈습니다</h2>
              <p>관리자가 수락하면 <b>${escH(id)}</b> 아이디로 로그인할 수 있습니다.</p>
              <button class="primary" type="button" id="syncBack">로그인 화면으로</button>`;
            box.querySelector("#syncBack").addEventListener("click", () => showLogin("", "login"));
            return;
          }
        }
        const r = await call({ op: "login", id, pw });
        localStorage.setItem(TOK, r.tok);
        localStorage.setItem(USER, JSON.stringify(r.user));
        if (!meta.ready) { m.textContent = "공유 기록을 불러오는 중…"; await firstSync(); }
        location.reload();
      } catch (err) {
        btn.disabled = false;
        m.textContent = errText(err);
      }
    });
  }

  /* 상태 표시를 누르면 여는 내 계정 메뉴 */
  function toggleMenu() {
    const old = document.getElementById("acctMenu");
    if (old) { old.remove(); return; }
    const u = user();
    if (!u || !tok()) { showLogin(); return; }
    const b = document.getElementById("syncBadge"), r = b.getBoundingClientRect();
    const menu = document.createElement("div");
    menu.id = "acctMenu";
    menu.className = "acct-menu card";
    menu.style.top = `${r.bottom + window.scrollY + 6}px`;
    menu.style.left = `${Math.max(8, Math.min(r.left + window.scrollX, document.documentElement.clientWidth - 280))}px`;
    menu.innerHTML = `<p style="margin:0 0 8px"><b>${escH(u.name)}</b> <span class="muted">${escH(u.id)}${u.role === "admin" ? " · 관리자" : ""}</span></p>
      ${u.role === "admin" ? `<a class="btn small" href="admin.html" style="width:100%">회원 관리</a>` : ""}
      <details style="margin:8px 0"><summary class="muted">비밀번호 바꾸기</summary>
        <form id="pwForm" style="margin-top:6px">
          <input type="password" id="pwOld" autocomplete="current-password" placeholder="지금 비밀번호">
          <input type="password" id="pwNew" autocomplete="new-password" placeholder="새 비밀번호 (6자 이상)">
          <input type="password" id="pwNew2" autocomplete="new-password" placeholder="새 비밀번호 확인">
          <button class="small primary" type="submit">바꾸기</button>
          <p class="errors" id="pwMsg" style="margin:4px 0 0"></p>
        </form></details>
      <button class="small" id="logoutBtn" style="width:100%">로그아웃</button>`;
    document.body.append(menu);
    menu.querySelector("#logoutBtn").addEventListener("click", () => {
      localStorage.removeItem(TOK); localStorage.removeItem(USER); location.reload();
    });
    menu.querySelector("#pwForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const m = menu.querySelector("#pwMsg"), val = (id) => menu.querySelector(id).value;
      if (val("#pwNew") !== val("#pwNew2")) { m.textContent = "새 비밀번호 확인이 맞지 않습니다."; return; }
      m.textContent = "바꾸는 중…";
      try {
        const r = await call({ op: "changePw", old: val("#pwOld"), pw: val("#pwNew") });
        localStorage.setItem(TOK, r.tok);
        m.style.color = "#1b6b61"; m.textContent = "비밀번호를 바꿨습니다.";
        menu.querySelectorAll("#pwForm input").forEach((i) => (i.value = ""));
      } catch (err) { m.style.color = ""; m.textContent = errText(err); }
    });
    setTimeout(() => document.addEventListener("click", function close(ev) {
      if (!menu.contains(ev.target) && ev.target !== b) { menu.remove(); document.removeEventListener("click", close); }
    }), 0);
  }

  function mount() {
    if (!on) return;
    const brand = document.querySelector(".site-header .brand");
    if (brand && !document.getElementById("syncBadge")) {
      const b = document.createElement("span");
      b.id = "syncBadge";
      b.setAttribute("role", "button");
      b.addEventListener("click", toggleMenu);
      brand.after(b);   // 연구실 이름 바로 옆
      setStatus(status, lastErr);
    }
    if (!meta.ready || !tok()) { setStatus("off", "로그인 필요"); showLogin(); return; }
    cycle();
    /* 들어올 때마다 내 정보(관리자가 역할을 바꿨을 수 있다)와 로그인 기간을 새로 받는다.
       그래서 같은 기기에서 꾸준히 쓰면 다시 로그인할 일이 없다 */
    call({ op: "me" }).then((r) => {
      if (r.tok) localStorage.setItem(TOK, r.tok);
      localStorage.setItem(USER, JSON.stringify(r.user));
      setStatus(status, lastErr);
    }).catch(() => {});
    setInterval(() => { if (document.visibilityState === "visible") cycle(); }, POLL_MS);
    addEventListener("focus", cycle);
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") cycle(); });
    addEventListener("pagehide", () => { if (pushTimer) { clearTimeout(pushTimer); cycle(); } });
  }

  if (on) document.documentElement.classList.add("shared-on");
  document.addEventListener("DOMContentLoaded", () => setTimeout(mount, 0));

  return {
    on,
    get ready() { return !on || (meta.ready && !!tok()); },
    /* 로그인한 사람 {id, name, role} (공유하지 않거나 로그인 전이면 null) */
    get user() { return on && tok() ? user() : null; },
    /* 페이지가 저장할 때마다 부른다 */
    changed(key) { if (on && SHARED_SPEC[key] && meta.ready) soon(); },
    /* 공유 기록을 처음 받아 온 뒤에 부른다 (공유하지 않으면 바로). 페이지가 기본값을 처음 올릴 때 쓴다 */
    afterSync(fn) { if (!on || synced) setTimeout(fn, 0); else waiting.push(fn); },
    call,
  };
})();

/* 저장할 때 공유 저장소에도 올리도록 Store.set 을 감싼다.
   처음 연결하기 전(비밀번호 입력 전)에는 공유 기록을 덮어쓰지 않도록 저장하지 않는다. */
(() => {
  const set = Store.set.bind(Store);
  Store.set = (key, value) => {
    if (Shared.on && SHARED_SPEC[key] && !Shared.ready) return;
    set(key, value);
    Shared.changed(key);
  };
})();

/* 사진: 이 기기(IndexedDB)에 두고, 공유 저장소(드라이브)에도 올린다. 이 기기에 없으면 받아 온다. */
if (typeof PhotoDB !== "undefined" && Shared.on) (() => {
  const getLocal = PhotoDB.get.bind(PhotoDB), setLocal = PhotoDB.set.bind(PhotoDB);
  const QUEUE = "labsync:photoq";
  const missed = new Map();   // 공유 저장소에도 없던 사진 → 잠시 다시 묻지 않는다
  const queue = () => { try { return JSON.parse(localStorage.getItem(QUEUE) || "[]"); } catch (e) { return []; } };
  const setQueue = (q) => localStorage.setItem(QUEUE, JSON.stringify(q));

  async function send(k) {
    const data = await getLocal(k);
    if (data) await Shared.call({ op: "putPhoto", k, data });
    else await Shared.call({ op: "delPhoto", k });
  }
  /* 연결이 끊겨 못 올린 사진은 다음에 다시 올린다 */
  async function flush() {
    if (!Shared.ready) return;
    for (const k of queue()) {
      try { await send(k); setQueue(queue().filter((x) => x !== k)); } catch (e) { return; }
    }
  }
  setInterval(flush, 30000);
  addEventListener("online", flush);
  document.addEventListener("DOMContentLoaded", () => setTimeout(flush, 3000));

  PhotoDB.getLocal = getLocal;
  PhotoDB.get = async (k, remote = true) => {
    const have = await getLocal(k);
    if (have || !remote || !Shared.ready) return have;
    if (Date.now() - (missed.get(k) || 0) < 20000) return null;
    try {
      const r = await Shared.call({ op: "getPhoto", k });
      if (r.data) { await setLocal(k, r.data); return r.data; }
    } catch (e) {}
    missed.set(k, Date.now());
    return null;
  };
  /* 올리기가 끝난 뒤에 기록을 저장해야 다른 사람이 사진을 바로 받을 수 있다 */
  PhotoDB.set = async (k, v) => {
    await setLocal(k, v);
    missed.delete(k);
    if (!Shared.ready) return;
    try { await send(k); }
    catch (e) { if (!queue().includes(k)) setQueue([...queue(), k]); }
  };
})();

/* 휴대폰 알림 (푸시): 이 기기를 내 아이디에 등록해 두면, 제출·검토·최종확인·피드백 때 서버가 신호를 보내고
   앱(sw.js)이 내용을 받아 알림을 띄운다. 아이폰은 홈 화면에 앱으로 설치한 뒤에만 된다 (iOS 16.4 이상). */
const LabPush = (() => {
  const ok = () => Shared.on && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  const ios = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  const app = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  const keyBytes = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "==".slice(0, (4 - s.length % 4) % 4)), (c) => c.charCodeAt(0));
  const reg = () => navigator.serviceWorker.register("sw.js").then(() => navigator.serviceWorker.ready);
  async function current() { if (!ok()) return null; const r = await reg(); return r.pushManager.getSubscription(); }
  /* 지금 상태: unsupported / need-install / denied / on / off */
  async function state() {
    if (!Shared.on) return "unsupported";
    if (!ok()) return ios() && !app() ? "need-install" : "unsupported";
    if (Notification.permission === "denied") return "denied";
    return (await current()) && Notification.permission === "granted" ? "on" : "off";
  }
  async function enable() {
    if (!ok() || !Shared.ready) throw new Error("unsupported");
    if (await Notification.requestPermission() !== "granted") throw new Error("denied");
    const { key } = await Shared.call({ op: "pushKey" });
    const r = await reg();
    let sub = await r.pushManager.getSubscription();
    if (sub) { try { await sub.unsubscribe(); } catch (e) {} }   // 서버 키가 바뀌었을 수 있어 새로 받는다
    sub = await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) });
    await Shared.call({ op: "pushSub", endpoint: sub.endpoint });
    localStorage.setItem("labpush:at", JSON.stringify({ at: Date.now(), who: Shared.user?.id }));
  }
  async function disable() {
    const sub = await current();
    if (!sub) return;
    try { await Shared.call({ op: "pushUnsub", endpoint: sub.endpoint }); } catch (e) {}
    await sub.unsubscribe();
    localStorage.removeItem("labpush:at");
  }
  /* 켜 둔 기기는 하루에 한 번(또는 다른 아이디로 로그인했을 때) 서버에 다시 알려 둔다 */
  Shared.afterSync(async () => {
    try {
      if (!ok() || Notification.permission !== "granted" || !Shared.user) return;
      const last = JSON.parse(localStorage.getItem("labpush:at") || "null");
      if (last && last.who === Shared.user.id && Date.now() - last.at < 86400000) return;
      const sub = await current();
      if (!sub) return;
      await Shared.call({ op: "pushSub", endpoint: sub.endpoint });
      localStorage.setItem("labpush:at", JSON.stringify({ at: Date.now(), who: Shared.user.id }));
    } catch (e) {}
  });
  return { state, enable, disable };
})();
