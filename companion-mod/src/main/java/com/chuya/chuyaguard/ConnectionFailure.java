package com.chuya.chuyaguard;

import java.util.Locale;

/**
 * Human-readable classification of a Minecraft disconnect / connect failure.
 *
 * <p>This class intentionally has no Minecraft dependency so its keyword
 * classification can be exercised by the offline self-test task.</p>
 */
public final class ConnectionFailure {
    public enum Kind {
        INITIAL("chuyaguard.failure.initial.title", "chuyaguard.failure.initial.advice", false),
        SERVER_OFFLINE("chuyaguard.failure.server_offline.title", "chuyaguard.failure.server_offline.advice", true),
        NETWORK("chuyaguard.failure.network.title", "chuyaguard.failure.network.advice", true),
        MAINTENANCE("chuyaguard.failure.maintenance.title", "chuyaguard.failure.maintenance.advice", true),
        VERSION_MISMATCH("chuyaguard.failure.version.title", "chuyaguard.failure.version.advice", true),
        AUTH_FAILED("chuyaguard.failure.auth.title", "chuyaguard.failure.auth.advice", true),
        SERVER_FULL("chuyaguard.failure.server_full.title", "chuyaguard.failure.server_full.advice", true),
        BANNED("chuyaguard.failure.banned.title", "chuyaguard.failure.banned.advice", true),
        DISCONNECTED("chuyaguard.failure.disconnected.title", "chuyaguard.failure.disconnected.advice", true),
        POLICY("chuyaguard.failure.policy.title", "chuyaguard.failure.policy.advice", false),
        UNKNOWN("chuyaguard.failure.unknown.title", "chuyaguard.failure.unknown.advice", true);

        private final String titleKey;
        private final String adviceKey;
        private final boolean failure;

        Kind(String titleKey, String adviceKey, boolean failure) {
            this.titleKey = titleKey;
            this.adviceKey = adviceKey;
            this.failure = failure;
        }

        public String titleKey() {
            return titleKey;
        }

        public String adviceKey() {
            return adviceKey;
        }

        public boolean isFailure() {
            return failure;
        }
    }

    private static final int MAX_DETAIL_LENGTH = 240;

    private final Kind kind;
    private final String detail;

    private ConnectionFailure(Kind kind, String detail) {
        this.kind = kind;
        this.detail = detail;
    }

    public static ConnectionFailure initial(String detail) {
        return new ConnectionFailure(Kind.INITIAL, clean(detail));
    }

    public static ConnectionFailure disconnected() {
        return new ConnectionFailure(Kind.DISCONNECTED, "");
    }

    public static ConnectionFailure policy(String detail) {
        return new ConnectionFailure(Kind.POLICY, clean(detail));
    }

    /**
     * Converts the raw text returned by {@code DisconnectionDetails.reason()}
     * (or a caught exception message) into a stable UI category.
     */
    public static ConnectionFailure classify(String rawDetail) {
        String detail = clean(rawDetail);
        String text = detail.toLowerCase(Locale.ROOT);

        if (containsAny(text,
                "you are banned", "banned from", "banned on this server",
                "封禁", "被封禁", "黑名单")) {
            return new ConnectionFailure(Kind.BANNED, detail);
        }

        if (containsAny(text,
                "server is full", "server full", "full server",
                "服务器已满", "服务器满", "人数已满")) {
            return new ConnectionFailure(Kind.SERVER_FULL, detail);
        }

        if (containsAny(text,
                "maintenance", "under maintenance", "server closed", "server is closed",
                "shutting down", "server shutdown", "server restart", "restarting",
                "still starting", "not accepting", "whitelist", "not whitelisted",
                "white-list", "white-listed", "server unavailable", "server is not available",
                "维护", "服务器关闭", "服务器已关闭", "停止服务", "重启",
                "白名单", "尚未开放", "暂未开放", "未开放", "正在启动")) {
            return new ConnectionFailure(Kind.MAINTENANCE, detail);
        }

        if (containsAny(text,
                "outdated", "incompatible", "version mismatch", "wrong version",
                "client version", "server version", "mod rejection", "mod rejections",
                "版本", "不兼容", "客户端过旧", "需要更新")) {
            return new ConnectionFailure(Kind.VERSION_MISMATCH, detail);
        }

        if (containsAny(text,
                "invalid session", "failed to verify username", "authentication",
                "auth server", "session server", "session expired",
                "登录", "验证", "会话", "认证")) {
            return new ConnectionFailure(Kind.AUTH_FAILED, detail);
        }

        if (containsAny(text,
                "connection refused", "refused", "no route to host",
                "cannot connect", "can't connect", "unable to connect", "could not connect",
                "failed to connect", "connect failed",
                "host is unreachable", "拒绝", "无法连接", "连接失败",
                "未启动", "没有启动", "服务器未开启", "服务器没开")) {
            return new ConnectionFailure(Kind.SERVER_OFFLINE, detail);
        }

        if (containsAny(text,
                "network is unreachable", "timed out", "timeout", "unknown host",
                "could not resolve", "name resolution", "connection reset", "socket",
                "network", "connection lost", "connection closed", "closed by remote host", "disconnected",
                "网络", "超时", "无法解析", "连接中断", "连接已断开", "断开连接")) {
            return new ConnectionFailure(Kind.NETWORK, detail);
        }

        return new ConnectionFailure(Kind.UNKNOWN, detail);
    }

    public Kind kind() {
        return kind;
    }

    public String detail() {
        return detail;
    }

    public String titleKey() {
        return kind.titleKey();
    }

    public String adviceKey() {
        return kind.adviceKey();
    }

    public boolean isFailure() {
        return kind.isFailure();
    }

    static String clean(String raw) {
        if (raw == null) {
            return "";
        }
        String value = raw
                .replaceAll("\\u00a7.", "")
                .replace('\n', ' ')
                .replace('\r', ' ')
                .replaceAll("\\s+", " ")
                .trim();
        if (value.length() > MAX_DETAIL_LENGTH) {
            value = value.substring(0, MAX_DETAIL_LENGTH - 1) + "…";
        }
        return value;
    }

    private static boolean containsAny(String text, String... needles) {
        for (String needle : needles) {
            if (text.contains(needle)) {
                return true;
            }
        }
        return false;
    }
}
