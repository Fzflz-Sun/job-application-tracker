import {
  AVATAR_COLORS,
  MILESTONE_PRESETS,
  STATUS_PRESETS,
  THEME_KEY,
  getStatusMeta,
  offsetDateStr,
} from "./constants.js";
import {
  exportToCsvFile,
  exportToJsonFile,
  generateId,
  loadLocalState,
  mergeStates,
  normalizeRecord,
  parseImportedJson,
  saveLocalState,
  sortMilestones,
} from "./storage.js";
import {
  buildShareSyncUrl,
  clearSyncConfig,
  connectGitHubGist,
  extractSyncConfigFromHash,
  loadSyncConfig,
  saveSyncConfig,
  syncWithGitHubGist,
} from "./gist-sync.js";
import { renderQrSvg } from "./qr.js";

// =========================================================
// Application State
// =========================================================
let appState = loadLocalState();
let syncConfig = loadSyncConfig();
let undoStack = [];

let activeFilter = "all";
let searchQuery = "";
let sortBy = "deadline-asc";

let syncInFlight = false;
let autoSyncTimer = null;
let lastAutoPullTs = 0;
let pendingHashConfig = null;

// Popover editing context
let statusPopoverCtx = null; // { recordId }
let milestonePopoverCtx = null; // { recordId, milestoneId }

// =========================================================
// DOM Elements
// =========================================================
const els = {
  syncStatusBtn: document.getElementById("syncStatusBtn"),
  syncStatusText: document.getElementById("syncStatusText"),
  undoBtn: document.getElementById("undoBtn"),
  dataMenuBtn: document.getElementById("dataMenuBtn"),
  themeToggleBtn: document.getElementById("themeToggleBtn"),
  addCompanyBtn: document.getElementById("addCompanyBtn"),

  demoBanner: document.getElementById("demoBanner"),
  openSyncFromBannerBtn: document.getElementById("openSyncFromBannerBtn"),
  clearDemoBtn: document.getElementById("clearDemoBtn"),
  dismissDemoBtn: document.getElementById("dismissDemoBtn"),

  statTotal: document.getElementById("statTotal"),
  statActive: document.getElementById("statActive"),
  statUrgent: document.getElementById("statUrgent"),
  statOffer: document.getElementById("statOffer"),

  searchInput: document.getElementById("searchInput"),
  sortSelect: document.getElementById("sortSelect"),
  filterPills: document.getElementById("filterPills"),
  resultCountText: document.getElementById("resultCountText"),

  tableBody: document.getElementById("tableBody"),
  mobileCards: document.getElementById("mobileCards"),
  emptyState: document.getElementById("emptyState"),
  emptyTitle: document.getElementById("emptyTitle"),
  emptyDesc: document.getElementById("emptyDesc"),
  emptyAddBtn: document.getElementById("emptyAddBtn"),
  emptyResetFilterBtn: document.getElementById("emptyResetFilterBtn"),
  lastSyncFooter: document.getElementById("lastSyncFooter"),

  // Company modal
  companyModal: document.getElementById("companyModal"),
  companyModalTitle: document.getElementById("companyModalTitle"),
  companyForm: document.getElementById("companyForm"),
  editRecordId: document.getElementById("editRecordId"),
  fieldCompany: document.getElementById("fieldCompany"),
  fieldRole: document.getElementById("fieldRole"),
  fieldLink: document.getElementById("fieldLink"),
  fieldDeadline: document.getElementById("fieldDeadline"),
  fieldStatus: document.getElementById("fieldStatus"),
  fieldStatusNote: document.getElementById("fieldStatusNote"),
  statusPresetsList: document.getElementById("statusPresetsList"),
  modalAddMilestoneBtn: document.getElementById("modalAddMilestoneBtn"),
  modalMilestonesList: document.getElementById("modalMilestonesList"),

  // Sync modal
  syncModal: document.getElementById("syncModal"),
  syncConnectedPanel: document.getElementById("syncConnectedPanel"),
  syncSetupPanel: document.getElementById("syncSetupPanel"),
  syncAvatar: document.getElementById("syncAvatar"),
  syncUsername: document.getElementById("syncUsername"),
  syncMetaText: document.getElementById("syncMetaText"),
  syncNowBtn: document.getElementById("syncNowBtn"),
  openGistLink: document.getElementById("openGistLink"),
  syncQrContainer: document.getElementById("syncQrContainer"),
  syncShareUrlInput: document.getElementById("syncShareUrlInput"),
  toggleShareUrlBtn: document.getElementById("toggleShareUrlBtn"),
  copyShareUrlBtn: document.getElementById("copyShareUrlBtn"),
  autoSyncCheckbox: document.getElementById("autoSyncCheckbox"),
  disconnectSyncBtn: document.getElementById("disconnectSyncBtn"),
  syncConnectForm: document.getElementById("syncConnectForm"),
  syncTokenInput: document.getElementById("syncTokenInput"),
  syncGistIdInput: document.getElementById("syncGistIdInput"),
  syncFormError: document.getElementById("syncFormError"),
  connectSyncSubmitBtn: document.getElementById("connectSyncSubmitBtn"),

  // Data modal
  dataModal: document.getElementById("dataModal"),
  exportJsonBtn: document.getElementById("exportJsonBtn"),
  exportCsvBtn: document.getElementById("exportCsvBtn"),
  importJsonInput: document.getElementById("importJsonInput"),

  // Incoming sync link modal
  importConfigModal: document.getElementById("importConfigModal"),
  cancelImportConfigBtn: document.getElementById("cancelImportConfigBtn"),
  confirmImportConfigBtn: document.getElementById("confirmImportConfigBtn"),

  // Floating popovers
  statusPopover: document.getElementById("statusPopover"),
  statusPopoverOptions: document.getElementById("statusPopoverOptions"),
  statusCustomInput: document.getElementById("statusCustomInput"),
  statusCustomSaveBtn: document.getElementById("statusCustomSaveBtn"),
  statusNoteInput: document.getElementById("statusNoteInput"),

  milestonePopover: document.getElementById("milestonePopover"),
  milestonePopoverTitle: document.getElementById("milestonePopoverTitle"),
  milestonePopoverClose: document.getElementById("milestonePopoverClose"),
  milestoneQuickChips: document.getElementById("milestoneQuickChips"),
  milestoneInlineForm: document.getElementById("milestoneInlineForm"),
  msDateInput: document.getElementById("msDateInput"),
  msTimeInput: document.getElementById("msTimeInput"),
  msLabelInput: document.getElementById("msLabelInput"),
  msDoneInput: document.getElementById("msDoneInput"),
  msDeleteBtn: document.getElementById("msDeleteBtn"),

  toastContainer: document.getElementById("toastContainer"),
};

