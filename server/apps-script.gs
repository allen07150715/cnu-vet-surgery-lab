/**
 * 외과 연구실 홈페이지 공유 저장소 (Google Apps Script)
 *
 * 기록은 이 스프레드시트의 'data' 시트에, 사진은 Google 드라이브의
 * '외과 연구실 홈페이지 사진' 폴더에 저장됩니다.
 * 회원은 각자 아이디·비밀번호로 들어오고, 관리자가 수락한 사람만 쓸 수 있습니다.
 * 회원 정보는 스크립트 속성(프로젝트 설정 → 스크립트 속성)에 'u:아이디' 로 저장됩니다.
 *
 * 맨 처음 가입한 사람이 관리자가 되고, 그 뒤 가입은 관리자가 수락해야 합니다.
 * 코드를 바꾼 뒤에는 배포 관리 → 수정 → 새 버전으로 다시 배포하세요.
 */

const SHEET = "data";
const FOLDER_NAME = "외과 연구실 홈페이지 사진";
const CHUNK = 45000;          // 셀 하나에 50,000자까지 들어가므로 그보다 작게 나눠 담는다
const PREFIX = "~";           // 시트가 값을 숫자·날짜로 바꾸지 않도록 붙이는 표시
const TOKEN_DAYS = 180;       // 이 기간 동안 한 번도 안 들어오면 다시 로그인한다 (들어올 때마다 새로 연장)
const ID_RE = /^[a-z0-9_-]{3,20}$/;

function doGet() {
  return ContentService.createTextOutput("외과 연구실 공유 저장소가 작동 중입니다.");
}

function doPost(e) {
  let out;
  try {
    const req = JSON.parse(e.postData.contents);
    out = route_(req);
  } catch (err) {
    out = { ok: false, error: "server", message: String(err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function route_(req) {
  const op = req.op;
  // 로그인하지 않고 쓰는 것
  if (op === "signup") return signup_(req);
  if (op === "login") return login_(req);
  if (op === "pushMsg") return pushMsg_(req.endpoint);   // 휴대폰 앱이 알림 내용을 받아 갈 때 (기기 주소로 확인)
  // 여기부터는 로그인한 회원만
  const me = check_(req.tok);
  if (!me) return { ok: false, error: "auth" };
  if (op === "me") return { ok: true, user: pub_(me), tok: token_(me) };   // 들어올 때마다 로그인 기간을 새로 연장한다
  if (op === "changePw") return changePw_(me, req);
  if (op === "pull") return pull_(Number(req.since) || 0);
  if (op === "push") return push_(me, req.items || []);
  if (op === "putPhoto") return putPhoto_(req.k, req.data);
  if (op === "getPhoto") return getPhoto_(req.k);
  if (op === "delPhoto") return delPhoto_(req.k);
  if (op === "pushKey") return { ok: true, key: vapid_().pub };
  if (op === "pushSub") return pushSub_(me, req.endpoint);
  if (op === "pushUnsub") return pushUnsub_(me, req.endpoint);
  if (op === "bigStart") return bigStart_(req);
  if (op === "bigDone") return bigDone_(req.k);
  if (op === "bigGet") return bigGet_(req.k, req.start, req.len);
  if (op === "ping") return { ok: true, rev: currentRev_(), user: pub_(me) };
  // 관리자만
  if (me.role !== "admin") return { ok: false, error: "admin" };
  if (op === "users") return { ok: true, users: allUsers_().map(pub_) };
  if (op === "approve") return approve_(req.id);
  if (op === "remove") return removeUser_(me, req.id);
  if (op === "setRole") return setRole_(req.id, req.role);
  if (op === "resetPw") return resetPw_(req.id);
  return { ok: false, error: "op" };
}

// ---------- 회원 ----------
function props_() { return PropertiesService.getScriptProperties(); }
function getUser_(id) {
  const raw = props_().getProperty("u:" + id);
  return raw ? JSON.parse(raw) : null;
}
function putUser_(u) { props_().setProperty("u:" + u.id, JSON.stringify(u)); }
function allUsers_() {
  const all = props_().getProperties();
  return Object.keys(all).filter(function (k) { return k.indexOf("u:") === 0; })
    .map(function (k) { return JSON.parse(all[k]); })
    .sort(function (a, b) { return String(a.created || "").localeCompare(String(b.created || "")); });
}
function pub_(u) { return { id: u.id, name: u.name, role: u.role, status: u.status, created: u.created }; }

// 비밀번호는 그대로 두지 않고 소금(salt)을 섞어 여러 번 해시한 값만 저장한다
function hash_(salt, pw) {
  let h = salt + ":" + pw;
  for (let i = 0; i < 300; i++) {
    h = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, h + salt, Utilities.Charset.UTF_8));
  }
  return h;
}
function secret_() {
  let s = props_().getProperty("SECRET");
  if (!s) { s = Utilities.getUuid() + Utilities.getUuid(); props_().setProperty("SECRET", s); }
  return s;
}
function sign_(text) {
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(text, secret_())).replace(/=+$/, "");
}
// 로그인 표: 아이디.만료시각.비밀번호버전.서명 (비밀번호를 바꾸거나 회원을 지우면 더 이상 통하지 않는다)
function token_(u) {
  const body = u.id + "." + (Date.now() + TOKEN_DAYS * 86400000) + "." + (u.ver || 0);
  return body + "." + sign_(body);
}
function check_(tok) {
  const p = String(tok || "").split(".");
  if (p.length !== 4) return null;
  const body = p[0] + "." + p[1] + "." + p[2];
  if (sign_(body) !== p[3] || Number(p[1]) < Date.now()) return null;
  const u = getUser_(p[0]);
  if (!u || u.status !== "active" || String(u.ver || 0) !== p[2]) return null;
  return u;
}

function signup_(req) {
  const id = String(req.id || "").trim().toLowerCase(), name = String(req.name || "").trim(), pw = String(req.pw || "");
  if (!ID_RE.test(id)) return { ok: false, error: "id" };
  if (!name) return { ok: false, error: "name" };
  if (pw.length < 6) return { ok: false, error: "pw" };
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    if (getUser_(id)) return { ok: false, error: "taken" };
    const first = allUsers_().length === 0;
    // 회원이 아무도 없으면 처음 가입한 사람이 바로 관리자가 된다
    const salt = Utilities.getUuid();
    putUser_({ id: id, name: name, role: first ? "admin" : "member", status: first ? "active" : "pending",
      salt: salt, hash: hash_(salt, pw), ver: 0, created: new Date().toISOString() });
    return { ok: true, status: first ? "active" : "pending" };
  } finally {
    lock.releaseLock();
  }
}

