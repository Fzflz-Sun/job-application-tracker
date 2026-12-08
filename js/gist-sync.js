import {
  GIST_DESCRIPTION,
  GIST_FILENAME,
  SCHEMA_VERSION,
  SYNC_CONFIG_KEY,
} from "./constants.js";
import { normalizeState } from "./storage.js";

const GITHUB_API = "https://api.github.com";

export function loadSyncConfig() {
  try {
    const raw = localStorage.getItem(SYNC_CONFIG_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.token || !parsed?.gistId) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveSyncConfig(config) {
  localStorage.setItem(SYNC_CONFIG_KEY, JSON.stringify(config));
}

export function clearSyncConfig() {
  localStorage.removeItem(SYNC_CONFIG_KEY);
}

function apiHeaders(token, withJsonBody = false) {
  const headers = {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${token}`,
  };
  if (withJsonBody) {
    headers["Content-Type"] = "application/json";
  }
  return headers;
}

async function githubRequest(path, token, { method = "GET", body = null } = {}) {
  const res = await fetch(`${GITHUB_API}${path}`, {
    method,
    cache: "no-store",
    headers: apiHeaders(token, body !== null),
    body: body !== null ? JSON.stringify(body) : undefined,
  });

  if (!res.ok) {
    let msg = `GitHub API 错误 (${res.status})`;
    try {
      const errJson = await res.json();
      if (errJson?.message) msg = errJson.message;
    } catch {
      // ignore json parse failure
    }
    if (res.status === 401) {
      throw new Error("Token 无效或已过期，请重新生成包含 gist 权限的 GitHub Token。");
    }
    if (res.status === 403) {
      throw new Error(`权限不足或触发频率限制（请确认 Token 勾选了 gist 权限）：${msg}`);
    }
    if (res.status === 404) {
      throw new Error("未找到指定的 Gist（请检查 Gist ID 是否正确，或留空自动识别）。");
    }
    throw new Error(msg);
  }

  return res.json();
}

async function readGistPayload(gist, token) {
  const files = gist?.files || {};
  const targetFile =
    files[GIST_FILENAME] ||
    Object.values(files).find((f) => f.filename?.endsWith(".json"));

  if (!targetFile) {
    return null;
  }

  let rawText = targetFile.content;
  if (targetFile.truncated && targetFile.raw_url) {
    const rawRes = await fetch(targetFile.raw_url, {
      cache: "no-store",
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!rawRes.ok) {
      throw new Error("读取完整 Gist 数据失败，请重试。");
    }
    rawText = await rawRes.text();
  }

  if (!rawText || !rawText.trim()) return null;
  const parsed = JSON.parse(rawText);
  return normalizeState(parsed);
}

async function pushStateToGist(gistId, token, state) {
  const cleanState = normalizeState({
    ...state,
    version: SCHEMA_VERSION,
  });
  return githubRequest(`/gists/${encodeURIComponent(gistId)}`, token, {
    method: "PATCH",
    body: {
      description: GIST_DESCRIPTION,
      files: {
        [GIST_FILENAME]: {
          content: JSON.stringify(cleanState, null, 2),
        },
      },
    },
  });
}

/**
 * Connect to GitHub using a Personal Access Token:
 * 1. Validate user identity via GET /user
 * 2. Use provided Gist ID, OR auto-discover existing OfferFlow secret Gist, OR create a new private Gist
 * 3. Merge local and remote states safely and push if needed
 */
export async function connectGitHubGist({ token, gistId = "" }, localState, mergeFn) {
  const cleanToken = (token || "").trim();
  const cleanGistId = (gistId || "").trim();
  if (!cleanToken) {
    throw new Error("请输入 GitHub Personal Access Token。");
  }

  // 1. Validate token & fetch user profile
  const user = await githubRequest("/user", cleanToken);

  let targetGist = null;
  let createdNew = false;

  if (cleanGistId) {
    targetGist = await githubRequest(`/gists/${encodeURIComponent(cleanGistId)}`, cleanToken);
  } else {
    // Auto-discover existing OfferFlow Gist
    const gists = await githubRequest("/gists?per_page=100", cleanToken);
    const existing = Array.isArray(gists)
      ? gists.find(
          (g) =>
            (g.files && Object.prototype.hasOwnProperty.call(g.files, GIST_FILENAME)) ||
            (typeof g.description === "string" && g.description.includes("[OfferFlow Sync]"))
        )
      : null;

    if (existing) {
      targetGist = await githubRequest(`/gists/${encodeURIComponent(existing.id)}`, cleanToken);
    }
  }

  let mergedState;
  if (!targetGist) {
    // First time setup: create a private (secret) Gist
    const initialState = normalizeState({
      ...localState,
      isDemo: false,
      updatedAt: Date.now(),
    });
    targetGist = await githubRequest("/gists", cleanToken, {
      method: "POST",
      body: {
        description: GIST_DESCRIPTION,
        public: false,
        files: {
          [GIST_FILENAME]: {
            content: JSON.stringify(initialState, null, 2),
          },
        },
      },
    });
    mergedState = initialState;
    createdNew = true;
  } else {
    const remoteState = await readGistPayload(targetGist, cleanToken);
    if (remoteState) {
      const { merged, needsPush } = mergeFn(localState, remoteState);
      mergedState = merged;
      if (needsPush) {
        await pushStateToGist(targetGist.id, cleanToken, mergedState);
      }
    } else {
      mergedState = normalizeState({ ...localState, isDemo: false, updatedAt: Date.now() });
      await pushStateToGist(targetGist.id, cleanToken, mergedState);
    }
  }

  const config = {
    token: cleanToken,
    gistId: targetGist.id,
    gistUrl: targetGist.html_url || `https://gist.github.com/${targetGist.id}`,
    username: user.login || user.name || "GitHub User",
    avatarUrl: user.avatar_url || "",
    autoSync: true,
    lastSyncAt: Date.now(),
  };

  return { config, mergedState, createdNew };
}

/**
 * Bidirectional sync: pull remote Gist -> per-record LWW merge -> push if local had newer changes.
 */
export async function syncWithGitHubGist(config, localState, mergeFn) {
  const gist = await githubRequest(`/gists/${encodeURIComponent(config.gistId)}`, config.token);
  const remoteState = await readGistPayload(gist, config.token);

  if (!remoteState) {
    const next = normalizeState({ ...localState, isDemo: false, updatedAt: Date.now() });
    await pushStateToGist(config.gistId, config.token, next);
    return { merged: next, changedLocal: false, pushed: true };
  }

  const { merged, needsPush, changedLocal } = mergeFn(localState, remoteState);
  if (needsPush) {
    await pushStateToGist(config.gistId, config.token, merged);
  }
  return { merged, changedLocal, pushed: needsPush };
}

// =========================================================
// Multi-Device One-Click Share Link (#sync=...)
// Stored strictly in URL hash fragment so it is never sent to any server.
// =========================================================
function toBase64Url(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(b64) {
  const padded = b64.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((b64.length + 3) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

export function buildShareSyncUrl(config) {
  const baseUrl = `${window.location.origin}${window.location.pathname}`;
  const payload = JSON.stringify({ t: config.token, g: config.gistId });
  return `${baseUrl}#sync=${toBase64Url(payload)}`;
}

export function extractSyncConfigFromHash() {
  const hash = window.location.hash || "";
  if (!hash.startsWith("#sync=")) return null;

  const encoded = hash.slice("#sync=".length).trim();
  // Immediately scrub sensitive hash from address bar & history
  try {
    window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
  } catch {
    // ignore in restricted contexts
  }

  try {
    const decoded = JSON.parse(fromBase64Url(encoded));
    if (decoded && typeof decoded.t === "string" && decoded.t.trim()) {
      return {
        token: decoded.t.trim(),
        gistId: typeof decoded.g === "string" ? decoded.g.trim() : "",
      };
    }
  } catch {
    return null;
  }
  return null;
}
