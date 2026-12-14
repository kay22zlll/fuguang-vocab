// 離線快取：App 本體與字庫先用快取、背景更新；真人錄音（upload.wikimedia.org）聽過就存起來，下次離線也能播
const VERSION = "fg-v1"
const CORE = ["./", "index.html", "js/core.js", "js/ui.js", "manifest.webmanifest", "icons/icon-192.png",
  "audio/correct.mp3", "audio/wrong.mp3", "audio/finish.mp3", "audio/click.mp3"]
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(CORE)).then(() => self.skipWaiting()))
})
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION && k !== "fg-voice").map((k) => caches.delete(k)))).then(() => self.clients.claim()))
})
self.addEventListener("fetch", (e) => {
  const req = e.request
  if (req.method !== "GET") return
  const url = new URL(req.url)
  // 錄音：有快取就用快取；音訊的分段請求（Range）直接交給網路
  if (url.hostname === "upload.wikimedia.org") {
    if (req.headers.has("range")) return
    e.respondWith(caches.open("fg-voice").then(async (c) => {
      const hit = await c.match(req.url)
      if (hit) return hit
      const res = await fetch(req.url, { mode: "cors" })
      if (res.ok) c.put(req.url, res.clone())
      return res
    }))
    return
  }
  if (url.origin !== location.origin) return
  // 自家檔案：先回快取、同時背景更新（下次開啟就是新版）
  e.respondWith(caches.open(VERSION).then(async (c) => {
    const hit = await c.match(req, { ignoreSearch: true })
    const net = fetch(req).then((res) => (res.ok && c.put(req, res.clone()), res)).catch(() => hit)
    return hit || net
  }))
})
