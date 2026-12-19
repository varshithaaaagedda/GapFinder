import http from "node:http";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildGapSummary } from "./src/gaps.js";

const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_PORT = Number(process.env.PORT) || 5173;
const DEFAULT_HOST = process.env.HOST || "127.0.0.1";
const GEMINI_INTERACTIONS_URL = "https://generativelanguage.googleapis.com/v1/interactions";
const DEFAULT_GEMINI_MODEL = "gemini-4-hydrogen";
const MAX_BODY_BYTES = 32 * 1024;
const GEMINI_TIMEOUT_MS = 12000;

const STATIC_ROUTES = new Map([
  ["/", { file: "index.html", type: "text/html; charset=utf-8" }],
  ["/index.html", { file: "index.html", type: "text/html; charset=utf-8" }],
  ["/src/api.js", { file: "src/api.js", type: "text/javascript; charset=utf-8" }],
  ["/src/gaps.js", { file: "src/gaps.js", type: "text/javascript; charset=utf-8" }],
  ["/AGENTS.md", { file: "AGENTS.md", type: "text/markdown; charset=utf-8" }]
]);

function loadLocalEnv() {
  const envPath = path.join(ROOT_DIR, ".env");
  try {
    const raw = fs.readFileSync(envPath, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const cleaned = trimmed.startsWith("export ") ? trimmed.slice(7).trim() : trimmed;
      const eqIdx = cleaned.indexOf("=");
      if (eqIdx <= 0) continue;
      const key = cleaned.slice(0, eqIdx).trim();
      let val = cleaned.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (key && !(key in process.env)) {
        process.env[key] = val;
      }
    }
  } catch {
    // .env is optional; ignore when absent.
  }
}

loadLocalEnv();

function getGeminiApiKey() {
  const key = process.env.GEMINI_API_KEY || "";
  return typeof key === "string" ? key.trim() : "";
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(body);
}

async function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;

    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        const err = new Error("Payload too large");
        err.statusCode = 413;
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on("end", () => {
      try {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        const err = new Error("Invalid JSON body");
        err.statusCode = 400;
        reject(err);
      }
    });

    req.on("error", reject);
  });
}

function extractInteractionText(data) {
  const steps = Array.isArray(data?.steps) ? data.steps : [];
  const texts = [];

  for (let i = steps.length - 1; i >= 0; i -= 1) {
    const step = steps[i];
    if (step?.type !== "model_output") {
      if (texts.length > 0) break;
      continue;
    }
    const parts = Array.isArray(step.content) ? step.content : [];
    const stepText = parts
      .filter((part) => part?.type === "text" && typeof part.text === "string")
      .map((part) => part.text)
      .join("");
    if (stepText.trim()) {
      texts.unshift(stepText.trim());
    }
  }

  return texts.join("\n").trim();
}

function buildGeminiPrompt(payload) {
  const query = typeof payload?.query === "string" ? payload.query.trim().slice(0, 200) : "";
  const broadCount =
    typeof payload?.broadCount === "number" && Number.isFinite(payload.broadCount)
      ? payload.broadCount
      : null;
  const angle = typeof payload?.angle === "string" ? payload.angle.trim().slice(0, 240) : "";
  const rawWorks = Array.isArray(payload?.topWorks)
    ? payload.topWorks
    : Array.isArray(payload?.papers)
      ? payload.papers
      : [];

  const topWorksLines = rawWorks.slice(0, 5).map((work, index) => {
    const title = typeof work?.title === "string" ? work.title.trim().slice(0, 180) : "Untitled";
    const year = typeof work?.year === "number" ? work.year : "n.d.";
    return `${index + 1}. ${title} (${year})`;
  });

  return [
    `Query: ${query}`,
    `Broad OpenAlex count: ${broadCount === null ? "unavailable" : broadCount}`,
    angle ? `Gap angle: ${angle}` : null,
    topWorksLines.length > 0 ? `Top linked works:\n${topWorksLines.join("\n")}` : "Top linked works: none"
  ]
    .filter(Boolean)
    .join("\n");
}