// =========================================================
// Initialization
// =========================================================
function init() {
  initTheme();
  populateStaticDatalists();
  bindEvents();
  renderAll();
  updateSyncUiStatus();

  // Check for incoming #sync=... link from QR code / another device
  const incoming = extractSyncConfigFromHash();
  if (incoming) {
    pendingHashConfig = incoming;
    openModal("importConfigModal");
  } else if (syncConfig?.token && syncConfig?.gistId && syncConfig.autoSync !== false) {
    runCloudSync({ silent: true });
  }
}

function initTheme() {
  const saved = localStorage.getItem(THEME_KEY);
  const prefersDark = window.matchMedia?.("(prefers-color-scheme: dark)").matches;
  const theme = saved || (prefersDark ? "dark" : "light");
  document.documentElement.setAttribute("data-theme", theme);
}

function toggleTheme() {
  const current = document.documentElement.getAttribute("data-theme") || "light";
  const next = current === "dark" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", next);
  localStorage.setItem(THEME_KEY, next);
}

function populateStaticDatalists() {
  els.statusPresetsList.innerHTML = STATUS_PRESETS.map(
    (s) => `<option value="${escapeHtml(s.label)}"></option>`
  ).join("");

  els.milestoneQuickChips.innerHTML = MILESTONE_PRESETS.map(
    (label) => `<button type="button" class="mini-chip-btn" data-ms-preset="${escapeHtml(label)}">${escapeHtml(label)}</button>`
  ).join("");
}

// =========================================================
// Date & Business Helpers
// =========================================================
function getDaysDiffFromToday(dateStr) {
  if (!dateStr) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return null;
  const target = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  target.setHours(0, 0, 0, 0);
  return Math.round((target - today) / (24 * 60 * 60 * 1000));
}

function isUrgentDeadline(record) {
  const meta = getStatusMeta(record.status);
  if (meta.group === "offer" || meta.group === "closed") return false;
  const diff = getDaysDiffFromToday(record.deadline);
  return diff !== null && diff >= 0 && diff <= 7;
}

function formatDeadlineBadge(record) {
  if (!record.deadline) return null;
  const diff = getDaysDiffFromToday(record.deadline);
  if (diff === null) return null;

  const meta = getStatusMeta(record.status);
  const finished = meta.group === "offer" || meta.group === "closed";

  if (diff < 0) {
    return {
      text: finished ? "已过截止日" : `已截止 ${Math.abs(diff)} 天`,
      cls: "deadline-badge--passed",
    };
  }
  if (diff === 0) {
    return {
      text: "今天截止",
      cls: finished ? "deadline-badge--passed" : "deadline-badge--urgent",
    };
  }
  if (diff <= 3) {
    return {
      text: `剩余 ${diff} 天`,
      cls: finished ? "deadline-badge--passed" : "deadline-badge--urgent",
    };
  }
  if (diff <= 7) {
    return {
      text: `剩余 ${diff} 天`,
      cls: finished ? "deadline-badge--passed" : "deadline-badge--soon",
    };
  }
  return {
    text: `剩余 ${diff} 天`,
    cls: "deadline-badge--normal",
  };
}

function formatShortDate(dateStr, timeStr) {
  if (!dateStr) return "未定日期";
  const parts = dateStr.split("-");
  const shortD = parts.length === 3 ? `${parts[1]}/${parts[2]}` : dateStr;
  return timeStr ? `${shortD} ${timeStr}` : shortD;
}

function getNextUpcomingMilestone(record) {
  const milestones = sortMilestones(record.milestones || []);
  for (const m of milestones) {
    if (m.done) continue;
    const diff = getDaysDiffFromToday(m.date);
    if (diff !== null && diff >= 0) {
      return { milestone: m, diff };
    }
  }
  return null;
}

