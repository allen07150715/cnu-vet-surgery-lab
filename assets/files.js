/* 파일 올리기·받기: 수술 플랜(preop.html)과 논문 초안(graduation.html)이 함께 쓴다. photos.js, shared.js 다음에 부른다.
   20MB 까지는 사진과 같은 저장소(이 기기 + 공유 드라이브)에 한 번에 두고, 더 큰 파일은 드라이브에 조각으로 바로 올린다. */
const FILE_MAX = 20 * 1024 * 1024;   // 이 크기까지는 사진처럼 한 번에 올린다 (이 기기에도 보관)
const BIG_MAX = 10 * 1024 * 1024 * 1024;   // 그보다 큰 파일은 10GB 까지 드라이브에 조각으로 바로 올린다
const BIG_UP = 32 * 1024 * 1024, BIG_DOWN = 20 * 1024 * 1024;   // 올리기 조각(256KB 배수) / 받기 조각
const fmtSize = (n) => (n >= 1073741824 ? `${(n / 1073741824).toFixed(2)}GB` : n >= 1048576 ? `${(n / 1048576).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`);

function readAsDataURL(file) {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(file); });
}
function dataToBlob(data, type) {
  const [head, b64] = data.split(",");
  const bin = atob(b64), u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return new Blob([u], { type: type || head.slice(5).split(";")[0] });
}
function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a"); a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 120000);
}

/* 파일 하나를 k 라는 이름으로 올린다. 조각으로 올린 큰 파일이면 true 를 돌려준다 (기록에 big 으로 적어 둔다) */
async function uploadStored(k, file, onProgress) {
  if (file.size <= FILE_MAX) { await PhotoDB.set(k, await readAsDataURL(file)); return false; }
  if (!Shared.on || !Shared.ready) throw new Error("큰 파일은 공유 저장소에 연결된 뒤에 올릴 수 있습니다.");
  await bigUpload(k, file, onProgress);
  return true;
}
/* 올려 둔 파일을 내려받는다. f 는 { name, type, size, big }. 못 받으면 오류를 낸다 */
async function downloadStored(k, f, onProgress) {
  if (!f.big) {
    const data = await PhotoDB.get(k);
    if (!data) throw new Error("파일을 받지 못했습니다. 올린 사람의 기기에서 아직 올리는 중일 수 있습니다. 잠시 뒤 다시 눌러 주세요.");
    saveBlob(dataToBlob(data, f.type), f.name);
    return;
  }
  let handle = null;
  if (window.showSaveFilePicker) {   // 누르자마자 저장 위치를 물어야 한다 (브라우저 규칙)
    try { handle = await showSaveFilePicker({ suggestedName: f.name }); }
    catch (e) { if (e.name === "AbortError") return; }
  } else if (f.size > 2 * 1024 * 1024 * 1024 && !confirm(`${fmtSize(f.size)} 파일입니다. 이 브라우저에서는 다 받은 뒤 한 번에 저장되어 메모리가 많이 필요합니다. 컴퓨터의 Chrome·Edge에서 받는 것을 권합니다. 계속할까요?`)) return;
  try { await bigDownload(k, f, handle, onProgress); }
  catch (e) { throw new Error("파일을 받지 못했습니다. 인터넷 연결을 확인하고 다시 눌러 주세요."); }
}

/* 큰 파일: 서버에서 드라이브 업로드 주소를 받아, 브라우저가 조각씩 바로 올린다. 끊기면 이어서 올린다. */
async function bigUpload(k, file, onProgress) {
  const size = file.size;
  const { url } = await Shared.call({ op: "bigStart", k, size, type: file.type || "application/octet-stream", origin: location.origin });
  let pos = 0, tries = 0;
  const nextFrom = (res) => { const m = /bytes=0-(\d+)/.exec(res.headers.get("Range") || ""); return m ? Number(m[1]) + 1 : 0; };
  while (pos < size) {
    const end = Math.min(pos + BIG_UP, size);
    try {
      const res = await fetch(url, { method: "PUT", headers: { "Content-Range": `bytes ${pos}-${end - 1}/${size}` }, body: file.slice(pos, end) });
      if (res.status === 200 || res.status === 201) { pos = size; break; }
      if (res.status === 308) { pos = nextFrom(res) || end; tries = 0; onProgress(pos / size); continue; }
      if (res.status === 404 || res.status === 410) throw new Error("업로드가 만료되었습니다. 다시 올려 주세요.");
      throw new Error(`드라이브 응답 ${res.status}`);
    } catch (e) {
      if (/만료/.test(e.message) || ++tries > 8) throw e;
      await new Promise((r) => setTimeout(r, Math.min(30000, 1000 * 2 ** tries)));
      try {   // 어디까지 올라갔는지 물어보고 거기서부터 잇는다
        const st = await fetch(url, { method: "PUT", headers: { "Content-Range": `bytes */${size}` } });
        if (st.status === 200 || st.status === 201) { pos = size; break; }
        if (st.status === 308) pos = nextFrom(st);
      } catch (e2) {}
    }
  }
  const r = await Shared.call({ op: "bigDone", k });
  if (Number(r.size) !== size) throw new Error("올린 파일 크기가 맞지 않습니다.");
  onProgress(1);
}
/* 큰 파일 받기: 서버가 조각씩 읽어 준다. 가능하면 파일에 바로 쓰고(Chrome·Edge), 아니면 모아서 내려받는다. */
async function bigDownload(k, f, handle, onProgress) {
  const parts = Math.ceil(f.size / BIG_DOWN), blobs = new Array(parts);
  const writable = handle ? await handle.createWritable() : null;
  let next = 0, got = 0;
  const worker = async () => {
    while (next < parts) {
      const i = next++;
      let r, tries = 0;
      for (;;) {
        try { r = await Shared.call({ op: "bigGet", k, start: i * BIG_DOWN, len: BIG_DOWN }); break; }
        catch (e) { if (++tries > 5) throw e; await new Promise((res) => setTimeout(res, 1500 * tries)); }
      }
      const bin = atob(r.data), u = new Uint8Array(bin.length);
      for (let j = 0; j < bin.length; j++) u[j] = bin.charCodeAt(j);
      if (writable) await writable.write({ type: "write", position: i * BIG_DOWN, data: u });
      else blobs[i] = new Blob([u]);
      got++;
      onProgress(got / parts);
    }
  };
  try { await Promise.all([worker(), worker(), worker()]); }
  catch (e) { if (writable) await writable.abort().catch(() => {}); throw e; }
  if (writable) { await writable.close(); return; }
  saveBlob(new Blob(blobs, { type: f.type || "application/octet-stream" }), f.name);
}
