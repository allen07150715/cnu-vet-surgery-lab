/* 휴대폰 앱(홈 화면에 설치)용: 항상 인터넷에서 새로 받고, 인터넷이 안 되면 마지막으로 받은 화면을 보여 준다.
   공유 저장소(Google)로 가는 요청은 건드리지 않는다 */
const CACHE = "lab-app-v3";
/* assets/shared.js 의 SHARED_API_URL 과 같아야 한다 (휴대폰 알림 내용을 받아 오는 곳) */
const API = "https://script.google.com/macros/s/AKfycbz6yXbzI6nrkS62pKDpILiw3Rgl3nEp6t_JWGjPIEnBuw2sNy4a-UwQIRC73cqQR0k_7A/exec";
const CORE = ["./", "./index.html", "./graduation.html", "./papers.html", "./preop.html", "./checkout.html", "./cadaver.html",
  "./cadaver-summary.html", "./gaedang.html", "./todang.html", "./ward.html", "./oxygen.html", "./cases.html", "./evaluation.html",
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
  /* 페이지(HTML)는 휴대폰에 남은 예전 것을 쓰지 않고 항상 서버에 새로 확인한다
     (예전 페이지와 새 스크립트가 섞여 화면이 비는 일을 막는다) */
  const fresh = req.mode === "navigate"
    ? fetch(req.url, { cache: "no-cache", credentials: "same-origin" }).then((r) => (r.redirected ? fetch(req) : r))
    : fetch(req);
  e.respondWith(fresh.then((res) => {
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

/* 휴대폰 알림: 서버가 빈 신호를 보내면, 이 기기 몫의 알림 내용을 받아 와서 띄운다 */
self.addEventListener("push", (e) => {
  e.waitUntil((async () => {
    let m = null;
    try {
      const sub = await self.registration.pushManager.getSubscription();
      if (sub) {
        const r = await fetch(API, { method: "POST", body: JSON.stringify({ op: "pushMsg", endpoint: sub.endpoint }) });
        m = (await r.json()).msg;
      }
    } catch (err) {}
    m = m || { t: "외과 연구실", b: "새 알림이 있습니다. 눌러서 확인하세요.", u: "index.html" };
    await self.registration.showNotification(m.t, {
      body: m.b, icon: "assets/icons/icon-192.png", badge: "assets/icons/icon-192.png",
      data: { url: m.u || "index.html" }, tag: m.u || "lab", renotify: true,
    });
  })());
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || "index.html", self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((cs) => {
    const c = cs.find((x) => x.url.startsWith(self.registration.scope) && "navigate" in x);
    return c ? c.navigate(url).then((w) => (w || c).focus()).catch(() => self.clients.openWindow(url)) : self.clients.openWindow(url);
  }));
});
