/**
 * Curated research gap presets, query normalization, honest density framing,
 * and verified offline fallback snapshots for GapFinder.
 */

export const GOOGLE_SCHOLAR_NOTE =
  "Google Scholar has no official public bulk API; GapFinder uses OpenAlex instead and never scrapes Scholar.";

export const HONEST_COUNT_DISCLAIMER =
  "Counts reflect broad OpenAlex matches across titles, abstracts, and full text. A 0 or low count never guarantees novelty or fast acceptance—it may reflect wording differences, synonyms, or indexing limits.";

export const GAP_PRESETS = [
  {
    id: "tinyml-arrhythmia",
    label: "TinyML Arrhythmia",
    query: "tinyml arrhythmia edge",
    angle: "Ultra-low-power ECG inference directly on microcontroller wearables.",
    snapshot: {
      broadCount: 520,
      snapshotDate: "2026-12-17",
      papers: [
        {
          title: "VATML: Towards On Device Ventricular Arrhythmia Detection Using TinyML",
          year: 2024,
          url: "https://doi.org/10.1109/ises63344.2024.00012"
        },
        {
          title: "TinyML for Ubiquitous Edge AI",
          year: 2021,
          url: "https://arxiv.org/abs/2102.01255"
        },
        {
          title: "A Comprehensive Survey on TinyML",
          year: 2023,
          url: "https://doi.org/10.1109/access.2023.3294111"
        }
      ]
    }
  },
  {
    id: "pqc-iot",
    label: "Post-Quantum IoT",
    query: "post-quantum cryptography iot constrained",
    angle: "Memory- and energy-bounded lattice schemes on microcontroller nodes.",
    snapshot: {
      broadCount: 9579,
      snapshotDate: "2026-12-17",
      papers: [
        {
          title: "Analysis of the NTRU Post-Quantum Cryptographic Scheme in Constrained IoT Edge Devices",
          year: 2022,
          url: "https://doi.org/10.1109/jiot.2022.3162254"
        },
        {
          title: "Lattice-based post-quantum cryptography for memory-constrained IoT devices",
          year: 2025,
          url: "https://publications.rwth-aachen.de/record/1024815"
        },
        {
          title: "A Lightweight Post-Quantum Cryptographic Protocol for Resource-Constrained IoT Edge Devices",
          year: 2026,
          url: "https://ijaplett.com/index.php/journal/article/view/131"
        }
      ]
    }
  },
  {
    id: "fl-dp-health",
    label: "Private Health FL",
    query: "federated learning differential privacy healthcare",
    angle: "Balancing differential privacy utility budgets across heterogeneous clinics.",
    snapshot: {
      broadCount: 27643,
      snapshotDate: "2026-12-17",
      papers: [
        {
          title: "FedCCW: a privacy-preserving Byzantine-robust federated learning with local differential privacy for healthcare",
          year: 2025,
          url: "https://doi.org/10.1007/s10586-024-04894-6"
        },
        {
          title: "Multi-modal federated learning with differential privacy for privacy-preserving healthcare AI",
          year: 2026,
          url: "https://doi.org/10.1038/s41598-026-51804-4"
        },
        {
          title: "Splitting smarter: Differential privacy for secure healthcare federated learning",
          year: 2025,
          url: "https://doi.org/10.1038/s41598-025-27472-1"
        }
      ]
    }
  },
  {
    id: "soil-carbon-hyperspectral",
    label: "Soil Carbon RS",
    query: "soil carbon remote sensing hyperspectral",
    angle: "Cross-region calibration of orbital hyperspectral soil organic carbon models.",
    snapshot: {
      broadCount: 27780,
      snapshotDate: "2026-12-17",
      papers: [
        {
          title: "Soil organic carbon prediction by hyperspectral remote sensing and field vis-NIR spectroscopy: An Australian case study",
          year: 2008,
          url: "https://doi.org/10.1016/j.geoderma.2008.06.011"
        },
        {
          title: "Mapping soil organic carbon stock by hyperspectral and time-series multispectral remote sensing images in low-relief agricultural areas",
          year: 2021,
          url: "https://doi.org/10.1016/j.geoderma.2021.115118"
        },
        {
          title: "Hyperspectral remote sensing for soil organic carbon mapping",
          year: 2009,
          url: "https://hdl.handle.net/2078/121155"
        }
      ]
    }
  }
];

/**
 * Normalizes a free-text research query for consistent caching and display.
 * @param {string} raw
 * @returns {string}
 */
export function normalizeQuery(raw) {
  if (typeof raw !== "string") return "";
  return raw.trim().replace(/\s+/g, " ");
}

/**
 * Builds a deterministic lowercase cache key suffix for a query.
 * @param {string} query
 * @returns {string}
 */
export function getQueryCacheKey(query) {
  return normalizeQuery(query).toLowerCase();
}