function getAvatarColor(name) {
  let hash = 0;
  const s = name || "A";
  for (let i = 0; i < s.length; i++) {
    hash = (hash * 31 + s.charCodeAt(i)) >>> 0;
  }
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

function getAvatarInitial(name) {
  const trimmed = (name || "").trim();
  if (!trimmed) return "?";
  return trimmed.slice(0, 1).toUpperCase();
}

function formatClockTime(ts) {
  if (!ts) return "";
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const ss = String(d.getSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeHref(url) {
  const u = (url || "").trim();
  if (!u) return "";
  if (/^https?:\/\//i.test(u)) return u;
  return `https://${u}`;
}

// =========================================================
// State Mutations + Undo + Auto-Sync
// =========================================================
function pushUndoSnapshot() {
  undoStack.push(JSON.parse(JSON.stringify(appState)));
  if (undoStack.length > 30) undoStack.shift();
  els.undoBtn.disabled = undoStack.length === 0;
}

function commitStateChange(mutator, { recordUndo = true, triggerSync = true } = {}) {
  if (recordUndo) pushUndoSnapshot();
  mutator(appState);
  appState.isDemo = false;
  appState.updatedAt = Date.now();
  appState = saveLocalState(appState);
  renderAll();
  els.lastSyncFooter.textContent = `本地已保存 · ${formatClockTime(appState.updatedAt)}`;

  if (triggerSync) {
    scheduleAutoSync();
  }
}

function undoLastChange() {
  if (undoStack.length === 0) return;
  const prev = undoStack.pop();
  els.undoBtn.disabled = undoStack.length === 0;
  appState = saveLocalState({ ...prev, updatedAt: Date.now() });
  renderAll();
  showToast("已撤销上一步操作", "info");
  scheduleAutoSync();
}

function updateRecord(recordId, updater) {
  commitStateChange((state) => {
    const idx = state.records.findIndex((r) => r.id === recordId);
    if (idx === -1) return;
    const copy = JSON.parse(JSON.stringify(state.records[idx]));
    updater(copy);
    copy.milestones = sortMilestones(copy.milestones || []);
    copy.updatedAt = Date.now();
    state.records[idx] = normalizeRecord(copy);
  });
}

function deleteRecord(recordId) {
  const target = appState.records.find((r) => r.id === recordId);
  if (!target) return;
  commitStateChange((state) => {
    state.records = state.records.filter((r) => r.id !== recordId);
    state.tombstones[recordId] = Date.now();
  });
  showToast(`已删除「${target.company}」（按 Ctrl+Z 可撤销）`, "info");
}

function upsertRecordFromModal(data) {
  if (data.id) {
    updateRecord(data.id, (r) => {
      r.company = data.company;
      r.role = data.role;
      r.link = data.link;
      r.deadline = data.deadline;
      r.status = data.status;
      r.statusNote = data.statusNote;
      r.milestones = data.milestones;
    });
    showToast(`已更新「${data.company}」`, "success");
  } else {
    const now = Date.now();
    const created = normalizeRecord({
      id: generateId("job"),
      ...data,
      createdAt: now,
      updatedAt: now,
    });
    commitStateChange((state) => {
      state.records.unshift(created);
    });
    showToast(`已添加「${created.company}」`, "success");
  }
}

// =========================================================
// Filtering & Sorting
// =========================================================
function getFilteredAndSortedRecords() {
  const q = searchQuery.trim().toLowerCase();

  const filtered = appState.records.filter((r) => {
    const meta = getStatusMeta(r.status);
    if (activeFilter === "pending" && meta.group !== "pending") return false;
    if (activeFilter === "active" && meta.group !== "active") return false;
    if (activeFilter === "offer" && meta.group !== "offer") return false;
    if (activeFilter === "closed" && meta.group !== "closed") return false;
    if (activeFilter === "urgent" && !isUrgentDeadline(r)) return false;

    if (q) {
      const haystack = [
        r.company,
        r.role,
        r.status,
        r.statusNote,
        r.deadline,
        ...(r.milestones || []).map((m) => `${m.date} ${m.time} ${m.label}`),
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });

  return filtered.sort((a, b) => {
    if (sortBy === "deadline-asc") {
      const da = a.deadline || "9999-12-31";
      const db = b.deadline || "9999-12-31";
      const cmp = da.localeCompare(db);
      return cmp !== 0 ? cmp : b.updatedAt - a.updatedAt;
    }
    if (sortBy === "updated-desc") {
      return b.updatedAt - a.updatedAt;
    }
    if (sortBy === "company-asc") {
      return a.company.localeCompare(b.company, "zh-CN");
    }
    if (sortBy === "status") {
      const oa = getStatusMeta(a.status).order;
      const ob = getStatusMeta(b.status).order;
      return oa !== ob ? oa - ob : (a.deadline || "9999").localeCompare(b.deadline || "9999");
    }
    if (sortBy === "milestone-asc") {
      const ma = getNextUpcomingMilestone(a)?.milestone;
      const mb = getNextUpcomingMilestone(b)?.milestone;
      const keyA = ma ? `${ma.date} ${ma.time || "23:59"}` : "9999-12-31 23:59";
      const keyB = mb ? `${mb.date} ${mb.time || "23:59"}` : "9999-12-31 23:59";
      return keyA.localeCompare(keyB);
    }
    return 0;
  });
}

// =========================================================
// Rendering
// =========================================================
function renderAll() {
  renderDemoBanner();
  renderStatsAndCounts();
  renderBoard();
  els.undoBtn.disabled = undoStack.length === 0;
}

function renderDemoBanner() {
  const show = appState.isDemo && appState.records.length > 0 && !sessionStorage.getItem("demoDismissed");
  els.demoBanner.classList.toggle("hidden", !show);
}

function renderStatsAndCounts() {
  const all = appState.records;
  const counts = {
    all: all.length,
    pending: 0,
    active: 0,
    urgent: 0,
    offer: 0,
    closed: 0,
  };

  for (const r of all) {
    const g = getStatusMeta(r.status).group;
    if (g in counts) counts[g]++;
    if (isUrgentDeadline(r)) counts.urgent++;
  }

  els.statTotal.textContent = String(counts.all);
  els.statActive.textContent = String(counts.active);
  els.statUrgent.textContent = String(counts.urgent);
  els.statOffer.textContent = String(counts.offer);

  for (const key of Object.keys(counts)) {
    const badge = els.filterPills.querySelector(`[data-count="${key}"]`);
    if (badge) badge.textContent = String(counts[key]);
  }

  els.filterPills.querySelectorAll(".filter-pill").forEach((btn) => {
    btn.classList.toggle("is-active", btn.dataset.filter === activeFilter);
  });
}

function renderBoard() {
  const list = getFilteredAndSortedRecords();
  els.resultCountText.textContent = `显示 ${list.length} / 共 ${appState.records.length} 家公司`;

  if (list.length === 0) {
    els.tableBody.innerHTML = "";
    els.mobileCards.innerHTML = "";
    els.emptyState.classList.remove("hidden");

    const hasFilter = activeFilter !== "all" || searchQuery.trim() !== "";
    els.emptyTitle.textContent = hasFilter ? "没有找到匹配的应聘记录" : "还没有应聘记录";
    els.emptyDesc.textContent = hasFilter
      ? "尝试切换筛选标签、清空搜索关键词，或直接新增公司记录。"
      : "点击下方按钮添加第一家目标公司，随时跟踪招聘截止日期、当前进度与关键时间节点。";
    els.emptyResetFilterBtn.classList.toggle("hidden", !hasFilter);
    return;
  }

  els.emptyState.classList.add("hidden");
  els.tableBody.innerHTML = list.map(renderTableRowHtml).join("");
  els.mobileCards.innerHTML = list.map(renderMobileCardHtml).join("");
}

function renderCompanyCellHtml(r) {
  const avatarBg = getAvatarColor(r.company);
  const initial = escapeHtml(getAvatarInitial(r.company));
  const linkHtml = r.link
    ? `<a class="company-ext-link" href="${escapeHtml(safeHref(r.link))}" target="_blank" rel="noopener noreferrer" title="打开投递官网">
        <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
       </a>`
    : "";

  const roleHtml = r.role
    ? `<span class="editable-text company-role-text" data-inline-edit="role" data-id="${escapeHtml(r.id)}" title="点击编辑岗位/地点">${escapeHtml(r.role)}</span>`
    : `<span class="editable-text company-role-placeholder" data-inline-edit="role" data-id="${escapeHtml(r.id)}" title="点击补充岗位或地点">+ 补充岗位/地点</span>`;

  return `
    <div class="company-cell">
      <div class="company-avatar" style="background:${avatarBg}">${initial}</div>
      <div class="company-info">
        <div>
          <span class="editable-text company-name-text" data-inline-edit="company" data-id="${escapeHtml(r.id)}" title="点击直接编辑公司名称">${escapeHtml(r.company)}</span>
        </div>
        <div class="company-sub-row">
          ${roleHtml}
          ${linkHtml}
        </div>
      </div>
    </div>
  `;
}

function renderDeadlineCellHtml(r) {
  const badge = formatDeadlineBadge(r);
  const dateHtml = r.deadline
    ? `<span class="deadline-date">${escapeHtml(r.deadline)}</span>`
    : `<span class="deadline-empty">+ 设置截止日期</span>`;
  const badgeHtml = badge
    ? `<span class="deadline-badge ${badge.cls}">${escapeHtml(badge.text)}</span>`
    : "";

  return `
    <button type="button" class="deadline-trigger" data-inline-deadline="${escapeHtml(r.id)}" title="点击编辑招聘截止日期">
      ${dateHtml}
      ${badgeHtml}
    </button>
  `;
}

function renderStatusCellHtml(r) {
  const meta = getStatusMeta(r.status);
  const noteHtml = r.statusNote
    ? `<div class="status-note-text" data-open-status="${escapeHtml(r.id)}" title="点击修改进度或备注">${escapeHtml(r.statusNote)}</div>`
    : "";

  return `
    <div class="status-cell-wrap">
      <button type="button" class="status-badge-btn tone-${meta.tone}" data-open-status="${escapeHtml(r.id)}" title="点击切换或自定义当前进度">
        <span class="status-badge-dot"></span>
        <span>${escapeHtml(r.status)}</span>
        <svg class="status-badge-caret" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.4"><polyline points="6 9 12 15 18 9"/></svg>
      </button>
      ${noteHtml}
    </div>
  `;
}

function renderMilestonesCellHtml(r) {
  const nextInfo = getNextUpcomingMilestone(r);
  const nextId = nextInfo?.milestone?.id || null;

  const itemsHtml = (r.milestones || [])
    .map((m) => {
      const isUpcoming = m.id === nextId;
      const diff = isUpcoming ? nextInfo.diff : null;
      let soonTag = "";
      if (isUpcoming && diff !== null && diff <= 7) {
        const label = diff === 0 ? "今天" : diff === 1 ? "明天" : `${diff}天后`;
        soonTag = `<span class="ms-tag-soon">${label}</span>`;
      }

      return `
        <div class="milestone-item ${m.done ? "is-done" : ""} ${isUpcoming ? "is-upcoming" : ""}"
             data-edit-milestone="${escapeHtml(m.id)}" data-record-id="${escapeHtml(r.id)}" title="点击编辑此关键节点">
          <button type="button" class="ms-check-btn" data-toggle-milestone="${escapeHtml(m.id)}" data-record-id="${escapeHtml(r.id)}"
                  aria-label="${m.done ? "标为未完成" : "标为已完成"}" title="${m.done ? "标为未完成" : "标为已完成"}">
            <svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
          </button>
          <span class="ms-date">${escapeHtml(formatShortDate(m.date, m.time))}</span>
          <span class="ms-label">${escapeHtml(m.label || "未命名节点")}</span>
          ${soonTag}
        </div>
      `;
    })
    .join("");

  return `
    <div class="milestones-wrap">
      ${itemsHtml ? `<div class="milestone-list">${itemsHtml}</div>` : ""}
      <button type="button" class="add-milestone-btn" data-add-milestone="${escapeHtml(r.id)}">
        <span>+ 添加节点</span>
      </button>
    </div>
  `;
}

function renderRowActionsHtml(r) {
  return `
    <div class="row-actions">
      <button type="button" class="row-action-btn" data-full-edit="${escapeHtml(r.id)}" title="完整编辑">
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 1 1 3 3L7 19l-4 1 1-4 12.5-12.5z"/>
        </svg>
      </button>
      <button type="button" class="row-action-btn row-action-btn--danger" data-delete-record="${escapeHtml(r.id)}" title="删除记录">
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/>
        </svg>
      </button>
    </div>
  `;
}

function renderTableRowHtml(r) {
  return `
    <tr data-row-id="${escapeHtml(r.id)}">
      <td>${renderCompanyCellHtml(r)}</td>
      <td>${renderDeadlineCellHtml(r)}</td>
      <td>${renderStatusCellHtml(r)}</td>
      <td>${renderMilestonesCellHtml(r)}</td>
      <td>${renderRowActionsHtml(r)}</td>
    </tr>
  `;
}

function renderMobileCardHtml(r) {
  return `
    <article class="mobile-card" data-row-id="${escapeHtml(r.id)}">
      <div class="mobile-card-head">
        ${renderCompanyCellHtml(r)}
        ${renderRowActionsHtml(r)}
      </div>
      <div class="mobile-card-grid">
        <div>
          <div class="mobile-field-label">公司招聘截止日期</div>
          ${renderDeadlineCellHtml(r)}
        </div>
        <div>
          <div class="mobile-field-label">当前进度</div>
          ${renderStatusCellHtml(r)}
        </div>
      </div>
      <div>
        <div class="mobile-field-label">关键时间节点</div>
        ${renderMilestonesCellHtml(r)}
      </div>
    </article>
  `;
}

// =========================================================
// Inline Editing Handlers (All 4 Columns!)
// =========================================================
function startInlineTextEdit(spanEl, recordId, field) {
  const record = appState.records.find((r) => r.id === recordId);
  if (!record) return;

  const input = document.createElement("input");
  input.type = "text";
  input.className = field === "role" ? "inline-input inline-input--sm" : "inline-input";
  input.value = record[field] || "";
  input.placeholder = field === "company" ? "输入公司名称" : "输入岗位 / 地点";

  let finished = false;
  const commit = (save) => {
    if (finished) return;
    finished = true;
    const val = input.value.trim();
    if (save && val !== (record[field] || "")) {
      if (field === "company" && !val) {
        showToast("公司名称不能为空", "error");
        renderBoard();
        return;
      }
      updateRecord(recordId, (r) => {
        r[field] = val;
      });
    } else {
      renderBoard();
    }
  };

  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      commit(true);
    } else if (e.key === "Escape") {
      e.preventDefault();
      commit(false);
    }
  });
  input.addEventListener("blur", () => commit(true));

  spanEl.replaceWith(input);
  input.focus();
  input.select();
}

function startInlineDeadlineEdit(triggerEl, recordId) {
  const record = appState.records.find((r) => r.id === recordId);
  if (!record) return;

  const wrap = document.createElement("div");
  wrap.className = "deadline-inline-editor";

  const input = document.createElement("input");
  input.type = "date";
  input.value = record.deadline || "";

  const quick = document.createElement("div");
  quick.className = "deadline-quick-btns";
  quick.innerHTML = `
    <button type="button" class="mini-chip-btn" data-days="7">+7天</button>
    <button type="button" class="mini-chip-btn" data-days="14">+14天</button>
    <button type="button" class="mini-chip-btn" data-clear="1">清除</button>
  `;

  wrap.append(input, quick);

  let closed = false;
  const saveValue = (val) => {
    if (closed) return;
    closed = true;
    document.removeEventListener("mousedown", outsideHandler, true);
    if (val !== (record.deadline || "")) {
      updateRecord(recordId, (r) => {
        r.deadline = val;
      });
    } else {
      renderBoard();
    }
  };

  const outsideHandler = (e) => {
    if (!wrap.contains(e.target)) {
      saveValue(input.value);
    }
  };

  input.addEventListener("change", () => saveValue(input.value));
  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closed = true;
      document.removeEventListener("mousedown", outsideHandler, true);
      renderBoard();
    } else if (e.key === "Enter") {
      saveValue(input.value);
    }
  });

  quick.addEventListener("click", (e) => {
    const btn = e.target.closest("button");
    if (!btn) return;
    if (btn.dataset.clear) {
      saveValue("");
    } else if (btn.dataset.days) {
      saveValue(offsetDateStr(Number(btn.dataset.days)));
    }
  });

  triggerEl.replaceWith(wrap);
  input.focus();
  setTimeout(() => document.addEventListener("mousedown", outsideHandler, true), 0);
}