function login_(req) {
  const id = String(req.id || "").trim().toLowerCase();
  const cache = CacheService.getScriptCache(), fk = "fail:" + id;
  const fails = Number(cache.get(fk)) || 0;
  if (fails >= 10) return { ok: false, error: "locked" };   // 10번 틀리면 10분 동안 막는다
  const u = getUser_(id);
  if (!u || hash_(u.salt, String(req.pw || "")) !== u.hash) {
    cache.put(fk, String(fails + 1), 600);
    return { ok: false, error: "auth" };
  }
  cache.remove(fk);
  if (u.status !== "active") return { ok: false, error: "pending" };
  return { ok: true, tok: token_(u), user: pub_(u) };
}

function changePw_(me, req) {
  if (hash_(me.salt, String(req.old || "")) !== me.hash) return { ok: false, error: "old" };
  const pw = String(req.pw || "");
  if (pw.length < 6) return { ok: false, error: "pw" };
  me.salt = Utilities.getUuid(); me.hash = hash_(me.salt, pw); me.ver = (me.ver || 0) + 1;
  putUser_(me);
  return { ok: true, tok: token_(me) };
}

function approve_(id) {
  const u = getUser_(id);
  if (!u) return { ok: false, error: "nouser" };
  u.status = "active"; putUser_(u);
  return { ok: true };
}
function admins_() { return allUsers_().filter(function (u) { return u.role === "admin" && u.status === "active"; }); }
// 가입 신청 거절도 이것으로 한다
function removeUser_(me, id) {
  if (id === me.id) return { ok: false, error: "self" };
  props_().deleteProperty("u:" + id);
  return { ok: true };
}
function setRole_(id, role) {
  if (role !== "admin" && role !== "member") return { ok: false, error: "role" };
  const u = getUser_(id);
  if (!u) return { ok: false, error: "nouser" };
  if (u.role === "admin" && role === "member" && admins_().length <= 1) return { ok: false, error: "lastadmin" };
  u.role = role; putUser_(u);
  return { ok: true };
}
// 임시 비밀번호를 만들어 관리자에게 알려 준다 (본인이 로그인한 뒤 바꾸게 한다)
function resetPw_(id) {
  const u = getUser_(id);
  if (!u) return { ok: false, error: "nouser" };
  const temp = String(Math.floor(100000 + Math.random() * 900000));
  u.salt = Utilities.getUuid(); u.hash = hash_(u.salt, temp); u.ver = (u.ver || 0) + 1;
  putUser_(u);
  return { ok: true, temp: temp };
}

