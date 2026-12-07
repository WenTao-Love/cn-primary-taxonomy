/**
 * Service Worker for 小学教育知识图谱 PWA
 *
 * 离线缓存治理（借鉴 Workbox 的分层策略，自实现、无第三方依赖）：
 *   1. 版本戳：预缓存/运行时缓存名都带 `结构版本 + 构建戳`。构建戳由 build.mjs
 *      写入根目录 `sw-stamp.json`（读取失败回退 'dev'），因此每次构建自动换名，
 *      旧缓存在 activate 阶段被清理——不再出现「发版后永远看到旧页面」。
 *   2. 路由分而治之（对照 Workbox 的 runtimeCaching）：
 *      - 导航请求（document）：networkFirst，离线回退到已缓存外壳；
 *      - /data/*.json：staleWhileRevalidate + 过期/条数上限（默认 7 天 / 120 条）；
 *      - 带构建戳的本地 JS/CSS 与 vendor 资源：cacheFirst（资源名含 ?v= 戳，天然 Immutable）；
 *      - 其余请求：networkOnly，不写缓存，避免无限膨胀。
 *   3. 安装容错：逐个预缓存并记录失败项，单个文件缺失不再让整个 SW 安装失败。
 *   4. 运行时缓存每条记录带 `x-cnpt-cached-at` 响应头，pruneCache 按「过期 + LRU 溢出」清理。
 */

const CACHE_VERSION = '1.0.0';            // 结构版本：路由/序列化变更时手工 +1
const STAMP_URL = 'sw-stamp.json';
const OFFLINE_FALLBACK = '/docs/weekly-newsletter.html';

const RUNTIME_MAX_ENTRIES = 120;
const RUNTIME_MAX_AGE_MS = 7 * 24 * 3600 * 1000;   // 7 天
const PRECACHE_MAX_ENTRIES = 80;

// 需要预缓存的核心文件（外壳 + 基础数据）
const CORE_FILES = [
  '/',
  '/manifest.json',
  '/manifest.webmanifest',
  '/sw-stamp.json',
  '/docs/weekly-newsletter.html',
  '/docs/faq-search.html',
  '/docs/diagnostic-center.html',
  '/docs/exam-review.html',
  '/docs/manager-dashboard.html',
  '/data/topics.json',
  '/data/dependencies.json',
  '/data/learning-paths.json',
  '/data/diagnostic-questions.json',
  '/data/cache-parent-faq.json',
  '/data/cache-teacher-lessons.json',
  '/data/curriculum-standards.json',
  '/data/clusters.json',
  '/data/topics-enhanced-fields.json',
  '/data/topics-enhanced-fields-extra.json',
  '/scripts/diagnostic-engine.js'
];

// 周刊数据：体积大但更新频率低，同样纳入预缓存
const WEEKLY_FILES = [
  '/data/weekly-parent-001.json',
  '/data/weekly-parent-002.json',
  '/data/weekly-parent-003.json',
  '/data/weekly-parent-004.json',
  '/data/weekly-parent-005.json',
  '/data/weekly-parent-006.json',
  '/data/weekly-parent-007.json',
  '/data/weekly-parent-008.json',
  '/data/weekly-parent-009.json',
  '/data/weekly-parent-010.json',
  '/data/weekly-parent-011.json',
  '/data/weekly-parent-012.json',
  '/data/weekly-teacher-001.json',
  '/data/weekly-teacher-002.json',
  '/data/weekly-teacher-003.json',
  '/data/weekly-teacher-004.json',
  '/data/weekly-teacher-005.json',
  '/data/weekly-teacher-006.json',
  '/data/weekly-teacher-007.json',
  '/data/weekly-teacher-008.json',
  '/data/weekly-teacher-009.json',
  '/data/weekly-teacher-010.json',
  '/data/weekly-teacher-011.json',
  '/data/weekly-teacher-012.json'
];

const PRECACHE_URLS = [...CORE_FILES, ...WEEKLY_FILES];

/** 构建戳：决定缓存名，实现发版即失效 */
async function readBuildStamp() {
  try {
    const res = await fetch(STAMP_URL, { cache: 'no-cache' });
    if (res.ok) {
      const data = await res.json();
      if (data && typeof data.version === 'string' && data.version) return data.version;
    }
  } catch (e) {
    console.warn('[SW] 读取构建戳失败，回退 dev：', e);
  }
  return 'dev';
}

async function cacheName(kind, stamp) {
  return kind === 'precache'
    ? `cnpt-precache-${CACHE_VERSION}-${stamp}`
    : `cnpt-runtime-${CACHE_VERSION}-${stamp}`;
}

async function openCache(kind) {
  return caches.open(await cacheName(kind, await readBuildStamp()));
}