function positionPopover(popoverEl, anchorEl) {
  popoverEl.classList.remove("hidden");
  const rect = anchorEl.getBoundingClientRect();
  const popRect = popoverEl.getBoundingClientRect();
  const margin = 10;

  let top = rect.bottom + 6;
  if (top + popRect.height > window.innerHeight - margin) {
    top = Math.max(margin, rect.top - popRect.height - 6);
  }

  let left = rect.left;
  if (left + popRect.width > window.innerWidth - margin) {
    left = Math.max(margin, window.innerWidth - popRect.width - margin);
  }

  popoverEl.style.top = `${top}px`;
  popoverEl.style.left = `${left}px`;
}

function closePopovers() {
  els.statusPopover.classList.add("hidden");
  els.milestonePopover.classList.add("hidden");
  statusPopoverCtx = null;
  milestonePopoverCtx = null;
}

function openStatusPopover(anchorEl, recordId) {
  closePopovers();
  const record = appState.records.find((r) => r.id === recordId);
  if (!record) return;

  statusPopoverCtx = { recordId };

  // Include any user custom statuses currently used in records
  const knownLabels = new Set(STATUS_PRESETS.map((s) => s.label));
  const customStatuses = appState.records
    .map((r) => r.status)
    .filter((s) => s && !knownLabels.has(s));
  const uniqueCustom = [...new Set(customStatuses)];

  const allOptions = [
    ...STATUS_PRESETS,
    ...uniqueCustom.map((label) => getStatusMeta(label)),
  ];

  els.statusPopoverOptions.innerHTML = allOptions
    .map((opt) => {
      const selected = opt.label === record.status ? "is-selected" : "";
      return `
        <button type="button" class="status-option-chip tone-${opt.tone} ${selected}" data-pick-status="${escapeHtml(opt.label)}">
          <span class="status-badge-dot"></span>
          <span>${escapeHtml(opt.label)}</span>
        </button>
      `;
    })
    .join("");

  els.statusCustomInput.value = "";
  els.statusNoteInput.value = record.statusNote || "";
  positionPopover(els.statusPopover, anchorEl);
}

