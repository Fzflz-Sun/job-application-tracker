import {
  SCHEMA_VERSION,
  STORAGE_KEY,
  createDemoRecords,
} from "./constants.js";

export function generateId(prefix = "rec") {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID().slice(0, 12)}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function sortMilestones(milestones) {
  return [...milestones].sort((a, b) => {
    const da = `${a.date || "9999-99-99"} ${a.time || "23:59"}`;
    const db = `${b.date || "9999-99-99"} ${b.time || "23:59"}`;
    return da.localeCompare(db);
  });
}

export function normalizeMilestone(raw) {
  return {
    id: String(raw?.id || generateId("ms")),
    date: typeof raw?.date === "string" ? raw.date.trim() : "",
    time: typeof raw?.time === "string" ? raw.time.trim() : "",
    label: String(raw?.label || "").trim(),
    done: Boolean(raw?.done),
  };
}

export function normalizeRecord(raw) {
  const now = Date.now();
  const milestones = Array.isArray(raw?.milestones)
    ? sortMilestones(
        raw.milestones
          .map(normalizeMilestone)
          .filter((m) => m.label || m.date)
      )
    : [];

  return {
    id: String(raw?.id || generateId("job")),
    company: String(raw?.company || "").trim() || "未命名公司",
    role: String(raw?.role || "").trim(),
    link: String(raw?.link || "").trim(),
    deadline: typeof raw?.deadline === "string" ? raw.deadline.trim() : "",
    status: String(raw?.status || "待投递").trim() || "待投递",
    statusNote: String(raw?.statusNote || "").trim(),
    milestones,
    createdAt: Number(raw?.createdAt) || now,
    updatedAt: Number(raw?.updatedAt) || now,
  };
}

export function normalizeState(raw) {
  const records = Array.isArray(raw?.records)
    ? raw.records.map(normalizeRecord)
    : [];

  const tombstones = {};
  if (raw?.tombstones && typeof raw.tombstones === "object") {
    const cutoff = Date.now() - 45 * 24 * 60 * 60 * 1000;
    for (const [id, ts] of Object.entries(raw.tombstones)) {
      const n = Number(ts);
      if (Number.isFinite(n) && n > cutoff) {
        tombstones[id] = n;
      }
    }
  }

  return {
    version: SCHEMA_VERSION,
    isDemo: Boolean(raw?.isDemo),
    records,
    tombstones,
    updatedAt: Number(raw?.updatedAt) || Date.now(),
  };
}

export function loadLocalState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        version: SCHEMA_VERSION,
        isDemo: true,
        records: createDemoRecords(),
        tombstones: {},
        updatedAt: Date.now(),
      };
    }
    const parsed = JSON.parse(raw);
    return normalizeState(parsed);
  } catch {
    return {
      version: SCHEMA_VERSION,
      isDemo: true,
      records: createDemoRecords(),
      tombstones: {},
      updatedAt: Date.now(),
    };
  }
}

export function saveLocalState(state) {
  const normalized = normalizeState(state);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
  return normalized;
}

/**
 * Canonical serialization for equality comparison (excluding volatile wrapper updatedAt).
 */
export function stateContentSignature(state) {
  const recs = [...(state.records || [])]
    .sort((a, b) => a.id.localeCompare(b.id));
  const tombs = Object.keys(state.tombstones || {})
    .sort()
    .reduce((acc, k) => {
      acc[k] = state.tombstones[k];
      return acc;
    }, {});
  return JSON.stringify({ isDemo: Boolean(state.isDemo), records: recs, tombstones: tombs });
}

/**
 * Record-level Last-Write-Wins (LWW) + Tombstone merge for multi-device sync.
 * Prevents overwriting edits made concurrently on different devices.
 */
