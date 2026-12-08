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
        configAddressOverridesLegacyProperties();
        configFallsBackToLegacyWhenAddressIsBlank();
        blankAddressUsesLegacyBehaviourSwitches();
        blankAddressWithoutLegacyHostStaysInert();
        configCanDisableGuardEvenWithLegacyHost();
        configAddressParsingIsSharedWithLegacy();
        configValuesAreClampedAndDefaulted();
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

    private static void configAddressOverridesLegacyProperties() {
        Map<String, String> legacy = new HashMap<>();
        legacy.put(GuardConfig.HOST_PROPERTY, "legacy.example.com");
        legacy.put(GuardConfig.PORT_PROPERTY, "25565");
        legacy.put(GuardConfig.SERVER_NAME_PROPERTY, "旧服");

        GuardConfig config = GuardConfig.fromConfig(
                true,
                "mc.config.test:25580",
                "配置服",
                true,
                false,
                7,
                false,
                true,
                legacy::get);

        equal("mc.config.test", config.serverHost(), "config host wins");
        equal(25580, config.serverPort(), "config port wins");
        equal("配置服", config.serverName(), "config name wins");
        check(config.forceConnect(), "autoConnect maps to forceConnect");
        check(!config.autoReconnect(), "config autoReconnect wins");
        check(!config.exitOnPause(), "config exitOnPause wins");
        check(config.allowMultiplayerScreen(), "config multiplayer policy wins");
        equal(7, config.reconnectDelaySeconds(), "config delay wins");
        check(config.enabled(), "config address enables guard");
        equal("mc.config.test:25580", config.address(), "config address formatting");
    }

    private static void configFallsBackToLegacyWhenAddressIsBlank() {
        Map<String, String> legacy = new HashMap<>();
        legacy.put(GuardConfig.HOST_PROPERTY, "legacy.example.com:25570");
        legacy.put(GuardConfig.SERVER_NAME_PROPERTY, "旧服");

        // The config file keeps its generated defaults; the launcher's
        // explicit policy must still win because serverAddress is blank.
        GuardConfig config = GuardConfig.fromConfig(
                true,
                "   ",
                "初芽",
                true,
                false,
                5,
                false,
                true,
                legacy::get);

        equal("legacy.example.com", config.serverHost(), "blank config address falls back to legacy host");
        equal(25570, config.serverPort(), "legacy embedded port is preserved");
        equal("旧服", config.serverName(), "legacy server name wins when address is blank");
        check(config.enabled(), "legacy host still enables guard");
        check(config.directConnectOnStartup(), "legacy host defaults still force startup join");
        check(config.autoRetryOnDisconnect(), "legacy defaults still allow retry");
        check(!config.allowMultiplayerScreen(), "legacy defaults still lock multiplayer");
    }

    private static void blankAddressUsesLegacyBehaviourSwitches() {
        Map<String, String> legacy = new HashMap<>();
        legacy.put(GuardConfig.HOST_PROPERTY, "legacy.example.com");
        legacy.put(GuardConfig.PORT_PROPERTY, "25566");
        legacy.put(GuardConfig.FORCE_CONNECT_PROPERTY, "false");
        legacy.put(GuardConfig.AUTO_RECONNECT_PROPERTY, "false");
        legacy.put(GuardConfig.EXIT_ON_PAUSE_PROPERTY, "false");
        legacy.put(GuardConfig.ALLOW_MULTIPLAYER_SCREEN_PROPERTY, "true");
        legacy.put(GuardConfig.RECONNECT_DELAY_PROPERTY, "17");
        legacy.put(GuardConfig.SERVER_NAME_PROPERTY, "旧服");

        // Every config value below contradicts the legacy policy.  With a
        // blank serverAddress none of them may leak through.
        GuardConfig config = GuardConfig.fromConfig(
                true,
                "",
                "初芽",
                true,
                true,
                3,
                true,
                false,
                legacy::get);

        equal("legacy.example.com", config.serverHost(), "legacy host wins");
        equal(25566, config.serverPort(), "legacy port wins");
        equal("旧服", config.serverName(), "legacy name wins");
        equal(17, config.reconnectDelaySeconds(), "legacy delay wins");
        check(!config.forceConnect(), "legacy forceConnect=false wins over config autoConnect");
        check(!config.autoReconnect(), "legacy autoReconnect=false wins");
        check(!config.exitOnPause(), "legacy exitOnPause=false wins");
        check(config.allowMultiplayerScreen(), "legacy allowMultiplayerScreen=true wins");
        check(!config.directConnectOnStartup(), "no startup join from legacy policy");
        check(!config.autoRetryOnDisconnect(), "no retry from legacy policy");
        check(!config.stopOnPause(), "no pause stop from legacy policy");
        check(!config.blockMultiplayerScreen(), "multiplayer stays open from legacy policy");
        check(!config.suppressConnectEscape(), "connect escape stays available");
        check(!config.enabled(), "all-relaxed legacy policy keeps the guard inert");
    }

    private static void blankAddressWithoutLegacyHostStaysInert() {
        Map<String, String> legacy = new HashMap<>();
        legacy.put(GuardConfig.FORCE_CONNECT_PROPERTY, "true");
        legacy.put(GuardConfig.AUTO_RECONNECT_PROPERTY, "true");

        GuardConfig config = GuardConfig.fromConfig(
                true,
                "  ",
                "初芽",
                true,
                true,
                5,
                true,
                false,
                legacy::get);

        equal("", config.serverHost(), "no host without config address or legacy host");
        check(!config.enabled(), "guard is inert without any host");
        check(!config.directConnectOnStartup(), "no startup join without a host");
    }

    private static void configCanDisableGuardEvenWithLegacyHost() {
        Map<String, String> legacy = new HashMap<>();
        legacy.put(GuardConfig.HOST_PROPERTY, "legacy.example.com");

        GuardConfig config = GuardConfig.fromConfig(
                false,
                "mc.config.test",
                "配置服",
                true,
                true,
                5,
                true,
                false,
                legacy::get);

        equal("", config.serverHost(), "disabled config clears host");
        check(!config.enabled(), "disabled config is inert even with a legacy host");
        check(!config.directConnectOnStartup(), "disabled config does not auto-join");
        check(!config.autoRetryOnDisconnect(), "disabled config does not retry");
        check(!config.blockMultiplayerScreen(), "disabled config does not block multiplayer");
        check(!config.stopOnPause(), "disabled config does not stop on pause");
        equal("配置服", config.serverName(), "disabled config still retains a readable name");
    }

    private static void configAddressParsingIsSharedWithLegacy() {
        GuardConfig plain = GuardConfig.fromConfig(
                true, "  config.example.com.  ", "初芽", true, true, 5, true, false, key -> null);
        equal("config.example.com", plain.serverHost(), "config host is trimmed and de-dotted");
        equal(25565, plain.serverPort(), "config host without port uses default port");
        check(plain.enabled(), "plain config host enables guard");

        GuardConfig ipv6 = GuardConfig.fromConfig(
                true, "[2001:db8::1]:25590", "初芽", true, true, 5, true, false, key -> null);
        equal("2001:db8::1", ipv6.serverHost(), "bracketed IPv6 config host");
        equal(25590, ipv6.serverPort(), "bracketed IPv6 config port");
        equal("[2001:db8::1]:25590", ipv6.address(), "IPv6 display formatting");

        GuardConfig emptyPort = GuardConfig.fromConfig(
                true, "empty-port.example.com:", "初芽", true, true, 5, true, false, key -> null);
        equal("empty-port.example.com", emptyPort.serverHost(), "empty port suffix is removed");
        equal(25565, emptyPort.serverPort(), "empty port suffix uses default port");
    }

    private static void configValuesAreClampedAndDefaulted() {
        GuardConfig lowDelay = GuardConfig.fromConfig(
                true, "mc.example.com", "   ", true, true, -12, true, false, key -> null);
        equal(1, lowDelay.reconnectDelaySeconds(), "config delay floor");
        equal("初芽", lowDelay.serverName(), "blank config name falls back");

        GuardConfig highDelay = GuardConfig.fromConfig(
                true, "mc.example.com", "初芽", true, true, 999, true, false, key -> null);
        equal(120, highDelay.reconnectDelaySeconds(), "config delay ceiling");

        GuardConfig noAutoConnect = GuardConfig.fromConfig(
                true, "mc.example.com", "初芽", false, true, 5, false, true, key -> null);
        check(!noAutoConnect.forceConnect(), "autoConnect=false disables startup join");
        check(noAutoConnect.autoReconnect(), "retry remains independently enabled");
        check(!noAutoConnect.directConnectOnStartup(), "no startup join when autoConnect=false");

        GuardConfig fullyRelaxed = GuardConfig.fromConfig(
                true, "mc.example.com", "初芽", false, false, 5, false, true, key -> null);
        check(!fullyRelaxed.enabled(), "all relaxed policies make the guard inert");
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