function applyStatusUpdate(newStatus, { keepOpen = false } = {}) {
  if (!statusPopoverCtx) return;
  const { recordId } = statusPopoverCtx;
  const noteVal = els.statusNoteInput.value.trim();

  updateRecord(recordId, (r) => {
    if (newStatus) r.status = newStatus.trim();
    r.statusNote = noteVal;
  });

  if (!keepOpen) closePopovers();
}

function openMilestonePopover(anchorEl, recordId, milestoneId = null) {
  closePopovers();
  const record = appState.records.find((r) => r.id === recordId);
  if (!record) return;

  milestonePopoverCtx = { recordId, milestoneId };

  if (milestoneId) {
    const ms = (record.milestones || []).find((m) => m.id === milestoneId);
    if (!ms) return;
    els.milestonePopoverTitle.textContent = "编辑关键时间节点";
    els.msDateInput.value = ms.date || offsetDateStr(0);
    els.msTimeInput.value = ms.time || "";
    els.msLabelInput.value = ms.label || "";
    els.msDoneInput.checked = Boolean(ms.done);
    els.msDeleteBtn.classList.remove("hidden");
  } else {
    els.milestonePopoverTitle.textContent = `新增节点 · ${record.company}`;
    els.msDateInput.value = offsetDateStr(0);
    els.msTimeInput.value = "";
    els.msLabelInput.value = "";
    els.msDoneInput.checked = false;
    els.msDeleteBtn.classList.add("hidden");
  }

  positionPopover(els.milestonePopover, anchorEl);
  els.msLabelInput.focus();
}

// =========================================================
// Full Company Modal (Add / Edit)
// =========================================================
function openCompanyModal(recordId = null) {
  closePopovers();
  const record = recordId ? appState.records.find((r) => r.id === recordId) : null;

  els.companyModalTitle.textContent = record ? `编辑 · ${record.company}` : "新增公司应聘记录";
  els.editRecordId.value = record?.id || "";
  els.fieldCompany.value = record?.company || "";
  els.fieldRole.value = record?.role || "";
  els.fieldLink.value = record?.link || "";
  els.fieldDeadline.value = record?.deadline || "";
  els.fieldStatus.value = record?.status || "待投递";
  els.fieldStatusNote.value = record?.statusNote || "";

  els.modalMilestonesList.innerHTML = "";
  const existingMs = record?.milestones || [];
  if (existingMs.length > 0) {
    existingMs.forEach((m) => appendModalMilestoneRow(m));
  } else {
    appendModalMilestoneRow({ date: offsetDateStr(0), time: "", label: "", done: false });
  }

  openModal("companyModal");
  setTimeout(() => els.fieldCompany.focus(), 40);
}

function appendModalMilestoneRow(ms = {}) {
  const row = document.createElement("div");
  row.className = "modal-milestone-row";
  row.dataset.msId = ms.id || generateId("ms");
  row.dataset.msDone = ms.done ? "1" : "0";
  row.innerHTML = `
    <input type="date" class="mm-date" value="${escapeHtml(ms.date || "")}" aria-label="节点日期" />
    <input type="time" class="mm-time" value="${escapeHtml(ms.time || "")}" aria-label="节点时间" />
    <input type="text" class="mm-label" value="${escapeHtml(ms.label || "")}" placeholder="如：笔试 / 技术一面" aria-label="节点内容" />
    <button type="button" class="icon-btn icon-btn--sm mm-remove" title="移除节点" aria-label="移除节点">✕</button>
  `;
  row.querySelector(".mm-remove").addEventListener("click", () => row.remove());
  els.modalMilestonesList.appendChild(row);
}

