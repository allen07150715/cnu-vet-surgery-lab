/* 공유 저장소 연결: 연구실 사람들이 같은 기록과 사진을 함께 보고 고친다.
   SHARED_API_URL 이 비어 있으면 예전처럼 이 브라우저에만 저장한다.
   기록은 Google 스프레드시트, 사진은 Google 드라이브에 저장된다 (server/apps-script.gs). */
const SHARED_API_URL = "https://script.google.com/macros/s/AKfycbz6yXbzI6nrkS62pKDpILiw3Rgl3nEp6t_JWGjPIEnBuw2sNy4a-UwQIRC73cqQR0k_7A/exec";

/* 페이지마다 함께 쓰는 부분. lists 는 항목(id)마다, docs 는 통째로 주고받는다.
   여기 없는 값(고른 항목, 걸러 보기, 작성 중인 반출 등록 칸)은 사람마다 따로 둔다. */
const SHARED_SPEC = {
  grad: { lists: ["students"], docs: ["settings"] },
  preop: { lists: ["lists", "presets", "roomPresets"], docs: ["catalog", "confirmTemplate"] },
  cadaver: { lists: ["reports"], docs: [] },
  checkout: { lists: ["entries"], docs: [] },
  dang: { lists: ["shots"], docs: [] },
  todang: { lists: ["shots"], docs: [] },
};

