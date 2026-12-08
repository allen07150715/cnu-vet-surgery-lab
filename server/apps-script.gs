/**
 * 외과 연구실 홈페이지 공유 저장소 (Google Apps Script)
 *
 * 기록은 이 스프레드시트의 'data' 시트에, 사진은 Google 드라이브의
 * '외과 연구실 홈페이지 사진' 폴더에 저장됩니다.
 *
 * 설정: 아래 LAB_PASSWORD 의 따옴표 안을 연구실 비밀번호로 바꾼 뒤 저장하고,
 *       배포 → 새 배포 → 웹 앱 (실행: 나, 액세스: 모든 사용자) 으로 배포하세요.
 *       비밀번호를 바꾼 뒤에는 배포 관리 → 수정 → 새 버전으로 다시 배포해야 적용됩니다.
 */
const LAB_PASSWORD = "여기에-연구실-비밀번호";

const SHEET = "data";
const FOLDER_NAME = "외과 연구실 홈페이지 사진";
const CHUNK = 45000;          // 셀 하나에 50,000자까지 들어가므로 그보다 작게 나눠 담는다
const PREFIX = "~";           // 시트가 값을 숫자·날짜로 바꾸지 않도록 붙이는 표시

function doGet() {
  return ContentService.createTextOutput("외과 연구실 공유 저장소가 작동 중입니다.");
}

function doPost(e) {
  let out;
  try {
    const req = JSON.parse(e.postData.contents);
    if (!LAB_PASSWORD || LAB_PASSWORD === "여기에-연구실-비밀번호") out = { ok: false, error: "setup" };
    else if (req.pw !== LAB_PASSWORD) out = { ok: false, error: "auth" };
    else if (req.op === "pull") out = pull_(Number(req.since) || 0);
    else if (req.op === "push") out = push_(req.items || []);
    else if (req.op === "putPhoto") out = putPhoto_(req.k, req.data);
    else if (req.op === "getPhoto") out = getPhoto_(req.k);
    else if (req.op === "delPhoto") out = delPhoto_(req.k);
    else if (req.op === "ping") out = { ok: true, rev: currentRev_() };
    else out = { ok: false, error: "op" };
  } catch (err) {
    out = { ok: false, error: "server", message: String(err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

/* ---------- 기록 ---------- */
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
  const r = Number(PropertiesService.getScriptProperties().getProperty("REV")) || 0;
  CacheService.getScriptCache().put("REV", String(r), 21600);
  return r;
}

/* since 이후에 바뀐 기록만 돌려준다 (since=0 이면 전부) */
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

/* 바뀐 기록을 쓴다. 항목마다 rev 를 하나씩 올려서 다른 사람이 받아 갈 수 있게 한다 */
function push_(items) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = sheet_(), props = PropertiesService.getScriptProperties();
    let rev = Number(props.getProperty("REV")) || 0;
    const n = sh.getLastRow() - 1;
    const keys = n > 0 ? sh.getRange(2, 1, n, 1).getValues().map(function (r) { return String(r[0]); }) : [];
    const rowOf = {};
    keys.forEach(function (k, i) { rowOf[k] = i + 2; });
    let next = sh.getLastRow() + 1;
    items.forEach(function (it) {
      if (!it || !it.k) return;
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
    });
    props.setProperty("REV", String(rev));
    CacheService.getScriptCache().put("REV", String(rev), 21600);
    return { ok: true, rev: rev };
  } finally {
    lock.releaseLock();
  }
}

/* ---------- 사진 ---------- */
function folder_() {
  const props = PropertiesService.getScriptProperties();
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
  const m = String(data).match(/^data:(image\/[a-z+]+);base64,(.+)$/);
  if (!m) return { ok: false, error: "photo" };
  const name = safeName_(k);
  trashAll_(name);
  folder_().createFile(Utilities.newBlob(Utilities.base64Decode(m[2]), m[1], name));
  return { ok: true };
}

function getPhoto_(k) {
  const it = folder_().getFilesByName(safeName_(k));
  if (!it.hasNext()) return { ok: true, data: null };
  const blob = it.next().getBlob();
  return { ok: true, data: "data:" + blob.getContentType() + ";base64," + Utilities.base64Encode(blob.getBytes()) };
}

function delPhoto_(k) {
  trashAll_(safeName_(k));
  return { ok: true };
}
