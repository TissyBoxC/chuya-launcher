package com.chuya.chuyaguard;

/**
 * Dependency-free checks for the disconnect-reason classifier used by the
 * retry screen.  Keeping these tests independent from Minecraft lets CI verify
 * the English and Chinese keyword tables without booting a client.
 */
public final class ConnectionFailureSelfTest {
    private static int checks;

    private ConnectionFailureSelfTest() {}

    static int run() {
        checks = 0;
        classifiesServerOffline();
        classifiesNetworkProblems();
        classifiesMaintenance();
        classifiesVersionMismatch();
        classifiesAuthenticationFailures();
        classifiesFullAndBannedServers();
        unknownFallbackKeepsDetail();
        initialAndPolicyAreInformational();
        cleansFormattingAndWhitespace();
        exposesTranslationKeys();
        return checks;
    }

    private static void classifiesServerOffline() {
        kind(ConnectionFailure.Kind.SERVER_OFFLINE,
                "java.net.ConnectException: Connection refused: no further information");
        kind(ConnectionFailure.Kind.SERVER_OFFLINE, "无法连接至服务器");
        kind(ConnectionFailure.Kind.SERVER_OFFLINE, "服务器未启动，请稍后再试");
        kind(ConnectionFailure.Kind.SERVER_OFFLINE, "Failed to connect to the server");
        kind(ConnectionFailure.Kind.SERVER_OFFLINE, "Unable to connect to server");
    }

    private static void classifiesNetworkProblems() {
        kind(ConnectionFailure.Kind.NETWORK, "java.net.SocketTimeoutException: Read timed out");
        kind(ConnectionFailure.Kind.NETWORK, "Unknown host mc.example.com");
        kind(ConnectionFailure.Kind.NETWORK, "网络连接已中断");
        kind(ConnectionFailure.Kind.NETWORK, "Connection reset by peer");
        kind(ConnectionFailure.Kind.NETWORK, "Network is unreachable");
        kind(ConnectionFailure.Kind.NETWORK, "Connection closed by remote host");
    }

    private static void classifiesMaintenance() {
        kind(ConnectionFailure.Kind.MAINTENANCE, "Server is under maintenance");
        kind(ConnectionFailure.Kind.MAINTENANCE, "服务器正在维护，请稍后再试");
        kind(ConnectionFailure.Kind.MAINTENANCE, "Server closed");
        kind(ConnectionFailure.Kind.MAINTENANCE, "You are not whitelisted on this server!");
        kind(ConnectionFailure.Kind.MAINTENANCE, "You are not white-listed on this server!");
        kind(ConnectionFailure.Kind.MAINTENANCE, "Server is still starting! Please wait.");
    }

    private static void classifiesVersionMismatch() {
        kind(ConnectionFailure.Kind.VERSION_MISMATCH, "Incompatible client! Please use 1.21.1");
        kind(ConnectionFailure.Kind.VERSION_MISMATCH, "客户端版本不匹配");
        kind(ConnectionFailure.Kind.VERSION_MISMATCH, "Mod rejections: chuyaguard");
    }

    private static void classifiesAuthenticationFailures() {
        kind(ConnectionFailure.Kind.AUTH_FAILED, "Failed to verify username!");
        kind(ConnectionFailure.Kind.AUTH_FAILED, "Invalid session");
        kind(ConnectionFailure.Kind.AUTH_FAILED, "登录验证失败");
        kind(ConnectionFailure.Kind.AUTH_FAILED, "Authentication servers are down");
    }

    private static void classifiesFullAndBannedServers() {
        kind(ConnectionFailure.Kind.SERVER_FULL, "The server is full");
        kind(ConnectionFailure.Kind.SERVER_FULL, "服务器已满");
        kind(ConnectionFailure.Kind.BANNED, "You are banned from this server");
        kind(ConnectionFailure.Kind.BANNED, "你已被封禁");
    }

    private static void unknownFallbackKeepsDetail() {
        ConnectionFailure failure = ConnectionFailure.classify("Something odd happened");
        check(failure.kind() == ConnectionFailure.Kind.UNKNOWN, "unknown reason falls back");
        equal("Something odd happened", failure.detail(), "unknown detail is preserved");
        check(failure.isFailure(), "unknown is still a failure");
    }

    private static void initialAndPolicyAreInformational() {
        ConnectionFailure initial = ConnectionFailure.initial("joining");
        check(initial.kind() == ConnectionFailure.Kind.INITIAL, "initial kind");
        equal("joining", initial.detail(), "initial detail");
        check(!initial.isFailure(), "initial is not a failure banner");

        ConnectionFailure policy = ConnectionFailure.policy("blocked");
        check(policy.kind() == ConnectionFailure.Kind.POLICY, "policy kind");
        equal("blocked", policy.detail(), "policy detail");
        check(!policy.isFailure(), "policy is not a failure banner");

        ConnectionFailure disconnected = ConnectionFailure.disconnected();
        check(disconnected.kind() == ConnectionFailure.Kind.DISCONNECTED, "disconnected kind");
        check(disconnected.isFailure(), "disconnected is a failure");
    }

    private static void cleansFormattingAndWhitespace() {
        ConnectionFailure failure = ConnectionFailure.classify("§cConnection   refused\nplease retry");
        equal("Connection refused please retry", failure.detail(), "formatting and whitespace cleaned");
        check(failure.kind() == ConnectionFailure.Kind.SERVER_OFFLINE, "cleaned text still classifies");

        StringBuilder longText = new StringBuilder();
        for (int index = 0; index < 300; index++) {
            longText.append('x');
        }
        ConnectionFailure truncated = ConnectionFailure.classify(longText.toString());
        check(truncated.detail().length() <= 240, "detail length is capped");
        check(truncated.detail().endsWith("…"), "truncated detail ends with an ellipsis");
    }

    private static void exposesTranslationKeys() {
        for (ConnectionFailure.Kind kind : ConnectionFailure.Kind.values()) {
            check(kind.titleKey().startsWith("chuyaguard.failure."), kind + " title key prefix");
            check(kind.adviceKey().startsWith("chuyaguard.failure."), kind + " advice key prefix");
            check(kind.titleKey().endsWith(".title"), kind + " title key suffix");
            check(kind.adviceKey().endsWith(".advice"), kind + " advice key suffix");
        }
    }

    private static void kind(ConnectionFailure.Kind expected, String detail) {
        ConnectionFailure failure = ConnectionFailure.classify(detail);
        check(failure.kind() == expected,
                "expected " + expected + " for <" + detail + "> but was " + failure.kind());
    }

    private static void equal(Object expected, Object actual, String label) {
        checks++;
        if (!expected.equals(actual)) {
            throw new AssertionError(label + ": expected <" + expected + "> but was <" + actual + ">");
        }
    }

    private static void check(boolean condition, String label) {
        checks++;
        if (!condition) {
            throw new AssertionError(label);
        }
    }
}
