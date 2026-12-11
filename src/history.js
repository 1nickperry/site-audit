import { categoryScore } from "./scores.js";

export const HISTORY_KEY = "site-audit.history.v1";
export const RETENTION_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_ROWS_PER_CHECK = 25;

function now() {
  return Date.now();
}

function readRaw() {
  try {
    const parsed = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
    return Array.isArray(parsed) ? parsed.filter((e) => e && e.id && e.savedAt) : [];
  } catch {
    return [];
  }
}

/** Drop entries older than 90 days (based on when the run was saved). */
export function pruneExpired(entries, at = now()) {
  const cutoff = at - RETENTION_DAYS * DAY_MS;
  return entries.filter((e) => e.savedAt >= cutoff);
}

/**
 * Write entries. If the browser reports the storage quota is full, drop the
 * oldest entry and try again until it fits. Returns the entries that were kept.
 */
function writeEntries(entries) {
  let list = [...entries].sort((a, b) => b.savedAt - a.savedAt);
  while (true) {
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(list));
      return list;
    } catch (err) {
      if (!list.length) return list;
      list = list.slice(0, -1);
      if (!list.length) {
        try {
          localStorage.removeItem(HISTORY_KEY);
        } catch {
          /* storage unavailable */
        }
        return list;
      }
    }
  }
}

/** All saved runs, newest first. Prunes expired runs as a side effect. */
export function loadHistory() {
  const all = readRaw();
  const kept = pruneExpired(all);
  if (kept.length !== all.length) {
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(kept));
    } catch {
      /* ignore */
    }
  }
  return kept.sort((a, b) => b.savedAt - a.savedAt);
}

function compactResult(r) {
  const rows = Array.isArray(r.rows) ? r.rows : [];
  return {
    id: r.id,
    name: r.name,
    category: r.category,
    subcategory: r.subcategory,
    priority: r.priority,
    pass: Boolean(r.pass),
    count: rows.length,
    rows: r.pass
      ? []
      : rows.slice(0, MAX_ROWS_PER_CHECK).map((row) => ({
          url: row.url,
          cells: (row.cells || []).map((c) => String(c).slice(0, 120))
        }))
  };
}

export function buildEntry(job, at = Date.parse(job.finishedAt) || now()) {
  const results = (job.results || []).map(compactResult);
  const failed = results.filter((r) => !r.pass).length;
  return {
    id: job.id,
    savedAt: at,
    url: job.config?.url || "",
    startedAt: job.startedAt || null,
    finishedAt: job.finishedAt || null,
    crawledPages: job.crawledPages || 0,
    crawledUrls: job.crawledUrls || 0,
    scores: {
      overall: categoryScore(results, null),
      seo: categoryScore(results, "SEO"),
      speed: categoryScore(results, "speed"),
      security: categoryScore(results, "security")
    },
    issues: failed,
    checks: results.length,
    passed: results.length - failed,
    results
  };
}

/** Save (or update) a finished run. Safe to call repeatedly for the same job. */
export function recordRun(job) {
  try {
    if (!job?.id || job.status !== "done" || !job.results?.length) return null;
    const entry = buildEntry(job);
    const existing = readRaw().filter((e) => e.id !== entry.id);
    // Keep the original save time if this run was already recorded.
    const prior = readRaw().find((e) => e.id === entry.id);
    if (prior) entry.savedAt = prior.savedAt;
    writeEntries(pruneExpired([entry, ...existing]));
    return entry;
  } catch {
    return null;
  }
}

export function deleteRun(id) {
  writeEntries(readRaw().filter((e) => e.id !== id));
}

export function clearHistory() {
  try {
    localStorage.removeItem(HISTORY_KEY);
  } catch {
    /* ignore */
  }
}

export function normalizeUrl(url) {
  try {
    const u = new URL(url);
    const host = u.host.replace(/^www\./i, "").toLowerCase();
    return host + u.pathname.replace(/\/+$/, "");
  } catch {
    return String(url || "").trim().toLowerCase();
  }
}

/** The closest earlier run of the same URL, or null. */
export function previousRun(entry, entries) {
  const key = normalizeUrl(entry.url);
  return (
    entries
      .filter((e) => e.id !== entry.id && normalizeUrl(e.url) === key && e.savedAt < entry.savedAt)
      .sort((a, b) => b.savedAt - a.savedAt)[0] || null
  );
}

export function compareRuns(current, previous) {
  if (!previous) return null;
  const prevById = new Map(previous.results.map((r) => [r.id, r]));
  const newlyFailed = [];
  const fixed = [];
  const changed = [];
  for (const r of current.results) {
    const p = prevById.get(r.id);
    if (!p) continue;
    if (p.pass && !r.pass) newlyFailed.push(r);
    else if (!p.pass && r.pass) fixed.push(r);
    else if (!p.pass && !r.pass && p.count !== r.count) changed.push({ ...r, before: p.count });
  }
  const delta = (key) =>
    current.scores[key] == null || previous.scores[key] == null ? null : current.scores[key] - previous.scores[key];
  return {
    previous,
    deltas: {
      overall: delta("overall"),
      seo: delta("seo"),
      speed: delta("speed"),
      security: delta("security")
    },
    newlyFailed,
    fixed,
    changed
  };
}

export function dayKey(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
