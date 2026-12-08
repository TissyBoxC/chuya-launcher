package com.chuya.chuyaguard;

import java.util.HashMap;
import java.util.Map;

/**
 * Dependency-free contract test for {@link GuardConfig}.
 *
 * <p>This intentionally avoids a test framework so the build can be verified
 * in an offline environment with only the Minecraft/NeoForge cache present.</p>
 */
public final class GuardConfigSelfTest {
    private static int checks;

    private GuardConfigSelfTest() {}

    public static void main(String[] args) {
        int checks = run();
        System.out.println("PASS: " + checks + " GuardConfig contract checks");
    }

    static int run() {
        checks = 0;
        isInertWithoutServerHost();
        defaultsToForcedModeWhenHostIsProvided();
        acceptsHostWithPortAndClampsRetryDelay();
        supportsBracketedIpv6Endpoint();
        explicitFalseDisablesGuardEvenWithHost();
        copiesLauncherMultiplayerScreenPolicy();
        rejectsMalformedPortAndNormalisesHost();
        honorsBooleanAliasesAndDelayFloor();
        forceConnectDefaultsToLegacyAutoReconnect();
        forceConnectCanBeDecoupledFromRetry();
        return checks;
    }

    private static void isInertWithoutServerHost() {
        GuardConfig config = GuardConfig.from(new HashMap<String, String>()::get);
        check(!config.enabled(), "guard must be inert without a host");
        equal("", config.serverHost(), "empty host");
        equal(25565, config.serverPort(), "default port");
        equal("初芽", config.serverName(), "default server name");
    }

    private static void defaultsToForcedModeWhenHostIsProvided() {
        Map<String, String> values = new HashMap<>();
        values.put(GuardConfig.HOST_PROPERTY, "mc.chuya.test");
        values.put(GuardConfig.PORT_PROPERTY, "25570");

        GuardConfig config = GuardConfig.from(values::get);
        check(config.enabled(), "host enables forced mode by default");
        check(config.autoReconnect(), "auto reconnect defaults on");
        check(config.forceConnect(), "force connect follows auto reconnect by default");
        check(config.exitOnPause(), "pause-exit defaults on");
        check(!config.allowMultiplayerScreen(), "multiplayer screen defaults closed in forced mode");
        equal("mc.chuya.test", config.serverHost(), "host");
        equal(25570, config.serverPort(), "port");
    }

    private static void acceptsHostWithPortAndClampsRetryDelay() {
        Map<String, String> values = new HashMap<>();
        values.put(GuardConfig.HOST_PROPERTY, "mc.chuya.test:25571");
        values.put(GuardConfig.RECONNECT_DELAY_PROPERTY, "999");
        values.put(GuardConfig.SERVER_NAME_PROPERTY, "  初芽  ");

        GuardConfig config = GuardConfig.from(values::get);
        equal("mc.chuya.test", config.serverHost(), "embedded host");
        equal(25571, config.serverPort(), "embedded port");
        equal(120, config.reconnectDelaySeconds(), "delay upper clamp");
        equal("初芽", config.serverName(), "trimmed server name");
    }

    private static void supportsBracketedIpv6Endpoint() {
        Map<String, String> values = new HashMap<>();
        values.put(GuardConfig.HOST_PROPERTY, "[::1]:25572");

        GuardConfig config = GuardConfig.from(values::get);
        equal("::1", config.serverHost(), "IPv6 host");
        equal(25572, config.serverPort(), "IPv6 port");
        check(config.enabled(), "IPv6 host enables guard");
    }

    private static void explicitFalseDisablesGuardEvenWithHost() {
        Map<String, String> values = new HashMap<>();
        values.put(GuardConfig.HOST_PROPERTY, "mc.chuya.test");
        values.put(GuardConfig.AUTO_RECONNECT_PROPERTY, "false");
        values.put(GuardConfig.EXIT_ON_PAUSE_PROPERTY, "false");
        values.put(GuardConfig.ALLOW_MULTIPLAYER_SCREEN_PROPERTY, "true");

        GuardConfig config = GuardConfig.from(values::get);
        check(!config.enabled(), "explicit false disables guard");
        equal("mc.chuya.test", config.serverHost(), "host remains readable");
    }