// ---------- 기록 ----------
function sheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SHEET);
  if (!sh) {
    sh = ss.insertSheet(SHEET);
    sh.getRange(1, 1, 1, 4).setValues([["key", "rev", "deleted", "json"]]);
    sh.setFrozenRows(1);
  }
  return sh;
}

function currentRev_() {
  const c = CacheService.getScriptCache().get("REV");
  if (c != null) return Number(c);
  const r = Number(props_().getProperty("REV")) || 0;
  CacheService.getScriptCache().put("REV", String(r), 21600);
  return r;
}

// since 이후에 바뀐 기록만 돌려준다 (since=0 이면 전부)
function pull_(since) {
  const rev = currentRev_();
  if (since >= rev) return { ok: true, rev: rev, items: [] };
  const sh = sheet_(), n = sh.getLastRow() - 1;
  if (n < 1) return { ok: true, rev: rev, items: [] };
  const rows = sh.getRange(2, 1, n, Math.max(4, sh.getLastColumn())).getValues();
  const items = [];
  rows.forEach(function (r) {
    if (!r[0] || Number(r[1]) <= since) return;
    if (r[2]) items.push({ k: String(r[0]), del: true });
    else items.push({ k: String(r[0]), v: String(r.slice(3).join("")).replace(/^~/, "") });
  });
  return { ok: true, rev: rev, items: items };
}

// 졸업요건: 관리자가 아니면 이름이 내 계정 이름과 같은 학생 기록만 고칠 수 있다 (요건 설정·삭제는 관리자만)
function gradAllowed_(me, it, cur) {
  if (it.k.indexOf("grad/") !== 0 || me.role === "admin") return true;
  if (it.k.indexOf("grad/students/") !== 0 || it.del) return false;
  const nameOf = function (v) { try { return String(JSON.parse(v).name || ""); } catch (e) { return null; } };
  if (nameOf(it.v) !== me.name) return false;
  return !cur || cur.del || nameOf(cur.v) === me.name;
}
// 카데바 피드백: 피드백 담당자만 자기 이름으로 쓰고, 고치고 지우는 것은 쓴 사람과 관리자만 할 수 있다
// (이름은 assets/cadaver-common.js 의 CADAVER_REVIEWERS 와 같게)
const FB_REVIEWERS = ["정성목", "김대현", "이해범", "정재민", "성정현", "윤종필", "배승표", "김영진", "남중현"];
function fbAllowed_(me, it, cur) {
  if (it.k.indexOf("cadfb/") !== 0 || me.role === "admin") return true;
  const byOf = function (v) { try { return String(JSON.parse(v).by || ""); } catch (e) { return null; } };
  const had = cur && !cur.del;
  if (had && byOf(cur.v) !== me.name) return false;
  return it.del ? true : FB_REVIEWERS.indexOf(me.name) >= 0 && byOf(it.v) === me.name;
}
// 케이스: 대학원생만 자기 이름으로 쓰고, 자기 것만 고치고 지울 수 있다.
// 관리자는 이미 적힌 것을 고치고 지울 수 있다. 새로 대신 적거나 누구 케이스인지 바꾸지는 못한다
// (이름은 assets/app.js 의 STUDENTS 전체와 같게: 박사과정, 2년차, 1년차 순)
const CASE_WRITERS = ["배승표", "성정현", "김영진", "남중현",
  "백현이", "문승연", "박정훈", "최예은", "홍진서", "이다희", "주민성",
  "조명준", "김예호", "반지훈", "김재훈", "김민종", "이수아", "백종엽", "황나경"];