// =========================================================
// GitHub Gist Cloud Sync
// =========================================================
function updateSyncUiStatus(mode = null, customLabel = null) {
  const btn = els.syncStatusBtn;
  btn.classList.remove("sync-pill--idle", "sync-pill--synced", "sync-pill--syncing", "sync-pill--error");

  if (mode === "syncing") {
    btn.classList.add("sync-pill--syncing");
    els.syncStatusText.textContent = customLabel || "同步中...";
    return;
  }
  if (mode === "error") {
    btn.classList.add("sync-pill--error");
    els.syncStatusText.textContent = customLabel || "同步异常";
    return;
  }
  if (syncConfig?.token && syncConfig?.gistId) {
    btn.classList.add("sync-pill--synced");
    els.syncStatusText.textContent = customLabel || `已同步 · ${syncConfig.username || "Gist"}`;
    if (syncConfig.lastSyncAt) {
      els.lastSyncFooter.textContent = `云端已同步 · ${formatClockTime(syncConfig.lastSyncAt)}`;
    }
    return;
  }

  btn.classList.add("sync-pill--idle");
  els.syncStatusText.textContent = "未开启云同步";
}

function scheduleAutoSync() {
  if (!syncConfig?.token || !syncConfig?.gistId || syncConfig.autoSync === false) return;
  clearTimeout(autoSyncTimer);
  autoSyncTimer = setTimeout(() => {
    runCloudSync({ silent: true });
  }, 1500);
}

async function runCloudSync({ silent = false } = {}) {
  if (!syncConfig?.token || !syncConfig?.gistId || syncInFlight) return;
  syncInFlight = true;
  updateSyncUiStatus("syncing");

  try {
    const result = await syncWithGitHubGist(syncConfig, appState, mergeStates);
    appState = saveLocalState(result.merged);
    syncConfig = {
      ...syncConfig,
      lastSyncAt: Date.now(),
    };
    saveSyncConfig(syncConfig);
    lastAutoPullTs = Date.now();

    if (result.changedLocal) {
      renderAll();
    }
    updateSyncUiStatus("synced");
    if (!silent) {
      showToast("云端双向同步完成", "success");
    }
  } catch (err) {
    console.error("[OfferFlow Sync Error]", err);
    updateSyncUiStatus("error", "同步失败");
    if (!silent) {
      showToast(`同步失败：${err.message}`, "error");
    }
  } finally {
    syncInFlight = false;
    refreshSyncModalView();
  }
}

function openSyncModal() {
  closePopovers();
  els.syncFormError.classList.add("hidden");
  refreshSyncModalView();
  openModal("syncModal");
}

function refreshSyncModalView() {
  const connected = Boolean(syncConfig?.token && syncConfig?.gistId);
  els.syncConnectedPanel.classList.toggle("hidden", !connected);
  els.syncSetupPanel.classList.toggle("hidden", connected);

  if (!connected) return;

  els.syncUsername.textContent = syncConfig.username || "GitHub 账号";
  els.syncMetaText.textContent = `Gist ID: ${syncConfig.gistId.slice(0, 14)}…${
    syncConfig.lastSyncAt ? ` · 上次同步 ${formatClockTime(syncConfig.lastSyncAt)}` : ""
  }`;
  if (syncConfig.avatarUrl) {
    els.syncAvatar.src = syncConfig.avatarUrl;
    els.syncAvatar.classList.remove("hidden");
  } else {
    els.syncAvatar.classList.add("hidden");
  }
  els.openGistLink.href = syncConfig.gistUrl || `https://gist.github.com/${syncConfig.gistId}`;
  els.autoSyncCheckbox.checked = syncConfig.autoSync !== false;

  const shareUrl = buildShareSyncUrl(syncConfig);
  els.syncShareUrlInput.value = shareUrl;
  els.syncShareUrlInput.type = "password";
  els.toggleShareUrlBtn.textContent = "显示";

  try {
    els.syncQrContainer.innerHTML = renderQrSvg(shareUrl);
  } catch (err) {
    console.error("QR generation error:", err);
    els.syncQrContainer.innerHTML = `<span style="font-size:12px;color:#64748b;text-align:center;">链接较长，请使用右侧复制链接</span>`;
  }
}

// =========================================================
// Modal & Toast Helpers
// =========================================================
function openModal(id) {
  const el = document.getElementById(id);
  if (el) el.classList.remove("hidden");
}

function closeModal(id) {
  const el = document.getElementById(id);
  if (el) el.classList.add("hidden");
}

function showToast(message, type = "info") {
  const toast = document.createElement("div");
  toast.className = `toast toast--${type}`;
  toast.textContent = message;
  els.toastContainer.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = "0";
    toast.style.transform = "translateY(6px)";
    toast.style.transition = "all 0.2s ease";
    setTimeout(() => toast.remove(), 220);
  }, 3000);
}

