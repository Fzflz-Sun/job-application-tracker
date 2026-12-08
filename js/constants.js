export const SCHEMA_VERSION = 1;
export const STORAGE_KEY = "offerflow_job_tracker_v1";
export const SYNC_CONFIG_KEY = "offerflow_gist_sync_config_v1";
export const THEME_KEY = "offerflow_theme_v1";
export const GIST_FILENAME = "offerflow-job-tracker.json";
export const GIST_DESCRIPTION = "[OfferFlow Sync] 个人应聘进度与关键时间节点数据";

export const STATUS_PRESETS = [
  { label: "待投递", tone: "slate", group: "pending", order: 1 },
  { label: "已投递", tone: "blue", group: "active", order: 2 },
  { label: "简历筛选", tone: "blue", group: "active", order: 3 },
  { label: "笔试 / 测评", tone: "amber", group: "active", order: 4 },
  { label: "一面", tone: "indigo", group: "active", order: 5 },
  { label: "二面", tone: "indigo", group: "active", order: 6 },
  { label: "三面 / 终面", tone: "violet", group: "active", order: 7 },
  { label: "HR 面", tone: "violet", group: "active", order: 8 },
  { label: "OC / Offer", tone: "emerald", group: "offer", order: 9 },
  { label: "已拒 / 流程结束", tone: "rose", group: "closed", order: 10 },
];

export const MILESTONE_PRESETS = [
  "官网投递",
  "在线笔试",
  "技术一面",
  "技术二面",
  "终面",
  "HR 面",
  "Offer 确认截止",
];

export const AVATAR_COLORS = [
  "#2563eb",
  "#4f46e5",
  "#0891b2",
  "#059669",
  "#d97706",
  "#7c3aed",
  "#e11d48",
  "#0f766e",
];

export function getStatusMeta(statusText) {
  const normalized = (statusText || "").trim();
  const exact = STATUS_PRESETS.find((s) => s.label === normalized);
  if (exact) return exact;

  const lower = normalized.toLowerCase();
  if (/offer|oc|录用|签约|意向/.test(lower)) {
    return { label: normalized || "Offer", tone: "emerald", group: "offer", order: 9 };
  }
  if (/挂|拒|结束|放弃|淘汰|fail|reject/.test(lower)) {
    return { label: normalized, tone: "rose", group: "closed", order: 10 };
  }
  if (/待投|准备|计划|草稿|todo/.test(lower)) {
    return { label: normalized, tone: "slate", group: "pending", order: 1 };
  }
  if (/笔试|测评|oa|机考/.test(lower)) {
    return { label: normalized, tone: "amber", group: "active", order: 4 };
  }
  if (/hr|终面|三面|总监/.test(lower)) {
    return { label: normalized, tone: "violet", group: "active", order: 7 };
  }
  if (/面|interview/.test(lower)) {
    return { label: normalized, tone: "indigo", group: "active", order: 5 };
  }
  return { label: normalized || "已投递", tone: "blue", group: "active", order: 2 };
}

export function offsetDateStr(daysFromToday) {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + daysFromToday);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function createDemoRecords() {
  const now = Date.now();
  return [
    {
      id: "demo-bytedance",
      company: "字节跳动",
      role: "软件研发工程师 · 上海",
      link: "https://jobs.bytedance.com",
      deadline: offsetDateStr(3),
      status: "二面",
      statusNote: "一面反馈良好，已约二面时间",
      milestones: [
        { id: "m-bd-1", date: offsetDateStr(-10), time: "", label: "官网投递", done: true },
        { id: "m-bd-2", date: offsetDateStr(-4), time: "15:00", label: "技术一面", done: true },
        { id: "m-bd-3", date: offsetDateStr(2), time: "14:30", label: "技术二面", done: false },
      ],
      createdAt: now - 3000,
      updatedAt: now - 3000,
    },
    {
      id: "demo-tencent",
      company: "腾讯",
      role: "后端开发 · 深圳",
      link: "https://careers.tencent.com",
      deadline: offsetDateStr(6),
      status: "笔试 / 测评",
      statusNote: "提前准备算法题与系统设计",
      milestones: [
        { id: "m-tx-1", date: offsetDateStr(-5), time: "", label: "内推投递", done: true },
        { id: "m-tx-2", date: offsetDateStr(1), time: "19:00", label: "在线笔试", done: false },
      ],
      createdAt: now - 2000,
      updatedAt: now - 2000,
    },
    {
      id: "demo-alibaba",
      company: "阿里巴巴",
      role: "全栈开发 · 杭州",
      link: "https://talent.alibaba.com",
      deadline: offsetDateStr(14),
      status: "待投递",
      statusNote: "完善简历项目亮点后投递",
      milestones: [
        { id: "m-ali-1", date: offsetDateStr(4), time: "", label: "计划完成投递", done: false },
      ],
      createdAt: now - 1000,
      updatedAt: now - 1000,
    },
    {
      id: "demo-meituan",
      company: "美团",
      role: "AI 应用研发 · 北京",
      link: "https://zhaopin.meituan.com",
      deadline: offsetDateStr(-2),
      status: "OC / Offer",
      statusNote: "已收到口头 Offer，等待正式薪资方案",
      milestones: [
        { id: "m-mt-1", date: offsetDateStr(-18), time: "", label: "官网投递", done: true },
        { id: "m-mt-2", date: offsetDateStr(-11), time: "16:00", label: "技术一面", done: true },
        { id: "m-mt-3", date: offsetDateStr(-6), time: "11:00", label: "HR 面", done: true },
        { id: "m-mt-4", date: offsetDateStr(5), time: "", label: "Offer 确认截止", done: false },
      ],
      createdAt: now,
      updatedAt: now,
    },
  ];
}