/**
 * Classifies OpenAlex broad hit counts honestly without claiming novelty or
 * fast acceptance for low/zero counts.
 * @param {number | null | undefined} broadCount
 * @returns {{ band: string, tone: string, summary: string }}
 */
export function classifyDensity(broadCount) {
  if (typeof broadCount !== "number" || !Number.isFinite(broadCount)) {
    return {
      band: "Count unavailable",
      tone: "offline",
      summary: "No cached count is available offline for this custom query. Connect or choose a starter preset."
    };
  }

  if (broadCount === 0) {
    return {
      band: "0 query matches",
      tone: "sparse",
      summary:
        "0 indexed matches for this exact phrasing. That is NOT proof of novelty or fast acceptance—try broader synonyms or related terminology."
    };
  }

  if (broadCount < 250) {
    return {
      band: "Sparse / niche",
      tone: "niche",
      summary:
        "Few broad matches in OpenAlex. Verify alternate terms and neighboring subfields before treating this as an open gap."
    };
  }

  if (broadCount < 5000) {
    return {
      band: "Emerging intersection",
      tone: "emerging",
      summary:
        "Moderate literature footprint. Promising space for sharper constraints, standardized benchmarks, or negative-result checks."
    };
  }

  if (broadCount < 50000) {
    return {
      band: "Active field",
      tone: "active",
      summary:
        "Well-established intersection. Contributions typically hinge on tighter evaluation, domain transfer, or real-world constraints."
    };
  }

  return {
    band: "High-density field",
    tone: "crowded",
    summary:
      "Heavily published topic in OpenAlex. Add specific methods, populations, or failure modes to isolate an actionable sub-gap."
  };
}

/**
 * Returns an offline fallback payload when live OpenAlex access is unavailable.
 * Never fabricates counts for uncached custom queries.
 * @param {string} query
 * @returns {{
 *   query: string,
 *   broadCount: number | null,
 *   papers: Array<{ title: string, year: number | null, url: string }>,
 *   source: string,
 *   snapshotDate: string | null,
 *   offlineReason: string
 * }}
 */
export function getOfflineFallback(query) {
  const normalized = normalizeQuery(query);
  const key = getQueryCacheKey(normalized);

  const exactPreset = GAP_PRESETS.find((preset) => getQueryCacheKey(preset.query) === key);
  if (exactPreset) {
    return {
      query: exactPreset.query,
      broadCount: exactPreset.snapshot.broadCount,
      papers: exactPreset.snapshot.papers.map((paper) => ({ ...paper })),
      source: "offline-preset",
      snapshotDate: exactPreset.snapshot.snapshotDate,
      offlineReason: `Showing offline reference snapshot (${exactPreset.snapshot.snapshotDate}).`
    };
  }

  return {
    query: normalized,
    broadCount: null,
    papers: [],
    source: "offline-empty",
    snapshotDate: null,
    offlineReason:
      "Offline and no cached result exists for this query. Try one of the starter presets or reconnect to query OpenAlex."
  };
}

/**
 * Builds a deterministic, epistemically honest research gap brief locally
 * without requiring Gemini or network access.
 * @param {{
 *   query?: string,
 *   broadCount?: number | null,
 *   topWorks?: Array<{ title?: string, year?: number | null, url?: string }>,
 *   papers?: Array<{ title?: string, year?: number | null, url?: string }>,
 *   angle?: string
 * }} [input]
 * @returns {string}
 */
export function buildGapSummary(input = {}) {
  const query = normalizeQuery(input?.query || "");
  if (!query) {
    return "Enter a research topic or tap an orbiting node to generate an OpenAlex literature summary.";
  }

  const broadCount = typeof input?.broadCount === "number" && Number.isFinite(input.broadCount)
    ? input.broadCount
    : null;
  const works = Array.isArray(input?.topWorks)
    ? input.topWorks
    : Array.isArray(input?.papers)
      ? input.papers
      : [];
  const density = classifyDensity(broadCount);

  const preset = GAP_PRESETS.find(
    (item) => getQueryCacheKey(item.query) === getQueryCacheKey(query)
  );
  const angle = normalizeQuery(input?.angle || preset?.angle || "");

  const countText =
    broadCount === null
      ? `No cached OpenAlex count is available offline for "${query}".`
      : `OpenAlex lists ${broadCount.toLocaleString()} broad matches for "${query}" (${density.band.toLowerCase()}).`;

  const anchor = works[0]?.title
    ? `Top match: "${works[0].title}"${works[0].year ? ` (${works[0].year})` : ""}.`
    : "No linked papers are listed for this query yet.";

  const angleText = angle ? `Focus angle: ${angle}` : "";
  const caution =
    broadCount === 0
      ? "Zero hits can reflect phrasing or indexing limits—not fast acceptance or guaranteed novelty."
      : "Check synonyms, negative results, and venue coverage before scoping a contribution.";

  return [countText, angleText, anchor, caution].filter(Boolean).join(" ");
}