function caseAllowed_(me, it, cur) {
  if (it.k.indexOf("cases/") !== 0) return true;
  const byOf = function (v) { try { return String(JSON.parse(v).by || ""); } catch (e) { return null; } };
  if (me.role === "admin" && (it.del || (cur && !cur.del && byOf(it.v) !== null && byOf(it.v) === byOf(cur.v)))) return true;
  if (CASE_WRITERS.indexOf(me.name) < 0) return false;
  if (cur && !cur.del && byOf(cur.v) !== me.name) return false;
  return it.del ? true : byOf(it.v) === me.name;
}
// 케이스에서 사람별로 채워야 하는 수: 관리자만 정한다. 지울 때는 값을 비워 쓴다
function goalAllowed_(me, it) {
  if (it.k.indexOf("casegoal/") !== 0) return true;
  return me.role === "admin" && !it.del;
}
// 석사평가표: 교수님이면 누구나 모든 칸을 적고 고칠 수 있다 (관리자도 대신 적지 못한다). 보는 것은 회원 모두 할 수 있다
// 기록 이름은 "학기_학생_항목". 지울 때는 값을 비워 쓴다 (이름은 assets/app.js 의 PROFESSORS 와, 항목은 evaluation.html 의 ITEMS 와 같게)
const EVAL_PROFS = ["정성목", "김대현", "이해범", "정재민"];
const EVAL_KEYS = ["safety", "clinic", "surgery", "duty", "research", "total", "comment"];
function evalAllowed_(me, it) {
  if (it.k.indexOf("evals/") !== 0) return true;
  if (it.del || EVAL_PROFS.indexOf(me.name) < 0) return false;
  const p = it.k.split("/"), id = p.length === 3 && p[1] === "items" ? p[2].split("_") : [];
  if (id.length !== 3 || EVAL_KEYS.indexOf(id[2]) < 0) return false;
  try {
    const v = JSON.parse(it.v);
    return v.id === p[2] && v.sem === id[0] && v.student === id[1] && v.item === id[2] && v.by === me.name &&
      (id[2] === "comment" ? typeof v.v === "string" : ["P", "F", ""].indexOf(v.v) >= 0);
  } catch (e) { return false; }
}
function readRow_(sh, row) {
  const r = sh.getRange(row, 1, 1, Math.max(4, sh.getLastColumn())).getValues()[0];
  return r[2] ? { del: true } : { v: String(r.slice(3).join("")).replace(/^~/, "") };
}

// 바뀐 기록을 쓴다. 항목마다 rev 를 하나씩 올려서 다른 사람이 받아 갈 수 있게 한다.
// 고칠 수 없는 기록은 쓰지 않고, 지금 저장된 내용을 denied 로 돌려줘 그 기기가 되돌리게 한다
function push_(me, items) {
  let events = [], out;
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = sheet_(), props = props_();
    let rev = Number(props.getProperty("REV")) || 0;
    const n = sh.getLastRow() - 1;
    const keys = n > 0 ? sh.getRange(2, 1, n, 1).getValues().map(function (r) { return String(r[0]); }) : [];
    const rowOf = {};
    keys.forEach(function (k, i) { rowOf[k] = i + 2; });
    let next = sh.getLastRow() + 1;
    const denied = [];
    items.forEach(function (it) {
      if (!it || !it.k) return;
      const watch = it.k.indexOf("cadaver/reports/") === 0 || it.k.indexOf("preop/lists/") === 0 || it.k.indexOf("cadfb/items/") === 0;
      const cur = rowOf[it.k] && (watch || it.k.indexOf("grad/") === 0 || it.k.indexOf("cases/") === 0 || it.k.indexOf("casegoal/") === 0 || it.k.indexOf("evals/") === 0) ? readRow_(sh, rowOf[it.k]) : null;
      if (!gradAllowed_(me, it, cur) || !fbAllowed_(me, it, cur) || !caseAllowed_(me, it, cur) || !goalAllowed_(me, it) || !evalAllowed_(me, it)) {
        denied.push(cur && !cur.del ? { k: it.k, v: cur.v } : { k: it.k, del: true });
        return;
      }
      rev++;
      const chunks = [];
      if (!it.del) {
        const s = PREFIX + String(it.v);
        for (let i = 0; i < s.length; i += CHUNK) chunks.push(s.slice(i, i + CHUNK));
      }
      const width = Math.max(4, sh.getLastColumn(), 3 + chunks.length);
      const vals = [it.k, rev, it.del ? "1" : ""].concat(chunks);
      while (vals.length < width) vals.push("");
      let row = rowOf[it.k];
      if (!row) { row = next++; rowOf[it.k] = row; }
      const range = sh.getRange(row, 1, 1, width);
      range.setNumberFormat("@");
      range.setValues([vals]);
      if (watch && !it.del) {
        try {
          const rowVal = function (k) { const r = rowOf[k] ? readRow_(sh, rowOf[k]) : null; return r && !r.del ? r.v : ""; };
          events = events.concat(pushEvents_(it.k, cur && !cur.del ? cur.v : "", it.v, rowVal));
        } catch (e) {}
      }
    });
    props.setProperty("REV", String(rev));
    CacheService.getScriptCache().put("REV", String(rev), 21600);
    out = { ok: true, rev: rev, denied: denied };
  } finally {
    lock.releaseLock();
  }
  // 휴대폰 알림은 저장이 끝난 뒤에 보낸다 (실패해도 저장에는 영향 없음)
  // 첫 피드백은 보고서와 피드백 기록이 함께 바뀌므로 같은 알림은 한 번만 보낸다
  const sent = {};
  events.forEach(function (ev) {
    const id = ev[1] + "|" + ev[3];
    if (sent[id]) return;
    sent[id] = true;
    try { pushSend_(ev[0], ev[1], ev[2], ev[3], me.name); } catch (e) { console.warn("push", e); }
  });
  return out;
}

