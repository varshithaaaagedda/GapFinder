import {
  normalizeQuery,
  getQueryCacheKey,
  getOfflineFallback,
  buildGapSummary
} from "./gaps.js";

const OPENALEX_WORKS_URL = "https://api.openalex.org/works";
const CACHE_PREFIX = "gapfinder:v1:query:";
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const DEFAULT_PER_PAGE = 5;
const REQUEST_TIMEOUT_MS = 9000;

const SELECT_FIELDS = [
  "id",
  "title",
  "publication_year",
  "doi",
  "primary_location",
  "open_access",
  "cited_by_count"
].join(",");

function getStorage() {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function sanitizeHttpUrl(candidate) {
  if (typeof candidate !== "string") return "";
  const trimmed = candidate.trim();
  if (trimmed.startsWith("https://") || trimmed.startsWith("http://")) {
    return trimmed;
  }
  if (trimmed.startsWith("10.")) {
    return `https://doi.org/${trimmed}`;
  }
  return "";
}

function resolveWorkUrl(work) {
  const candidates = [
    work?.primary_location?.landing_page_url,
    work?.doi,
    work?.open_access?.oa_url,
    work?.primary_location?.pdf_url,
    work?.id
  ];

  for (const candidate of candidates) {
    const valid = sanitizeHttpUrl(candidate);
    if (valid) return valid;
  }
  return "";
}

function decodeBasicEntities(text) {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ");
}

/**
 * Normalizes a single OpenAlex work record into { title, year, url, citations, venue }.
 * @param {Record<string, any>} work
 */
export function normalizeWork(work) {
  const rawTitle =
    typeof work?.title === "string"
      ? decodeBasicEntities(work.title.replace(/<[^>]+>/g, " "))
          .replace(/\s+/g, " ")
          .trim()
      : "";
  const year = typeof work?.publication_year === "number" ? work.publication_year : null;
  const url = resolveWorkUrl(work);
  const citations = typeof work?.cited_by_count === "number" ? work.cited_by_count : null;
  const venue =
    typeof work?.primary_location?.source?.display_name === "string"
      ? work.primary_location.source.display_name.trim()
      : null;

  return {
    title: rawTitle || "Untitled work",
    year,
    url,
    citations,
    venue
  };
}

function readCachedEntry(queryKey) {
  const storage = getStorage();
  if (!storage || !queryKey) return null;

  try {
    const raw = storage.getItem(`${CACHE_PREFIX}${queryKey}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed?.topWorks)
      ? parsed.topWorks
      : Array.isArray(parsed?.papers)
        ? parsed.papers
        : null;
    if (!parsed || typeof parsed !== "object" || !list) {
      return null;
    }
    const ageMs = Date.now() - Number(parsed.cachedAt || 0);
    return {
      ...parsed,
      topWorks: list,
      papers: list,
      isFresh: Number.isFinite(ageMs) && ageMs >= 0 && ageMs < CACHE_TTL_MS
    };
  } catch {
    return null;
  }
}

function writeCachedEntry(queryKey, payload) {
  const storage = getStorage();
  if (!storage || !queryKey) return;

  try {
    storage.setItem(`${CACHE_PREFIX}${queryKey}`, JSON.stringify(payload));
  } catch {
    // Ignore storage quota or private-browsing errors gracefully.
  }
}

function buildOpenAlexUrl(query, perPage) {
  const params = new URLSearchParams({
    search: query,
    "per-page": String(perPage),
    select: SELECT_FIELDS
  });
  return `${OPENALEX_WORKS_URL}?${params.toString()}`;
}

function fallbackResponse(query, cached, reason) {
  if (cached) {
    const works = cached.topWorks || cached.papers || [];
    return {
      query: cached.query || query,
      broadCount: typeof cached.broadCount === "number" ? cached.broadCount : null,
      topWorks: works,
      papers: works,
      source: "cache-offline",
      cachedAt: cached.cachedAt || null,
      stale: !cached.isFresh,
      notice: reason
    };
  }

  const presetFallback = getOfflineFallback(query);
  const works = presetFallback.papers || [];
  return {
    query: presetFallback.query,
    broadCount: presetFallback.broadCount,
    topWorks: works,
    papers: works,
    source: presetFallback.source,
    cachedAt: null,
    stale: true,
    notice: presetFallback.offlineReason || reason
  };
}

/**
 * Queries OpenAlex for broad counts and top linked papers with localStorage
 * caching and graceful offline fallbacks.
 * @param {string} rawQuery
 * @param {{ perPage?: number, forceRefresh?: boolean }} [options]
 */
export async function searchOpenAlexGaps(rawQuery, options = {}) {
  const query = normalizeQuery(rawQuery);
  if (!query) {
    return {
      query: "",
      broadCount: null,
      topWorks: [],
      papers: [],
      source: "empty",
      cachedAt: null,
      stale: false,
      notice: "Enter a topic or pick a starter preset to inspect OpenAlex coverage."
    };
  }

  const perPage = Number.isInteger(options.perPage) && options.perPage > 0 ? options.perPage : DEFAULT_PER_PAGE;
  const forceRefresh = options.forceRefresh === true;
  const queryKey = getQueryCacheKey(query);
  const cached = readCachedEntry(queryKey);

  if (!forceRefresh && cached && cached.isFresh) {
    const works = cached.topWorks || cached.papers || [];
    return {
      query: cached.query || query,
      broadCount: cached.broadCount,
      topWorks: works,
      papers: works,
      source: "cache",
      cachedAt: cached.cachedAt,
      stale: false,
      notice: "Loaded from localStorage cache."
    };
  }

  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return fallbackResponse(query, cached, "Browser is offline; showing local fallback.");
  }

  const controller = new AbortController();
  const timerId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(buildOpenAlexUrl(query, perPage), {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: controller.signal
    });

    if (!response.ok) {
      const reason =
        response.status === 429
          ? "OpenAlex daily shared limit reached; showing fallback data."
          : `OpenAlex returned HTTP ${response.status}; showing fallback data.`;
      return fallbackResponse(query, cached, reason);
    }

    const data = await response.json();
    const broadCount = typeof data?.meta?.count === "number" ? data.meta.count : 0;
    const rawResults = Array.isArray(data?.results) ? data.results : [];
    const works = rawResults.map(normalizeWork).filter((paper) => paper.url.length > 0);

    const entry = {
      query,
      broadCount,
      topWorks: works,
      papers: works,
      cachedAt: Date.now()
    };

    writeCachedEntry(queryKey, entry);

    return {
      ...entry,
      source: "live",
      stale: false,
      notice: null
    };
  } catch (err) {
    const isAbort = err && err.name === "AbortError";
    const reason = isAbort
      ? "OpenAlex request timed out; showing local fallback."
      : "Network unavailable; showing local fallback.";
    return fallbackResponse(query, cached, reason);
  } finally {
    clearTimeout(timerId);
  }
}

/**
 * Clears all GapFinder query entries stored in localStorage.
 */
export function clearLocalCache() {
  const storage = getStorage();
  if (!storage) return 0;

  let removed = 0;
  try {
    const keysToRemove = [];
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (key && key.startsWith(CACHE_PREFIX)) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      storage.removeItem(key);
      removed += 1;
    }
  } catch {
    return removed;
  }
  return removed;
}

/**
 * Generates an optional research gap brief via the local backend proxy
 * (/api/brief) and falls back cleanly to buildGapSummary() when offline,
 * unconfigured, or unreachable. Never stores or exposes API keys in the client.
 * @param {{
 *   query?: string,
 *   broadCount?: number | null,
 *   topWorks?: Array<{ title?: string, year?: number | null, url?: string }>,
 *   papers?: Array<{ title?: string, year?: number | null, url?: string }>,
 *   angle?: string
 * }} gapData
 * @param {{ endpoint?: string | null, timeoutMs?: number }} [options]
 */
export async function generateGapBrief(gapData = {}, options = {}) {
  const query = normalizeQuery(gapData?.query || "");
  const broadCount =
    typeof gapData?.broadCount === "number" && Number.isFinite(gapData.broadCount)
      ? gapData.broadCount
      : null;
  const topWorks = Array.isArray(gapData?.topWorks)
    ? gapData.topWorks
    : Array.isArray(gapData?.papers)
      ? gapData.papers
      : [];
  const angle = typeof gapData?.angle === "string" ? gapData.angle.trim() : "";

  const fallbackBrief = buildGapSummary({
    query,
    broadCount,
    topWorks,
    angle
  });

  const endpoint = options.endpoint === undefined ? "/api/brief" : options.endpoint;
  const isFileProtocol =
    typeof window !== "undefined" && window.location && window.location.protocol === "file:";

  if (!query || !endpoint || isFileProtocol) {
    return {
      brief: fallbackBrief,
      source: "fallback",
      configured: false,
      notice: "Showing local buildGapSummary()."
    };
  }

  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return {
      brief: fallbackBrief,
      source: "fallback",
      configured: false,
      notice: "Offline mode: showing local buildGapSummary()."
    };
  }

  const timeoutMs =
    Number.isInteger(options.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : 12000;
  const controller = new AbortController();
  const timerId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        query,
        broadCount,
        angle,
        topWorks: topWorks.slice(0, 5).map((work) => ({
          title: work?.title || "Untitled work",
          year: typeof work?.year === "number" ? work.year : null,
          url: work?.url || ""
        }))
      }),
      signal: controller.signal
    });

    if (!response.ok) {
      return {
        brief: fallbackBrief,
        source: "fallback",
        configured: false,
        notice: "Brief proxy not available; showing local buildGapSummary()."
      };
    }

    const data = await response.json();
    if (data?.ok === true && typeof data?.brief === "string" && data.brief.trim()) {
      const source = data?.source === "gemini" ? "gemini" : "fallback";
      return {
        brief: data.brief.trim(),
        source,
        configured: Boolean(data?.configured),
        model: data.model || null,
        notice: source === "gemini" ? null : data.reason || "Using local buildGapSummary()."
      };
    }

    return {
      brief: fallbackBrief,
      source: "fallback",
      configured: Boolean(data?.configured),
      notice: data?.reason || "Using local buildGapSummary()."
    };
  } catch {
    return {
      brief: fallbackBrief,
      source: "fallback",
      configured: false,
      notice: "Brief proxy unreachable; showing local buildGapSummary()."
    };
  } finally {
    clearTimeout(timerId);
  }
}
