/* 휴대폰 앱(홈 화면에 설치)용: 항상 인터넷에서 새로 받고, 인터넷이 안 되면 마지막으로 받은 화면을 보여 준다.
   공유 저장소(Google)로 가는 요청은 건드리지 않는다 */
const CACHE = "lab-app-v1";
const CORE = ["./", "./index.html", "./graduation.html", "./preop.html", "./checkout.html", "./cadaver.html",
  "./cadaver-summary.html", "./gaedang.html", "./todang.html", "./ward.html", "./oxygen.html",
  "./install.html", "./manifest.webmanifest", "./assets/icons/icon-192.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CORE)).catch(() => {}).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin) return;
  e.respondWith(fetch(req).then((res) => {
    if (res.ok) {
      const copy = res.clone();
      caches.open(CACHE).then(async (c) => {
        /* 같은 파일의 예전 버전(?v=...)은 지운다 */
        if (url.search) for (const k of await c.keys()) {
          const ku = new URL(k.url);
          if (ku.pathname === url.pathname && ku.search !== url.search) c.delete(k);
        }
        c.put(req, copy);
      });
    }
    return res;
  }).catch(async () => (await caches.match(req)) || (await caches.match(req, { ignoreSearch: true }))
    || (req.mode === "navigate" ? caches.match("./index.html") : Response.error())));
});
