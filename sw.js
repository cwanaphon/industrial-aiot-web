/* Service worker of the installed app. It keeps ONE thing: the page shown when there is no internet.
 * Program files and plant data are never stored or answered from here, so nobody sees an old version or old values. */
const CACHE = "aiot-offline-2", PAGE = "offline.html";
self.addEventListener("install", (e) => e.waitUntil(caches.open(CACHE).then((c) => c.add(new Request(PAGE, { cache: "reload" }))).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((all) => Promise.all(all.filter((k) => k.startsWith("aiot-offline-") && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
  if (e.request.mode !== "navigate" || e.request.method !== "GET") return;      // everything else goes to the network untouched
  e.respondWith(fetch(e.request).catch(async () => (await caches.match(PAGE)) || Response.error()));
});