async function handleBriefRequest(req, res) {
  let body;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    sendJson(res, err?.statusCode || 400, {
      ok: false,
      configured: Boolean(getGeminiApiKey()),
      source: "error",
      brief: null,
      reason: err?.message || "Invalid request payload"
    });
    return;
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    sendJson(res, 400, {
      ok: false,
      configured: Boolean(getGeminiApiKey()),
      source: "error",
      brief: null,
      reason: "JSON body must be an object"
    });
    return;
  }

  const query = typeof body?.query === "string" ? body.query.trim() : "";
  const fallbackBrief = buildGapSummary(body);
  const apiKey = getGeminiApiKey();

  if (!query) {
    sendJson(res, 200, {
      ok: true,
      configured: Boolean(apiKey),
      source: "fallback",
      brief: fallbackBrief,
      reason: "Query is empty; returned local buildGapSummary()."
    });
    return;
  }

  if (!apiKey) {
    sendJson(res, 200, {
      ok: true,
      configured: false,
      source: "fallback",
      brief: fallbackBrief,
      reason: "GEMINI_API_KEY is not configured; using local buildGapSummary()."
    });
    return;
  }

  const model = (process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL).trim() || DEFAULT_GEMINI_MODEL;
  const controller = new AbortController();
  const timerId = setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS);

  try {
    const response = await fetch(GEMINI_INTERACTIONS_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey
      },
      body: JSON.stringify({
        model,
        store: false,
        system_instruction:
          "Write a concise 2-3 sentence research gap brief using only the supplied OpenAlex count, angle, and top works. Never equate 0 or low matches with fast acceptance or guaranteed novelty, and remind the reader to verify synonyms and venue coverage.",
        input: buildGeminiPrompt(body)
      }),
      signal: controller.signal
    });

    if (!response.ok) {
      sendJson(res, 200, {
        ok: true,
        configured: true,
        source: "fallback",
        brief: fallbackBrief,
        reason: `Gemini proxy received HTTP ${response.status}; using local buildGapSummary().`
      });
      return;
    }

    const data = await response.json();
    const brief = extractInteractionText(data);
    if (!brief) {
      sendJson(res, 200, {
        ok: true,
        configured: true,
        source: "fallback",
        brief: fallbackBrief,
        reason: "Gemini returned no text output; using local buildGapSummary()."
      });
      return;
    }

    sendJson(res, 200, {
      ok: true,
      configured: true,
      source: "gemini",
      brief,
      model
    });
  } catch {
    sendJson(res, 200, {
      ok: true,
      configured: true,
      source: "fallback",
      brief: fallbackBrief,
      reason: "Gemini request failed or timed out; using local buildGapSummary()."
    });
  } finally {
    clearTimeout(timerId);
  }
}

export async function handleRequest(req, res) {
  const url = new URL(req.url || "/", "http://localhost");
  const pathname = url.pathname;

  if (req.method === "GET" && pathname === "/api/health") {
    sendJson(res, 200, {
      ok: true,
      geminiConfigured: Boolean(getGeminiApiKey()),
      model: (process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL).trim() || DEFAULT_GEMINI_MODEL
    });
    return;
  }

  if (req.method === "POST" && pathname === "/api/brief") {
    await handleBriefRequest(req, res);
    return;
  }

  if ((req.method === "GET" || req.method === "HEAD") && pathname === "/favicon.ico") {
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.method === "GET" || req.method === "HEAD") {
    const entry = STATIC_ROUTES.get(pathname);
    if (entry) {
      try {
        const content = await fsp.readFile(path.join(ROOT_DIR, entry.file));
        res.writeHead(200, { "Content-Type": entry.type });
        if (req.method === "HEAD") {
          res.end();
        } else {
          res.end(content);
        }
        return;
      } catch {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Not found");
        return;
      }
    }
  }

  res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
  res.end("Not found");
}

export function createAppServer() {
  return http.createServer((req, res) => {
    handleRequest(req, res).catch(() => {
      if (!res.headersSent) {
        sendJson(res, 500, { ok: false, brief: null, reason: "Internal server error" });
      }
    });
  });
}

const isEntrypoint =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isEntrypoint) {
  const server = createAppServer();
  server.listen(DEFAULT_PORT, DEFAULT_HOST, () => {
    console.log(`GapFinder server listening at http://${DEFAULT_HOST}:${DEFAULT_PORT}/`);
  });
}
