export function formatDateTime(value: string | null | undefined): string {
  if (!value) {
    return "—";
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "—";
  }
  return new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  }).format(date);
}

export function formatFullDate(value: string | null | undefined): string {
  if (!value) {
    return "—";
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "—";
  }
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false
  }).format(date);
}

export function timeAgo(value: string | null | undefined): string {
  if (!value) {
    return "从未登录";
  }
  const timestamp = new Date(value).getTime();
  if (Number.isNaN(timestamp)) {
    return "—";
  }
  const seconds = Math.floor((Date.now() - timestamp) / 1000);
  if (seconds < 60) return "刚刚";
  if (seconds < 3600) return `${Math.floor(seconds / 60)} 分钟前`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)} 小时前`;
  if (seconds < 86_400 * 30) return `${Math.floor(seconds / 86_400)} 天前`;
  return formatDateTime(value);
}

export const auditLabels: Record<string, string> = {
  "admin.login": "管理员登录",
  "admin.login.failed": "管理员登录失败",
  "player.login": "玩家登录",
  "config.update": "更新启动器配置",
  "announcement.create": "发布公告",
  "announcement.update": "编辑公告",
  "announcement.delete": "删除公告",
  "user.ban": "封禁玩家",
  "user.unban": "解除封禁",
  "session.revoke": "吊销登录会话",
  "user.sessions.revoke": "吊销玩家全部会话"
};

export function auditLabel(action: string): string {
  return auditLabels[action] ?? action;
}

export function parseDetail(value: string | null): string {
  if (!value) {
    return "—";
  }
  try {
    const parsed = JSON.parse(value) as unknown;
    if (Array.isArray(parsed)) {
      return parsed.join("、");
    }
    if (parsed && typeof parsed === "object") {
      return Object.entries(parsed as Record<string, unknown>)
        .map(([key, item]) => `${key}: ${String(item ?? "—")}`)
        .join(" · ");
    }
    return String(parsed);
  } catch {
    return value;
  }
}

export function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