// ---------- 휴대폰 푸시 알림 (Web Push) ----------
// 알림 내용은 이 서버에 잠시 맡겨 두고, 휴대폰에는 "새 알림이 있다"는 빈 신호만 보낸다.
// 신호를 받은 휴대폰(앱의 sw.js)이 pushMsg 로 내용을 받아 알림을 띄운다. 그래서 내용 암호화가 필요 없고,
// 푸시 서비스에 보내는 서명(VAPID, P-256 ECDSA)만 여기서 직접 계산한다. 서명 키는 스크립트 속성에만 있다.
// 아래 명단은 assets/app.js, assets/cadaver-common.js 의 명단과 같아야 한다.
const PUSH_CADAVER = FB_REVIEWERS;
const PUSH_PREOP_REVIEWERS = ["김영진", "성정현"];
const PUSH_PREOP_PROFS = ["정재민", "이해범"];
const PUSH_SITE = "https://allen07150715.github.io/cnu-vet-surgery-lab/";

const EC_P = BigInt("0xffffffff00000001000000000000000000000000ffffffffffffffffffffffff");
const EC_N = BigInt("0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551");
const EC_G = [BigInt("0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296"),
  BigInt("0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5")];
function ecMod_(a, m) { const r = a % m; return r < BigInt(0) ? r + m : r; }
function ecInv_(a, m) {
  let lm = BigInt(1), hm = BigInt(0), low = ecMod_(a, m), high = m;
  while (low > BigInt(1)) {
    const q = high / low;
    const nm = hm - lm * q, nw = high - low * q;
    hm = lm; high = low; lm = nm; low = nw;
  }
  return ecMod_(lm, m);
}
function ecAdd_(P, Q) {
  if (!P) return Q;
  if (!Q) return P;
  let l;
  if (P[0] === Q[0]) {
    if (ecMod_(P[1] + Q[1], EC_P) === BigInt(0)) return null;
    l = ecMod_((BigInt(3) * P[0] * P[0] - BigInt(3)) * ecInv_(BigInt(2) * P[1], EC_P), EC_P);
  } else {
    l = ecMod_((Q[1] - P[1]) * ecInv_(Q[0] - P[0], EC_P), EC_P);
  }
  const x = ecMod_(l * l - P[0] - Q[0], EC_P);
  return [x, ecMod_(l * (P[0] - x) - P[1], EC_P)];
}
function ecMul_(k, P) {
  let R = null, A = P;
  while (k > BigInt(0)) {
    if (k & BigInt(1)) R = ecAdd_(R, A);
    A = ecAdd_(A, A);
    k >>= BigInt(1);
  }
  return R;
}
function bytesToBig_(b) {
  let h = "0x0";
  for (let i = 0; i < b.length; i++) h += ((b[i] & 255) < 16 ? "0" : "") + (b[i] & 255).toString(16);
  return BigInt(h);
}
function bigToBytes_(n) {
  const h = n.toString(16).padStart(64, "0"), out = [];
  for (let i = 0; i < 64; i += 2) { const v = parseInt(h.substr(i, 2), 16); out.push(v > 127 ? v - 256 : v); }
  return out;
}
function b64u_(bytes) { return Utilities.base64EncodeWebSafe(bytes).replace(/=+$/, ""); }
// ES256 서명: k 는 비밀키와 메시지로 정한다 (HMAC, RFC 6979 와 같은 생각)
function ecSign_(msg, dBytes) {
  const hb = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, msg, Utilities.Charset.UTF_8);
  const h = bytesToBig_(hb), d = bytesToBig_(dBytes);
  for (let ctr = 0; ctr < 100; ctr++) {
    const kb = Utilities.computeHmacSha256Signature(hb.concat([ctr]), dBytes);
    const k = ecMod_(bytesToBig_(kb), EC_N);
    if (k === BigInt(0)) continue;
    const r = ecMod_(ecMul_(k, EC_G)[0], EC_N);
    if (r === BigInt(0)) continue;
    const s = ecMod_(ecInv_(k, EC_N) * (h + r * d), EC_N);
    if (s === BigInt(0)) continue;
    return bigToBytes_(r).concat(bigToBytes_(s));
  }
  throw new Error("sign");
}
// 서명 키: 처음 한 번 만들어 스크립트 속성에 둔다
function vapid_() {
  const props = props_(), raw = props.getProperty("VAPID");
  if (raw) return JSON.parse(raw);
  let seed = [];
  for (let i = 0; i < 4; i++) seed = seed.concat(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,
    Utilities.getUuid() + Utilities.getUuid() + Date.now() + Math.random()));
  const d = ecMod_(bytesToBig_(seed), EC_N - BigInt(1)) + BigInt(1);
  const Q = ecMul_(d, EC_G);
  const v = { d: b64u_(bigToBytes_(d)), pub: b64u_([4].concat(bigToBytes_(Q[0]), bigToBytes_(Q[1]))) };
  props.setProperty("VAPID", JSON.stringify(v));
  return v;
}
function vapidJwt_(aud) {
  const cache = CacheService.getScriptCache(), ck = "jwt:" + aud, hit = cache.get(ck);
  if (hit) return hit;
  const v = vapid_();
  const enc = function (o) { return b64u_(Utilities.newBlob(JSON.stringify(o)).getBytes()); };
  const body = enc({ typ: "JWT", alg: "ES256" }) + "." +
    enc({ aud: aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: PUSH_SITE });
  const jwt = body + "." + b64u_(ecSign_(body, Utilities.base64DecodeWebSafe(v.d + "==".slice(0, (4 - v.d.length % 4) % 4))));
  cache.put(ck, jwt, 6 * 3600);
  return jwt;
}