    private static void copiesLauncherMultiplayerScreenPolicy() {
        Map<String, String> values = new HashMap<>();
        values.put(GuardConfig.HOST_PROPERTY, "mc.chuya.test");
        values.put(GuardConfig.ALLOW_MULTIPLAYER_SCREEN_PROPERTY, "true");

        GuardConfig allowed = GuardConfig.from(values::get);
        check(allowed.allowMultiplayerScreen(), "explicit true allows the multiplayer screen");

        values.put(GuardConfig.ALLOW_MULTIPLAYER_SCREEN_PROPERTY, "off");
        GuardConfig blocked = GuardConfig.from(values::get);
        check(!blocked.allowMultiplayerScreen(), "off blocks the multiplayer screen");
    }

    private static void rejectsMalformedPortAndNormalisesHost() {
        Map<String, String> values = new HashMap<>();
        values.put(GuardConfig.HOST_PROPERTY, "  mc.chuya.test.  ");
        values.put(GuardConfig.PORT_PROPERTY, "not-a-port");

        GuardConfig config = GuardConfig.from(values::get);
        equal("mc.chuya.test", config.serverHost(), "trailing dots removed");
        equal(25565, config.serverPort(), "malformed port falls back");
    }

    private static void honorsBooleanAliasesAndDelayFloor() {
        Map<String, String> values = new HashMap<>();
        values.put(GuardConfig.HOST_PROPERTY, "mc.chuya.test");
        values.put(GuardConfig.AUTO_RECONNECT_PROPERTY, "YES");
        values.put(GuardConfig.EXIT_ON_PAUSE_PROPERTY, "0");
        values.put(GuardConfig.RECONNECT_DELAY_PROPERTY, "-12");

        GuardConfig config = GuardConfig.from(values::get);
        check(config.autoReconnect(), "YES is true");
        check(!config.exitOnPause(), "0 is false");
        check(config.enabled(), "one enabled policy is sufficient");
        equal(1, config.reconnectDelaySeconds(), "delay lower clamp");
    }

    private static void forceConnectDefaultsToLegacyAutoReconnect() {
        Map<String, String> values = new HashMap<>();
        values.put(GuardConfig.HOST_PROPERTY, "mc.chuya.test");
        values.put(GuardConfig.AUTO_RECONNECT_PROPERTY, "false");
        values.put(GuardConfig.EXIT_ON_PAUSE_PROPERTY, "true");
        values.put(GuardConfig.ALLOW_MULTIPLAYER_SCREEN_PROPERTY, "false");

        GuardConfig legacy = GuardConfig.from(values::get);
        check(!legacy.forceConnect(), "legacy autoReconnect=false does not force startup");
        check(legacy.enabled(), "multiplayer lock still enables the guard");
        check(!legacy.directConnectOnStartup(), "legacy fallback disables startup join");
        check(legacy.stopOnPause(), "pause exit remains independent of retry");
        check(legacy.blockMultiplayerScreen(), "multiplayer lock remains independent of retry");
        check(legacy.suppressConnectEscape(), "connect escape remains independent of retry");
    }

    private static void forceConnectCanBeDecoupledFromRetry() {
        Map<String, String> values = new HashMap<>();
        values.put(GuardConfig.HOST_PROPERTY, "mc.chuya.test");
        values.put(GuardConfig.FORCE_CONNECT_PROPERTY, "true");
        values.put(GuardConfig.AUTO_RECONNECT_PROPERTY, "false");
        values.put(GuardConfig.ALLOW_MULTIPLAYER_SCREEN_PROPERTY, "false");

        GuardConfig forcedOnce = GuardConfig.from(values::get);
        check(forcedOnce.forceConnect(), "forceConnect is independent");
        check(!forcedOnce.autoReconnect(), "retry can stay disabled");
        check(forcedOnce.directConnectOnStartup(), "forced startup join is enabled");
        check(!forcedOnce.autoRetryOnDisconnect(), "forced startup does not imply retry");
        check(forcedOnce.blockMultiplayerScreen(), "multiplayer lock stays active");

        values.put(GuardConfig.FORCE_CONNECT_PROPERTY, "false");
        values.put(GuardConfig.AUTO_RECONNECT_PROPERTY, "true");
        GuardConfig retryOnly = GuardConfig.from(values::get);
        check(!retryOnly.directConnectOnStartup(), "retry does not imply startup join");
        check(retryOnly.autoRetryOnDisconnect(), "retry remains enabled");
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