const Shared = (() => {
  const url = SHARED_API_URL.trim();
  const on = !!url;
  const META = "labsync:meta", PW = "labsync:pw";
  const POLL_MS = 15000;
  let meta = readMeta();
  let pushTimer = null, busy = false, again = false, status = "ok", lastErr = "";
  let synced = false;
  const waiting = [];   // 첫 동기화가 끝나면 부를 함수들

  function readMeta() {
    try {
      const m = JSON.parse(localStorage.getItem(META) || "null");
      if (m && m.url === url) return m;
    } catch (e) {}
    return { url, rev: 0, snap: {}, ready: false };
  }
  const saveMeta = () => localStorage.setItem(META, JSON.stringify(meta));
  const pw = () => localStorage.getItem(PW) || "";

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
    const res = await fetch(url, { method: "POST", body: JSON.stringify({ ...body, pw: pw() }) });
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
    if (!on || !meta.ready || !pw()) return;
    const items = [], next = {};
    Object.keys(SHARED_SPEC).forEach((store) => {
      const rec = records(store, local(store));
      Object.entries(rec).forEach(([k, v]) => { const h = hash(v); if (meta.snap[k] !== h) { items.push({ k, v }); next[k] = h; } });
      Object.keys(meta.snap).filter((k) => mine(k) === store && !(k in rec)).forEach((k) => { items.push({ k, del: true }); next[k] = null; });
    });
    if (!items.length) return;
    setStatus("saving");
    for (let i = 0; i < items.length; i += 40) await call({ op: "push", items: items.slice(i, i + 40) });
    Object.entries(next).forEach(([k, h]) => { if (h == null) delete meta.snap[k]; else meta.snap[k] = h; });
    saveMeta();
  }

  /* 다른 사람이 바꾼 것을 받아 와서 내 기록에 합친다 (아직 못 올린 내 수정은 건드리지 않는다) */
  async function pull() {
    const data = await call({ op: "pull", since: meta.rev });
    const byStore = {};
    data.items.forEach((it) => (byStore[mine(it.k)] ||= []).push(it));
    Object.entries(byStore).forEach(([store, list]) => {
      if (!SHARED_SPEC[store]) return;
      const st = local(store) || {};
      const cur = records(store, st);
      let changed = false;
      list.forEach((it) => {
        const mineH = cur[it.k] === undefined ? undefined : hash(cur[it.k]);
        /* 내 기기에서 고친 뒤 아직 못 올린 것 → 내 것을 나중에 올린다.
           한 번도 공유된 적 없는 내 것(페이지가 처음 만든 기본값)은 공유 기록을 따른다 */
        if (meta.snap[it.k] !== undefined && mineH !== meta.snap[it.k]) return;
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
    meta = { url, rev: data.rev, snap, ready: true };
    saveMeta();
    await push();   // 공유 저장소에 아직 없던 부분(처음 쓰는 페이지)은 내 것을 올린다
  }

  async function cycle() {
    if (!on || !meta.ready || !pw()) return;
    if (busy) { again = true; return; }
    busy = true;
    meta = readMeta();   // 같은 브라우저의 다른 탭이 먼저 받아 간 내용을 반영한다
    try {
      await pull();   // 먼저 받아야 이 기기가 처음 만든 기본값으로 다른 사람의 기록을 덮어쓰지 않는다
      await push();
      setStatus("ok");
      if (!synced) { synced = true; waiting.splice(0).forEach((f) => f()); }
    } catch (e) {
      if (e.code === "auth") { localStorage.removeItem(PW); showLogin("비밀번호가 바뀌었습니다. 새 비밀번호를 넣어 주세요."); }
      setStatus("off", e.code === "auth" ? "비밀번호 확인 필요" : "연결 안 됨");
    } finally {
      busy = false;
      if (again) { again = false; setTimeout(cycle, 0); }
    }
  }
  const soon = () => { clearTimeout(pushTimer); pushTimer = setTimeout(cycle, 700); };

  /* ---------- 화면: 연결 상태 표시와 비밀번호 입력 ---------- */
  function setStatus(s, msg = "") {
    status = s; lastErr = msg;
    const b = document.getElementById("syncBadge");
    if (!b) return;
    b.className = `sync-badge ${s}`;
    b.textContent = s === "saving" ? "공유 저장 중…" : msg === "로그인 필요" ? "로그인 필요" : s === "off" ? `공유 ${msg || "연결 안 됨"} · 이 기기에 임시 저장` : "공유됨";
    b.title = s === "off" ? "연결되면 이 기기에서 고친 내용을 자동으로 올립니다." : "연구실 사람들과 같은 기록을 보고 있습니다.";
  }

  function showLogin(msg = "") {
    if (document.getElementById("syncLogin")) { document.getElementById("syncLoginMsg").textContent = msg; return; }
    const box = document.createElement("div");
    box.id = "syncLogin";
    box.className = "sync-login";
    box.innerHTML = `<form class="card">
        <h2>${typeof LAB !== "undefined" ? LAB.name : "연구실"}</h2>
        <p class="muted">연구실 사람들이 함께 쓰는 기록입니다. 연구실 비밀번호를 넣어 주세요.<br>이 기기에서는 한 번만 넣으면 됩니다.</p>
        <input type="password" id="syncPw" autocomplete="current-password" placeholder="연구실 비밀번호" required>
        <p class="errors" id="syncLoginMsg">${msg}</p>
        <button class="primary" type="submit">들어가기</button>
      </form>`;
    document.body.append(box);
    const input = box.querySelector("#syncPw");
    setTimeout(() => input.focus(), 50);
    box.querySelector("form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = box.querySelector("button"), m = box.querySelector("#syncLoginMsg");
      localStorage.setItem(PW, input.value);
      btn.disabled = true; m.textContent = "확인하는 중…";
      try {
        if (!meta.ready) { m.textContent = "공유 기록을 불러오는 중…"; await firstSync(); }
        else await call({ op: "ping" });
        location.reload();
      } catch (err) {
        localStorage.removeItem(PW);
        btn.disabled = false;
        m.textContent = err.code === "auth" ? "비밀번호가 맞지 않습니다."
          : err.code === "setup" ? "공유 저장소에 비밀번호가 아직 설정되지 않았습니다. 관리자에게 알려 주세요."
          : "공유 저장소에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요.";
      }
    });
  }

  function mount() {
    if (!on) return;
    const brand = document.querySelector(".site-header .brand");
    if (brand && !document.getElementById("syncBadge")) {
      const b = document.createElement("span");
      b.id = "syncBadge";
      brand.after(b);   // 연구실 이름 바로 옆
      setStatus(status, lastErr);
    }
    if (!meta.ready || !pw()) { setStatus("off", "로그인 필요"); showLogin(); return; }
    cycle();
    setInterval(() => { if (document.visibilityState === "visible") cycle(); }, POLL_MS);
    addEventListener("focus", cycle);
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") cycle(); });
    addEventListener("pagehide", () => { if (pushTimer) { clearTimeout(pushTimer); cycle(); } });
  }

  if (on) document.documentElement.classList.add("shared-on");
  document.addEventListener("DOMContentLoaded", () => setTimeout(mount, 0));

  return {
    on,
    get ready() { return !on || (meta.ready && !!pw()); },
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