/** 写入运行时缓存并打上时间戳（供过期/LRU 清理使用） */
async function putWithTimestamp(cache, request, response) {
  const headers = new Headers(response.headers);
  headers.set('x-cnpt-cached-at', String(Date.now()));
  const stamped = new Response(response.clone().body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
  await cache.put(request, stamped);
}

/** 过期 + LRU 溢出清理，返回删除条数 */
async function pruneCache(cache, maxEntries, maxAgeMs) {
  const requests = await cache.keys();
  if (!requests.length) return 0;
  const now = Date.now();
  const rows = [];
  for (const req of requests) {
    const res = await cache.match(req, { ignoreSearch: true });
    const ts = res ? Number(res.headers.get('x-cnpt-cached-at')) || 0 : 0;
    rows.push({ req, ts: ts || now });   // 无时间戳视为刚写入
  }
  const expiredSet = new Set(rows.filter(r => now - r.ts > maxAgeMs).map(r => r.req));
  const alive = rows.filter(r => !expiredSet.has(r.req)).sort((a, b) => a.ts - b.ts);
  const overflow = Math.max(0, alive.length - maxEntries);
  const victims = [...expiredSet, ...alive.slice(0, overflow).map(r => r.req)];
  await Promise.all(victims.map(req => cache.delete(req)));
  return victims.length;
}

/** 路由判定 */
function isNavigation(request) {
  return request.mode === 'navigate' || request.destination === 'document';
}
function isDataJson(url) {
  return url.pathname.startsWith('/data/') && url.pathname.endsWith('.json');
}
function isImmutableAsset(url) {
  return /\/shared\/vendor\/[^/]+\.min\.js$/i.test(url.pathname) ||
    (/\.(js|css)$/i.test(url.pathname) && url.search.includes('v='));
}

// ---------- 安装 ----------
self.addEventListener('install', event => {
  console.log('[SW] Installing...');
  event.waitUntil((async () => {
    const stamp = await readBuildStamp();
    const cache = await caches.open(await cacheName('precache', stamp));
    const failures = [];
    // 逐个缓存：单文件失败不影响整体安装（旧实现用 addAll，一个 404 全盘皆输）
    for (const url of PRECACHE_URLS) {
      try {
        const res = await fetch(url, { cache: 'no-cache' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        await cache.put(url, res);
      } catch (e) {
        failures.push(`${url} (${e.message || e})`);
      }
    }
    if (failures.length) console.warn('[SW] 预缓存失败项:', failures);
    await pruneCache(cache, PRECACHE_MAX_ENTRIES, Infinity);
    return self.skipWaiting();
  })());
});

// ---------- 激活：清理旧版本缓存 ----------
self.addEventListener('activate', event => {
  console.log('[SW] Activating...');
  event.waitUntil((async () => {
    const stamp = await readBuildStamp();
    const keep = new Set([await cacheName('precache', stamp), await cacheName('runtime', stamp)]);
    const names = await caches.keys();
    let removed = 0;
    for (const name of names) {
      if (!keep.has(name)) {
        await caches.delete(name);
        removed++;
      }
    }
    const runtime = await caches.open(await cacheName('runtime', stamp));
    const pruned = await pruneCache(runtime, RUNTIME_MAX_ENTRIES, RUNTIME_MAX_AGE_MS);
    console.log(`[SW] 清理旧缓存 ${removed} 个，过期条目 ${pruned} 条`);
    return self.clients.claim();
  })());
});

// ---------- 获取：按路由选择策略 ----------
self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;   // 只代理同源

  // 1) 导航：networkFirst，离线回退外壳
  if (isNavigation(request)) {
    event.respondWith((async () => {
      try {
        const res = await fetch(request);
        if (res.ok) {
          const cache = await openCache('runtime');
          await putWithTimestamp(cache, request, res.clone());
          return res;
        }
        throw new Error(`HTTP ${res.status}`);
      } catch (e) {
        const cache = await openCache('runtime');
        const hit = await cache.match(request) || await caches.match(request) ||
          await caches.match(OFFLINE_FALLBACK);
        if (hit) return hit;
        throw e;
      }
    })());
    return;
  }

  // 2) 数据 JSON：staleWhileRevalidate + 过期上限
  if (isDataJson(url)) {
    event.respondWith((async () => {
      const cache = await openCache('runtime');
      const hit = await cache.match(request);
      if (hit) {
        // 后台刷新，下次命中即为新数据
        fetch(request).then(async res => {
          if (res.ok) await putWithTimestamp(cache, request, res.clone());
          await pruneCache(cache, RUNTIME_MAX_ENTRIES, RUNTIME_MAX_AGE_MS);
        }).catch(() => {});
        return hit;
      }
      const res = await fetch(request);
      if (res.ok) await putWithTimestamp(cache, request, res.clone());
      await pruneCache(cache, RUNTIME_MAX_ENTRIES, RUNTIME_MAX_AGE_MS);
      return res;
    })());
    return;
  }

  // 3) 带版本戳的静态资源：cacheFirst（不可变）
  if (isImmutableAsset(url)) {
    event.respondWith((async () => {
      const cache = await openCache('runtime');
      const hit = await cache.match(request);
      if (hit) return hit;
      const res = await fetch(request);
      if (res.ok) await putWithTimestamp(cache, request, res.clone());
      return res;
    })());
    return;
  }

  // 4) 其余：不缓存，避免运行时缓存无限膨胀
});

// ---------- 消息 ----------
self.addEventListener('message', event => {
  const type = event.data && event.data.type;
  if (type === 'SKIP_WAITING') {
    self.skipWaiting();
  } else if (type === 'CLEAR_CACHE') {
    event.waitUntil(caches.keys().then(names =>
      Promise.all(names.filter(n => n.startsWith('cnpt-')).map(n => caches.delete(n)))));
  } else if (type === 'GET_VERSION') {
    readBuildStamp().then(stamp => {
      if (event.source) event.source.postMessage({ type: 'VERSION', version: CACHE_VERSION, stamp });
    });
  }
});