// 구독: 사람마다 기기 5대까지. 같은 기기를 다른 아이디로 쓰면 마지막 아이디로 옮긴다
function pushSubs_(id) { try { return JSON.parse(props_().getProperty("push:" + id) || "[]"); } catch (e) { return []; } }
function pushSub_(me, endpoint) {
  if (!/^https:\/\//.test(String(endpoint || "")) || String(endpoint).length > 1000) return { ok: false, error: "endpoint" };
  const props = props_(), all = props.getProperties();
  Object.keys(all).forEach(function (k) {
    if (k.indexOf("push:") !== 0 || k === "push:" + me.id) return;
    const list = JSON.parse(all[k] || "[]"), left = list.filter(function (s) { return s.e !== endpoint; });
    if (left.length !== list.length) props.setProperty(k, JSON.stringify(left));
  });
  const mine = pushSubs_(me.id).filter(function (s) { return s.e !== endpoint; });
  mine.push({ e: endpoint, at: new Date().toISOString() });
  props.setProperty("push:" + me.id, JSON.stringify(mine.slice(-5)));
  return { ok: true };
}
function pushUnsub_(me, endpoint) {
  props_().setProperty("push:" + me.id, JSON.stringify(pushSubs_(me.id).filter(function (s) { return s.e !== endpoint; })));
  return { ok: true };
}
function pushKey_(endpoint) {
  return "pm:" + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, endpoint)).slice(0, 40);
}
// 휴대폰이 신호를 받고 내용을 가져간다 (기기 주소를 아는 기기만 자기 알림을 받는다). 하나씩 꺼낸다
function pushMsg_(endpoint) {
  if (!endpoint) return { ok: false, error: "endpoint" };
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const cache = CacheService.getScriptCache(), k = pushKey_(String(endpoint));
    const list = JSON.parse(cache.get(k) || "[]");
    const msg = list.shift() || null;
    if (list.length) cache.put(k, JSON.stringify(list), 21600); else cache.remove(k);
    return { ok: true, msg: msg };
  } finally {
    lock.releaseLock();
  }
}
// 이름 → 그 이름으로 가입한 사람들의 기기에 알림을 보낸다
function pushSend_(names, title, body, url, exceptName) {
  const want = {};
  names.forEach(function (n) { n = String(n || "").trim(); if (n && n !== exceptName) want[n] = true; });
  if (!Object.keys(want).length) return;
  const users = allUsers_().filter(function (u) { return u.status === "active" && want[u.name]; });
  const cache = CacheService.getScriptCache(), reqs = [], targets = [];
  users.forEach(function (u) {
    pushSubs_(u.id).forEach(function (s) {
      const k = pushKey_(s.e), list = JSON.parse(cache.get(k) || "[]");
      list.push({ t: title, b: body, u: url, at: Date.now() });
      cache.put(k, JSON.stringify(list.slice(-20)), 21600);
      const aud = s.e.match(/^https:\/\/[^/]+/)[0];
      reqs.push({ url: s.e, method: "post", payload: "", muteHttpExceptions: true,
        headers: { TTL: "86400", Urgency: "high", Authorization: "vapid t=" + vapidJwt_(aud) + ", k=" + vapid_().pub } });
      targets.push({ id: u.id, e: s.e });
    });
  });
  if (!reqs.length) return;
  const res = UrlFetchApp.fetchAll(reqs);
  res.forEach(function (r, i) {   // 앱을 지웠거나 알림을 끈 기기는 명단에서 뺀다
    const c = r.getResponseCode();
    if (c === 404 || c === 410) pushUnsub_({ id: targets[i].id }, targets[i].e);
  });
  return res.map(function (r) { return r.getResponseCode(); });
}
// 저장된 기록이 바뀐 것을 보고 누구에게 알릴지 정한다 (홈 화면 노란 알림과 같은 규칙)
function pushEvents_(k, oldV, newV, rowVal) {
  if (k.indexOf("cadfb/items/") === 0) {   // 새 피드백 → 보고서를 쓴 학생에게 (고친 것은 알리지 않는다)
    if (oldV) return [];
    const f = JSON.parse(newV), v = rowVal("cadaver/reports/" + f.report);
    if (!v) return [];
    const r = JSON.parse(v);
    return [[[r.trainee], "카데바 보고서에 피드백이 도착했습니다", [f.by, r.trainee, r.date, r.procedure].filter(Boolean).join(" · "),
      "cadaver.html?view=" + encodeURIComponent(r.id || "")]];
  }
  if (k.indexOf("cadaver/reports/") !== 0 && k.indexOf("preop/lists/") !== 0) return [];
  let o = {}, n = {};
  try { o = oldV ? JSON.parse(oldV) : {}; } catch (e) {}
  try { n = newV ? JSON.parse(newV) : {}; } catch (e) { return []; }
  const fresh = function (f) { return n[f] && n[f] !== o[f]; };
  const ev = [];
  if (k.indexOf("cadaver/reports/") === 0) {
    const what = [n.trainee, n.date, n.procedure].filter(Boolean).join(" · ");
    const url = "cadaver.html?view=" + encodeURIComponent(n.id || "");
    if (fresh("reviewedAt")) ev.push([[n.trainee], "카데바 보고서에 피드백이 도착했습니다", (n.reviewer ? n.reviewer + " · " : "") + what, url]);
    else if (fresh("submittedAt") && !n.reviewedAt) ev.push([PUSH_CADAVER.filter(function (x) { return x !== n.trainee; }), "피드백을 기다리는 카데바 보고서", what, url]);
  } else {
    const what = [n.date, [n.chart, n.animal].filter(Boolean).join(" "), n.procedure].filter(Boolean).join(" · ");
    const url = "preop.html?open=" + encodeURIComponent(n.id || "");
    if (fresh("confirmedAt")) ev.push([PUSH_PREOP_REVIEWERS.concat([n.attending]), "수술 전 체크리스트가 최종확인되었습니다", what + (n.confirmedBy ? " · " + n.confirmedBy : ""), url]);
    else if (fresh("reviewedAt") && !n.confirmedAt) ev.push([PUSH_PREOP_PROFS, "최종확인할 수술 전 체크리스트", what + (n.reviewedBy ? " · 검토 " + n.reviewedBy : ""), url]);
    else if (fresh("submittedAt") && !n.reviewedAt && !n.confirmedAt) ev.push([PUSH_PREOP_REVIEWERS, "검토할 수술 전 체크리스트 (제출됨)", what + (n.submittedBy ? " · " + n.submittedBy : ""), url]);
  }
  return ev;
}

