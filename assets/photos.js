/* 사진 저장 (브라우저 IndexedDB): 카데바 실습 보고서와 실습 물품 반출이 함께 쓴다.
   사진은 올릴 때 긴 변 1400px JPEG로 줄여 저장한다. */
const PhotoDB = {
  _db: null,
  open() {
    return (this._db ||= new Promise((res, rej) => {
      const q = indexedDB.open("lab-photos", 1);
      q.onupgradeneeded = () => q.result.createObjectStore("p");
      q.onsuccess = () => res(q.result);
      q.onerror = () => rej(q.error);
    }));
  },
  async get(k) {
    const db = await this.open();
    return new Promise((r) => { const t = db.transaction("p").objectStore("p").get(k); t.onsuccess = () => r(t.result || null); t.onerror = () => r(null); });
  },
  async set(k, v) {
    const db = await this.open();
    return new Promise((r, j) => {
      const tx = db.transaction("p", "readwrite");
      v == null ? tx.objectStore("p").delete(k) : tx.objectStore("p").put(v, k);
      tx.oncomplete = () => r(); tx.onerror = () => j(tx.error);
    });
  },
};

function compressImage(file) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => {
      const max = 1400, s = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      res(c.toDataURL("image/jpeg", 0.82));
    };
    img.onerror = () => rej(new Error("이미지를 열 수 없습니다"));
    img.src = URL.createObjectURL(file);
  });
}