export function mergeStates(localRaw, remoteRaw) {
  const local = normalizeState(localRaw);
  const remote = normalizeState(remoteRaw);

  // If one side is untouched demo data and the other has real user data, take real data cleanly.
  if (local.isDemo && !remote.isDemo) {
    return {
      merged: { ...remote, isDemo: false },
      needsPush: false,
      changedLocal: stateContentSignature(local) !== stateContentSignature(remote),
    };
  }
  if (!local.isDemo && remote.isDemo) {
    return {
      merged: { ...local, isDemo: false },
      needsPush: true,
      changedLocal: false,
    };
  }

  const localMap = new Map(local.records.map((r) => [r.id, r]));
  const remoteMap = new Map(remote.records.map((r) => [r.id, r]));
  const allIds = new Set([
    ...localMap.keys(),
    ...remoteMap.keys(),
    ...Object.keys(local.tombstones),
    ...Object.keys(remote.tombstones),
  ]);

  const mergedRecords = [];
  const mergedTombstones = {};

  for (const id of allIds) {
    const lRec = localMap.get(id);
    const rRec = remoteMap.get(id);
    const lTomb = local.tombstones[id] || 0;
    const rTomb = remote.tombstones[id] || 0;
    const maxTomb = Math.max(lTomb, rTomb);

    let winner = null;
    if (lRec && rRec) {
      winner = lRec.updatedAt >= rRec.updatedAt ? lRec : rRec;
    } else {
      winner = lRec || rRec || null;
    }

    if (maxTomb > 0 && (!winner || maxTomb >= winner.updatedAt)) {
      mergedTombstones[id] = maxTomb;
    } else if (winner) {
      mergedRecords.push(winner);
    }
  }

  const merged = normalizeState({
    version: SCHEMA_VERSION,
    isDemo: local.isDemo && remote.isDemo,
    records: mergedRecords,
    tombstones: mergedTombstones,
    updatedAt: Math.max(local.updatedAt, remote.updatedAt, Date.now()),
  });

  const mergedSig = stateContentSignature(merged);
  return {
    merged,
    needsPush: mergedSig !== stateContentSignature(remote),
    changedLocal: mergedSig !== stateContentSignature(local),
  };
}

export function exportToJsonFile(state) {
  const payload = JSON.stringify(normalizeState(state), null, 2);
  const blob = new Blob([payload], { type: "application/json;charset=utf-8" });
  triggerDownload(blob, `offerflow-backup-${todayStamp()}.json`);
}

function escapeCsvCell(val) {
  const s = String(val ?? "");
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function exportToCsvFile(records) {
  const headers = [
    "公司名称",
    "投递岗位",
    "公司招聘截止日期",
    "当前进度",
    "进度备注",
    "关键时间节点",
    "官网链接",
  ];

  const rows = records.map((r) => {
    const msText = (r.milestones || [])
      .map((m) => {
        const dt = m.time ? `${m.date} ${m.time}` : m.date;
        const mark = m.done ? "[已完成]" : "[待进行]";
        return `${dt} ${m.label} ${mark}`.trim();
      })
      .join(" | ");

    return [
      r.company,
      r.role,
      r.deadline,
      r.status,
      r.statusNote,
      msText,
      r.link,
    ].map(escapeCsvCell).join(",");
  });

  // Prepend UTF-8 BOM so Excel opens Chinese text properly without garbling
  const csv = "\uFEFF" + [headers.join(","), ...rows].join("\r\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  triggerDownload(blob, `offerflow-jobs-${todayStamp()}.csv`);
}

export function parseImportedJson(text) {
  const parsed = JSON.parse(text);
  if (Array.isArray(parsed)) {
    return normalizeState({
      version: SCHEMA_VERSION,
      isDemo: false,
      records: parsed,
      tombstones: {},
      updatedAt: Date.now(),
    });
  }
  if (parsed && Array.isArray(parsed.records)) {
    return normalizeState({ ...parsed, isDemo: false });
  }
  throw new Error("无法识别的 JSON 格式，请确认是 OfferFlow 导出的备份文件。");
}

function todayStamp() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}${m}${day}`;
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