// ---------- 사진 ----------
function folder_() {
  const props = props_();
  const id = props.getProperty("FOLDER_ID");
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) {} }
  const f = DriveApp.createFolder(FOLDER_NAME);
  props.setProperty("FOLDER_ID", f.getId());
  return f;
}
function safeName_(k) { return String(k).replace(/[^A-Za-z0-9:_-]/g, "_"); }
function trashAll_(name) {
  const it = folder_().getFilesByName(name);
  while (it.hasNext()) it.next().setTrashed(true);
}

function putPhoto_(k, data) {
  if (!k || !data) return { ok: false, error: "photo" };
  // 사진과 수술 플랜 파일(PPT·PDF 등)을 함께 받는다
  const m = String(data).match(/^data:([\w.+-]+\/[\w.+-]+)?;base64,(.+)$/);
  if (!m) return { ok: false, error: "photo" };
  const name = safeName_(k);
  trashAll_(name);
  folder_().createFile(Utilities.newBlob(Utilities.base64Decode(m[2]), m[1] || "application/octet-stream", name));
  return { ok: true };
}

function getPhoto_(k) {
  const it = folder_().getFilesByName(safeName_(k));
  if (!it.hasNext()) return { ok: true, data: null };
  const blob = it.next().getBlob();
  return { ok: true, data: "data:" + blob.getContentType() + ";base64," + Utilities.base64Encode(blob.getBytes()) };
}