// =========================================================
// Event Binding
// =========================================================
function bindEvents() {
  // Header controls
  els.addCompanyBtn.addEventListener("click", () => openCompanyModal());
  els.emptyAddBtn.addEventListener("click", () => openCompanyModal());
  els.undoBtn.addEventListener("click", undoLastChange);
  els.themeToggleBtn.addEventListener("click", toggleTheme);
  els.syncStatusBtn.addEventListener("click", openSyncModal);
  els.openSyncFromBannerBtn.addEventListener("click", openSyncModal);
  els.dataMenuBtn.addEventListener("click", () => {
    closePopovers();
    openModal("dataModal");
  });

  // Demo banner
  els.clearDemoBtn.addEventListener("click", () => {
    commitStateChange((state) => {
      state.records = [];
      state.tombstones = {};
    });
    showToast("已清空示例数据，可以开始录入您的求职记录", "success");
  });
  els.dismissDemoBtn.addEventListener("click", () => {
    sessionStorage.setItem("demoDismissed", "1");
    renderDemoBanner();
  });

  // KPI cards quick filter
  document.querySelectorAll("[data-stat-filter]").forEach((card) => {
    card.addEventListener("click", () => {
      activeFilter = card.dataset.statFilter;
      renderStatsAndCounts();
      renderBoard();
    });
  });

  // Filter pills, search, sort
  els.filterPills.addEventListener("click", (e) => {
    const btn = e.target.closest(".filter-pill");
    if (!btn) return;
    activeFilter = btn.dataset.filter;
    renderStatsAndCounts();
    renderBoard();
  });

  els.searchInput.addEventListener("input", () => {
    searchQuery = els.searchInput.value;
    renderBoard();
  });

  els.sortSelect.addEventListener("change", () => {
    sortBy = els.sortSelect.value;
    renderBoard();
  });

  els.emptyResetFilterBtn.addEventListener("click", () => {
    activeFilter = "all";
    searchQuery = "";
    els.searchInput.value = "";
    renderStatsAndCounts();
    renderBoard();
  });

  // Board delegation (both desktop table AND mobile cards!)
  const handleBoardClick = (e) => {
    // 1. Toggle milestone completion checkbox
    const toggleMsBtn = e.target.closest("[data-toggle-milestone]");
    if (toggleMsBtn) {
      e.stopPropagation();
      const recordId = toggleMsBtn.dataset.recordId;
      const msId = toggleMsBtn.dataset.toggleMilestone;
      updateRecord(recordId, (r) => {
        const ms = (r.milestones || []).find((m) => m.id === msId);
        if (ms) ms.done = !ms.done;
      });
      return;
    }

    // 2. Edit existing milestone
    const editMsEl = e.target.closest("[data-edit-milestone]");
    if (editMsEl) {
      e.stopPropagation();
      openMilestonePopover(editMsEl, editMsEl.dataset.recordId, editMsEl.dataset.editMilestone);
      return;
    }

    // 3. Add milestone
    const addMsBtn = e.target.closest("[data-add-milestone]");
    if (addMsBtn) {
      e.stopPropagation();
      openMilestonePopover(addMsBtn, addMsBtn.dataset.addMilestone, null);
      return;
    }

    // 4. Inline status popover
    const statusTrigger = e.target.closest("[data-open-status]");
    if (statusTrigger) {
      e.stopPropagation();
      openStatusPopover(statusTrigger, statusTrigger.dataset.openStatus);
      return;
    }

    // 5. Inline deadline picker
    const deadlineTrigger = e.target.closest("[data-inline-deadline]");
    if (deadlineTrigger) {
      e.stopPropagation();
      closePopovers();
      startInlineDeadlineEdit(deadlineTrigger, deadlineTrigger.dataset.inlineDeadline);
      return;
    }

    // 6. Inline company/role text edit
    const textTrigger = e.target.closest("[data-inline-edit]");
    if (textTrigger) {
      e.stopPropagation();
      closePopovers();
      startInlineTextEdit(textTrigger, textTrigger.dataset.id, textTrigger.dataset.inlineEdit);
      return;
    }

    // 7. Full edit modal
    const fullEditBtn = e.target.closest("[data-full-edit]");
    if (fullEditBtn) {
      openCompanyModal(fullEditBtn.dataset.fullEdit);
      return;
    }

    // 8. Delete record
    const deleteBtn = e.target.closest("[data-delete-record]");
    if (deleteBtn) {
      deleteRecord(deleteBtn.dataset.deleteRecord);
    }
  };

  els.tableBody.addEventListener("click", handleBoardClick);
  els.mobileCards.addEventListener("click", handleBoardClick);

  // Status popover events
  els.statusPopoverOptions.addEventListener("click", (e) => {
    const chip = e.target.closest("[data-pick-status]");
    if (!chip) return;
    applyStatusUpdate(chip.dataset.pickStatus);
  });

  els.statusCustomSaveBtn.addEventListener("click", () => {
    const custom = els.statusCustomInput.value.trim();
    applyStatusUpdate(custom || null);
  });

  els.statusCustomInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      applyStatusUpdate(els.statusCustomInput.value.trim() || null);
    }
  });

  els.statusNoteInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      applyStatusUpdate(null);
    }
  });

  // Milestone popover events
  els.milestonePopoverClose.addEventListener("click", closePopovers);
  els.milestoneQuickChips.addEventListener("click", (e) => {
    const chip = e.target.closest("[data-ms-preset]");
    if (!chip) return;
    els.msLabelInput.value = chip.dataset.msPreset;
    els.msLabelInput.focus();
  });

  els.milestoneInlineForm.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!milestonePopoverCtx) return;
    const { recordId, milestoneId } = milestonePopoverCtx;
    const date = els.msDateInput.value.trim();
    const time = els.msTimeInput.value.trim();
    const label = els.msLabelInput.value.trim();
    const done = els.msDoneInput.checked;
    if (!label) return;

    updateRecord(recordId, (r) => {
      r.milestones = r.milestones || [];
      if (milestoneId) {
        const target = r.milestones.find((m) => m.id === milestoneId);
        if (target) {
          target.date = date;
          target.time = time;
          target.label = label;
          target.done = done;
        }
      } else {
        r.milestones.push({ id: generateId("ms"), date, time, label, done });
      }
    });

    closePopovers();
    showToast(milestoneId ? "已更新关键节点" : "已添加关键节点", "success");
  });

  els.msDeleteBtn.addEventListener("click", () => {
    if (!milestonePopoverCtx?.milestoneId) return;
    const { recordId, milestoneId } = milestonePopoverCtx;
    updateRecord(recordId, (r) => {
      r.milestones = (r.milestones || []).filter((m) => m.id !== milestoneId);
    });
    closePopovers();
    showToast("已删除该时间节点", "info");
  });

  // Company modal events
  els.modalAddMilestoneBtn.addEventListener("click", () => {
    appendModalMilestoneRow({ date: offsetDateStr(0), time: "", label: "", done: false });
  });

  els.companyForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const company = els.fieldCompany.value.trim();
    if (!company) {
      els.fieldCompany.focus();
      return;
    }

    const milestones = [...els.modalMilestonesList.querySelectorAll(".modal-milestone-row")]
      .map((row) => ({
        id: row.dataset.msId || generateId("ms"),
        date: row.querySelector(".mm-date").value.trim(),
        time: row.querySelector(".mm-time").value.trim(),
        label: row.querySelector(".mm-label").value.trim(),
        done: row.dataset.msDone === "1",
      }))
      .filter((m) => m.label || m.date);

    upsertRecordFromModal({
      id: els.editRecordId.value || null,
      company,
      role: els.fieldRole.value.trim(),
      link: els.fieldLink.value.trim(),
      deadline: els.fieldDeadline.value.trim(),
      status: els.fieldStatus.value.trim() || "待投递",
      statusNote: els.fieldStatusNote.value.trim(),
      milestones,
    });

    closeModal("companyModal");
  });

  // Sync modal events
  els.syncConnectForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    els.syncFormError.classList.add("hidden");
    const token = els.syncTokenInput.value.trim();
    const gistId = els.syncGistIdInput.value.trim();
    if (!token) return;

    els.connectSyncSubmitBtn.disabled = true;
    els.connectSyncSubmitBtn.textContent = "连接中...";
    updateSyncUiStatus("syncing", "正在连接...");

    try {
      const { config, mergedState, createdNew } = await connectGitHubGist(
        { token, gistId },
        appState,
        mergeStates
      );
      syncConfig = config;
      saveSyncConfig(syncConfig);
      appState = saveLocalState(mergedState);
      els.syncTokenInput.value = "";
      els.syncGistIdInput.value = "";
      renderAll();
      updateSyncUiStatus("synced");
      refreshSyncModalView();
      showToast(
        createdNew ? "已自动创建私有 Gist 并完成首次同步！" : "已连接云端私有 Gist 并合并最新数据！",
        "success"
      );
    } catch (err) {
      els.syncFormError.textContent = err.message;
      els.syncFormError.classList.remove("hidden");
      updateSyncUiStatus();
    } finally {
      els.connectSyncSubmitBtn.disabled = false;
      els.connectSyncSubmitBtn.textContent = "连接并同步数据";
    }
  });

  els.syncNowBtn.addEventListener("click", () => runCloudSync({ silent: false }));

  els.toggleShareUrlBtn.addEventListener("click", () => {
    const isHidden = els.syncShareUrlInput.type === "password";
    els.syncShareUrlInput.type = isHidden ? "text" : "password";
    els.toggleShareUrlBtn.textContent = isHidden ? "隐藏" : "显示";
  });

  els.copyShareUrlBtn.addEventListener("click", async () => {
    const url = els.syncShareUrlInput.value;
    try {
      await navigator.clipboard.writeText(url);
      showToast("已复制一键同步配置链接，可在手机浏览器直接打开", "success");
    } catch {
      els.syncShareUrlInput.type = "text";
      els.syncShareUrlInput.select();
      document.execCommand("copy");
      els.syncShareUrlInput.type = "password";
      showToast("已复制一键同步配置链接", "success");
    }
  });

  els.autoSyncCheckbox.addEventListener("change", () => {
    if (!syncConfig) return;
    syncConfig.autoSync = els.autoSyncCheckbox.checked;
    saveSyncConfig(syncConfig);
    showToast(syncConfig.autoSync ? "已开启自动实时同步" : "已切换为手动同步", "info");
  });

  els.disconnectSyncBtn.addEventListener("click", () => {
    if (!confirm("确定断开当前设备的云端同步吗？（本地数据和云端 Gist 数据都会保留，不会被删除）")) {
      return;
    }
    clearSyncConfig();
    syncConfig = null;
    updateSyncUiStatus();
    refreshSyncModalView();
    showToast("已断开云端同步，数据已保留在本地", "info");
  });

  // Incoming #sync=... link confirmation
  els.cancelImportConfigBtn.addEventListener("click", () => {
    pendingHashConfig = null;
    closeModal("importConfigModal");
  });

  els.confirmImportConfigBtn.addEventListener("click", async () => {
    if (!pendingHashConfig) return;
    const incoming = pendingHashConfig;
    pendingHashConfig = null;
    els.confirmImportConfigBtn.disabled = true;
    els.confirmImportConfigBtn.textContent = "接入同步中...";

    try {
      const { config, mergedState } = await connectGitHubGist(incoming, appState, mergeStates);
      syncConfig = config;
      saveSyncConfig(syncConfig);
      appState = saveLocalState(mergedState);
      renderAll();
      updateSyncUiStatus("synced");
      closeModal("importConfigModal");
      showToast(`已成功连接 ${config.username} 的云端数据并完成同步！`, "success");
    } catch (err) {
      closeModal("importConfigModal");
      showToast(`接入同步配置失败：${err.message}`, "error");
    } finally {
      els.confirmImportConfigBtn.disabled = false;
      els.confirmImportConfigBtn.textContent = "立即接入并同步";
    }
  });

  // Data import / export
  els.exportJsonBtn.addEventListener("click", () => {
    exportToJsonFile(appState);
    showToast("已导出 JSON 备份文件", "success");
  });

  els.exportCsvBtn.addEventListener("click", () => {
    exportToCsvFile(appState.records);
    showToast("已导出 CSV 表格文件", "success");
  });

  els.importJsonInput.addEventListener("change", async () => {
    const file = els.importJsonInput.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const imported = parseImportedJson(text);
      const { merged } = mergeStates(appState, imported);
      pushUndoSnapshot();
      appState = saveLocalState(merged);
      renderAll();
      closeModal("dataModal");
      showToast(`导入成功，当前共 ${appState.records.length} 家公司记录`, "success");
      scheduleAutoSync();
    } catch (err) {
      showToast(`导入失败：${err.message}`, "error");
    } finally {
      els.importJsonInput.value = "";
    }
  });

  // Generic modal close buttons & backdrop clicks
  document.querySelectorAll("[data-close-modal]").forEach((btn) => {
    btn.addEventListener("click", () => closeModal(btn.dataset.closeModal));
  });

  document.querySelectorAll(".modal-backdrop").forEach((backdrop) => {
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop && backdrop.id !== "importConfigModal") {
        backdrop.classList.add("hidden");
      }
    });
  });

  // Close popovers on outside click
  document.addEventListener("mousedown", (e) => {
    if (
      !els.statusPopover.classList.contains("hidden") &&
      !els.statusPopover.contains(e.target) &&
      !e.target.closest("[data-open-status]")
    ) {
      // Save any note edits before closing
      if (statusPopoverCtx) {
        const rec = appState.records.find((r) => r.id === statusPopoverCtx.recordId);
        const noteVal = els.statusNoteInput.value.trim();
        if (rec && noteVal !== (rec.statusNote || "")) {
          applyStatusUpdate(null);
          return;
        }
      }
      closePopovers();
    }

    if (
      !els.milestonePopover.classList.contains("hidden") &&
      !els.milestonePopover.contains(e.target) &&
      !e.target.closest("[data-add-milestone]") &&
      !e.target.closest("[data-edit-milestone]")
    ) {
      closePopovers();
    }
  });

  // Global keyboard shortcuts
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closePopovers();
      ["companyModal", "syncModal", "dataModal"].forEach(closeModal);
      return;
    }

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !e.shiftKey) {
      const tag = document.activeElement?.tagName;
      if (tag !== "INPUT" && tag !== "TEXTAREA") {
        e.preventDefault();
        undoLastChange();
      }
      return;
    }

    const activeTag = document.activeElement?.tagName;
    const isTyping = activeTag === "INPUT" || activeTag === "TEXTAREA" || activeTag === "SELECT";
    const anyModalOpen = [...document.querySelectorAll(".modal-backdrop")].some(
      (m) => !m.classList.contains("hidden")
    );
    if (isTyping || anyModalOpen) return;

    if (e.key === "/") {
      e.preventDefault();
      els.searchInput.focus();
    } else if (e.key.toLowerCase() === "n") {
      e.preventDefault();
      openCompanyModal();
    }
  });

  // Auto-pull latest data when returning to the tab on mobile / PC
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      maybeAutoPull();
    }
  });
  window.addEventListener("focus", maybeAutoPull);

  // Handle #sync=... pasted while page is already open
  window.addEventListener("hashchange", () => {
    const incoming = extractSyncConfigFromHash();
    if (incoming) {
      pendingHashConfig = incoming;
      openModal("importConfigModal");
    }
  });
}

function maybeAutoPull() {
  if (!syncConfig?.token || !syncConfig?.gistId || syncConfig.autoSync === false) return;
  if (Date.now() - lastAutoPullTs < 15000) return;
  runCloudSync({ silent: true });
}

// Start app
init();
