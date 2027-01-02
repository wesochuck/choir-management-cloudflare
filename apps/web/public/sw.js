const SHELL_CACHE_NAME = /* __SHELL_CACHE_NAME__ */ "choir-shell-v1";
const PRECACHE_MANIFEST = /* __PRECACHE_MANIFEST__ */ [];

function isHtmlResponse(response) {
  const contentType = response.headers.get("content-type") || "";
  return contentType.toLowerCase().includes("text/html");
}

function isDocumentPath(url) {
  return url === "/" || url === "/index.html";
}

async function precacheAsset(cache, url) {
  try {
    const request = isDocumentPath(url) ? new Request(url, { cache: "no-cache" }) : url;
    const response = await fetch(request);
    if (!response.ok || isDocumentPath(url) !== isHtmlResponse(response)) {
      throw new Error("Invalid shell response for " + url);
    }
    const responseToStore = response.redirected
      ? new Response(response.body, {
          headers: response.headers,
          status: response.status,
          statusText: response.statusText,
        })
      : response;
    await cache.put(url, responseToStore);
  } catch (err) {
    if (isDocumentPath(url) || url.startsWith("/assets/")) throw err;
    console.warn("SW precache skipped:", url, err);
  }
}

async function handleNavigationRequest(request) {
  try {
    // Only installation can pair an offline document with its required chunks.
    // A navigation may already be serving the next build during an update.
    return await fetch(request);
  } catch {
    const cache = await caches.open(SHELL_CACHE_NAME);
    const cachedResponse = (await cache.match("/")) || (await cache.match("/index.html"));
    if (cachedResponse) {
      return cachedResponse;
    }
    return new Response(
      "<!doctype html><html><body><p>You are currently offline.</p></body></html>",
      {
        headers: { "Content-Type": "text/html; charset=utf-8" },
        status: 503,
        statusText: "Offline",
      },
    );
  }
}

async function handleStaticAssetRequest(request, pathname) {
  const cache = await caches.open(SHELL_CACHE_NAME);
  const cached = (await cache.match(request)) || (await cache.match(pathname));
  if (cached && !isHtmlResponse(cached)) {
    return cached;
  }
  try {
    const networkResponse = await fetch(request);
    if (isHtmlResponse(networkResponse)) {
      return new Response(null, { status: 404, statusText: "Asset Not Found" });
    }
    if (networkResponse.status === 200) {
      void cache.put(request, networkResponse.clone());
    }
    return networkResponse;
  } catch {
    return new Response(null, { status: 404 });
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE_NAME)
      .then(async (cache) => {
        if (PRECACHE_MANIFEST.length > 0) {
          await Promise.all(PRECACHE_MANIFEST.map((url) => precacheAsset(cache, url)));
        }
      })
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((cacheNames) =>
        Promise.all(
          cacheNames.map((cacheName) => {
            if (cacheName.startsWith("choir-shell-") && cacheName !== SHELL_CACHE_NAME) {
              return caches.delete(cacheName);
            }
            return undefined;
          }),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") {
    return;
  }

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) {
    return;
  }

  // Never intercept /sw.js itself so updates are always retrieved directly from network.
  if (url.pathname === "/sw.js") {
    return;
  }

  // Do not intercept any API requests. Operational data and offline metadata are handled
  // explicitly via IndexedDB in the client application.
  if (url.pathname.startsWith("/api/")) {
    return;
  }

  // 1. Navigation requests: Network-first, fallback to cached document (/index.html).
  // Never cache URLs with search query parameters (e.g. ?token=...) to avoid unbounded
  // cache growth and prevent persisting sensitive signed tokens into Cache Storage keys.
  if (request.mode === "navigate") {
    event.respondWith(handleNavigationRequest(request));
    return;
  }

  // 2. Static application assets: Cache-first with network fallback.
  const isStaticAsset =
    url.pathname.startsWith("/assets/") ||
    url.pathname.endsWith(".js") ||
    url.pathname.endsWith(".css") ||
    url.pathname.endsWith(".svg") ||
    url.pathname.endsWith(".png") ||
    url.pathname.endsWith(".ico") ||
    url.pathname.endsWith(".woff2");

  if (isStaticAsset) {
    event.respondWith(handleStaticAssetRequest(request, url.pathname));
    return;
  }
});