// ---------- 큰 파일 (수술 플랜, 한 파일 10GB 까지) ----------
// 브라우저가 드라이브에 직접 조각으로 올리고(재개 가능 업로드), 받을 때는 이 서버가 조각씩 읽어 준다.
// 처음 넣을 때 편집기에서 authorizeBigFiles 를 한 번 실행해 외부 요청 권한을 승인해야 한다.
const BIG_MAX = 10 * 1024 * 1024 * 1024;
const BIG_PART = 20 * 1024 * 1024;
function bigStart_(req) {
  const size = Number(req.size) || 0;
  if (!req.k || size <= 0 || size > BIG_MAX) return { ok: false, error: "size" };
  const name = safeName_(req.k);
  trashAll_(name);
  const res = UrlFetchApp.fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,size", {
    method: "post",
    contentType: "application/json; charset=UTF-8",
    headers: {
      Authorization: "Bearer " + ScriptApp.getOAuthToken(),
      "X-Upload-Content-Type": String(req.type || "application/octet-stream"),
      "X-Upload-Content-Length": String(size),
      Origin: String(req.origin || ""),
    },
    payload: JSON.stringify({ name: name, parents: [folder_().getId()] }),
    muteHttpExceptions: true,
  });
  if (res.getResponseCode() !== 200) return { ok: false, error: "drive", message: res.getContentText().slice(0, 300) };
  const h = res.getAllHeaders();
  return { ok: true, url: h.Location || h.location };
}
function bigFile_(k) {
  const it = folder_().getFilesByName(safeName_(k));
  return it.hasNext() ? it.next() : null;
}
function bigDone_(k) {
  const f = bigFile_(k);
  return f ? { ok: true, size: f.getSize() } : { ok: false, error: "nofile" };
}
function bigGet_(k, start, len) {
  const f = bigFile_(k);
  if (!f) return { ok: false, error: "nofile" };
  const size = f.getSize();
  start = Math.max(0, Number(start) || 0);
  const end = Math.min(start + Math.min(Number(len) || BIG_PART, BIG_PART), size) - 1;
  if (end < start) return { ok: true, data: "", size: size };
  const res = UrlFetchApp.fetch("https://www.googleapis.com/drive/v3/files/" + f.getId() + "?alt=media", {
    headers: { Authorization: "Bearer " + ScriptApp.getOAuthToken(), Range: "bytes=" + start + "-" + end },
    muteHttpExceptions: true,
  });
  const code = res.getResponseCode();
  if (code !== 206 && code !== 200) return { ok: false, error: "drive" };
  return { ok: true, data: Utilities.base64Encode(res.getContent()), size: size };
}
// 편집기에서 한 번 실행: 외부 요청 권한 승인 + 드라이브 남은 용량 확인
function authorizeBigFiles() {
  const res = UrlFetchApp.fetch("https://www.googleapis.com/drive/v3/about?fields=storageQuota", {
    headers: { Authorization: "Bearer " + ScriptApp.getOAuthToken() },
  });
  const q = JSON.parse(res.getContentText()).storageQuota;
  const gb = function (n) { return n ? (Number(n) / 1073741824).toFixed(1) + "GB" : "무제한"; };
  Logger.log("드라이브 용량: 전체 " + gb(q.limit) + ", 사용 " + gb(q.usage));
}

function delPhoto_(k) {
  trashAll_(safeName_(k));
  return { ok: true };
}
