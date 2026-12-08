package com.chuya.chuyaguard;

import java.util.Locale;
import java.util.function.Function;

/**
 * Resolved, immutable behaviour contract for the guard.
 *
 * <p>Resolution order is deliberately explicit:</p>
 *
 * <ol>
 *   <li>{@code enabled=false} in {@code chuyaguard-common.toml} wins and makes
 *       the guard inert.</li>
 *   <li>A non-blank {@code serverAddress} makes the config file authoritative
 *       for the endpoint, name, delay and all four behaviour switches.</li>
 *   <li>A blank {@code serverAddress} falls back to the legacy
 *       {@code -Dchuya.*} properties <em>as a whole</em> - host, port, name,
 *       delay and every behaviour switch.  The generated TOML defaults must
 *       never override a launcher-supplied policy.</li>
 * </ol>
 *
 * <p>If neither source supplies a host, {@link #enabled()} is false and the
 * mod has no effect on menus or gameplay.</p>
 */
public record GuardConfig(
        String serverHost,
        int serverPort,
        boolean autoReconnect,
        boolean forceConnect,
        boolean exitOnPause,
        boolean allowMultiplayerScreen,
        int reconnectDelaySeconds,
        String serverName) {

    public static final String HOST_PROPERTY = "chuya.serverHost";
    public static final String PORT_PROPERTY = "chuya.serverPort";
    public static final String AUTO_RECONNECT_PROPERTY = "chuya.autoReconnect";
    public static final String FORCE_CONNECT_PROPERTY = "chuya.forceConnect";
    public static final String EXIT_ON_PAUSE_PROPERTY = "chuya.exitOnPause";
    public static final String ALLOW_MULTIPLAYER_SCREEN_PROPERTY = "chuya.allowMultiplayerScreen";
    public static final String RECONNECT_DELAY_PROPERTY = "chuya.reconnectDelaySeconds";
    public static final String SERVER_NAME_PROPERTY = "chuya.serverName";

    /**
     * Loads the effective configuration.  Safe to call before configs are
     * loaded during unit tests: it falls back to the legacy JVM properties.
     */
    public static GuardConfig load() {
        ChuyaGuardConfig.Snapshot snapshot = ChuyaGuardConfig.readIfLoaded();
        if (snapshot != null) {
            return fromConfig(snapshot, System::getProperty);
        }
        return from(System::getProperty);
    }

    static GuardConfig from(Function<String, String> properties) {
        Endpoint endpoint = parseEndpoint(properties.apply(HOST_PROPERTY), properties.apply(PORT_PROPERTY));
        boolean hasHost = !endpoint.host().isBlank();

        boolean autoReconnect = parseBoolean(properties.apply(AUTO_RECONNECT_PROPERTY), hasHost);
        // Legacy launchers only send autoReconnect. Keep that as the startup
        // default, while allowing launcher_core to opt into an independent
        // startup/retry policy later.
        boolean forceConnect = parseBoolean(properties.apply(FORCE_CONNECT_PROPERTY), autoReconnect);
        boolean exitOnPause = parseBoolean(properties.apply(EXIT_ON_PAUSE_PROPERTY), hasHost);
        boolean allowMultiplayerScreen =
                parseBoolean(properties.apply(ALLOW_MULTIPLAYER_SCREEN_PROPERTY), !hasHost);
        int delay = clamp(parseInt(properties.apply(RECONNECT_DELAY_PROPERTY), 5), 1, 120);
        String name = blankToDefault(properties.apply(SERVER_NAME_PROPERTY), "初芽");

        return new GuardConfig(
                endpoint.host(),
                endpoint.port(),
                autoReconnect,
                forceConnect,
                exitOnPause,
                allowMultiplayerScreen,
                delay,
                name);
    }

    /**
     * Pure-Java overload used by the configuration tests and by
     * {@link #load()}.  The config file's {@code autoConnect} maps to the
     * existing {@code forceConnect} field.
     *
     * <p>The config file is all-or-nothing: a non-blank {@code serverAddress}
     * makes every config value authoritative, while a blank address delegates
     * entirely to {@link #from(Function)} so the launcher's
     * {@code -Dchuya.*} policy is preserved verbatim.</p>
     */
    static GuardConfig fromConfig(
            boolean enabled,
            String serverAddress,
            String serverName,
            boolean autoConnect,
            boolean autoReconnect,
            int reconnectDelaySeconds,
            boolean exitOnPause,
            boolean allowMultiplayerScreen,
            Function<String, String> legacyProperties) {
        int delay = clamp(reconnectDelaySeconds, 1, 120);
        String name = blankToDefault(serverName, "初芽");

        if (!enabled) {
            // Explicit opt-out: keep the values readable for diagnostics but
            // clear the host so enabled() is false and no screen is touched.
            return new GuardConfig(
                    "",
                    25565,
                    autoReconnect,
                    autoConnect,
                    exitOnPause,
                    allowMultiplayerScreen,
                    delay,
                    name);
        }

        String address = serverAddress == null ? "" : serverAddress.trim();
        if (address.isEmpty()) {
            // NeoForge writes the TOML on first launch, so this branch is the
            // normal launcher path.  The generated defaults must not shadow
            // the launcher's explicit policy; fall back completely.
            return from(legacyProperties);
        }

        Endpoint endpoint = parseEndpoint(address, null);
        return new GuardConfig(
                endpoint.host(),
                endpoint.port(),
                autoReconnect,
                autoConnect,
                exitOnPause,
                allowMultiplayerScreen,
                delay,
                name);
    }

    private static GuardConfig fromConfig(
            ChuyaGuardConfig.Snapshot snapshot,
            Function<String, String> legacyProperties) {
        return fromConfig(
                snapshot.enabled(),
                snapshot.serverAddress(),
                snapshot.serverName(),
                snapshot.autoConnect(),
                snapshot.autoReconnect(),
                snapshot.reconnectDelaySeconds(),
                snapshot.exitOnPause(),
                snapshot.allowMultiplayerScreen(),
                legacyProperties);
    }

    public boolean enabled() {
        return !serverHost.isBlank()
                && (forceConnect || autoReconnect || exitOnPause || !allowMultiplayerScreen);
    }

    /** Whether the client should auto-join the configured server on startup. */
    public boolean directConnectOnStartup() {
        return enabled() && forceConnect;
    }

    /** Whether a failed/disconnected session should be retried automatically. */
    public boolean autoRetryOnDisconnect() {
        return enabled() && autoReconnect;
    }

    /** Whether the vanilla multiplayer server browser must never open. */
    public boolean blockMultiplayerScreen() {
        return enabled() && !allowMultiplayerScreen;
    }

    /**
     * Whether the connecting screen must not expose a cancel/ESC escape.
     *
     * <p>This is deliberately independent of {@link #autoReconnect()}; a
     * forced server-only launch may disable retries but still must not let the
     * player cancel the initial connection.</p>
     */
    public boolean suppressConnectEscape() {
        return enabled() && !allowMultiplayerScreen;
    }

    /** Whether ESC on the pause menu must stop the client. */
    public boolean stopOnPause() {
        return enabled() && exitOnPause;
    }

    /** Host and port formatted for the reconnect screen. */
    public String address() {
        if (serverHost.indexOf(':') >= 0 && !serverHost.startsWith("[")) {
            return "[" + serverHost + "]:" + serverPort;
        }
        return serverHost + ":" + serverPort;
    }

    private static Endpoint parseEndpoint(String rawHost, String rawPort) {
        String host = rawHost == null ? "" : rawHost.trim();
        int port = clamp(parseInt(rawPort, 25565), 1, 65535);

        if (host.startsWith("[")) {
            int closingBracket = host.indexOf(']');
            if (closingBracket > 0) {
                String suffix = host.substring(closingBracket + 1);
                if (suffix.startsWith(":")) {
                    port = clamp(parseInt(suffix.substring(1), port), 1, 65535);
                }
                host = host.substring(1, closingBracket);
            }
        } else {
            int firstColon = host.indexOf(':');
            int lastColon = host.lastIndexOf(':');
            if (firstColon > 0 && firstColon == lastColon) {
                String suffix = host.substring(lastColon + 1);
                int parsedPort = parseInt(suffix, -1);
                if (parsedPort > 0) {
                    port = clamp(parsedPort, 1, 65535);
                    host = host.substring(0, lastColon);
                } else if (suffix.isEmpty()) {
                    host = host.substring(0, lastColon);
                }
            }
        }

        return new Endpoint(stripTrailingDot(host), port);
    }

    private static String stripTrailingDot(String value) {
        String result = value.trim();
        while (result.endsWith(".")) {
            result = result.substring(0, result.length() - 1);
        }
        return result;
    }

    private static boolean parseBoolean(String value, boolean fallback) {
        if (value == null || value.isBlank()) {
            return fallback;
        }
        String normalized = value.trim().toLowerCase(Locale.ROOT);
        if (normalized.equals("true") || normalized.equals("1") || normalized.equals("yes") || normalized.equals("on")) {
            return true;
        }
        if (normalized.equals("false") || normalized.equals("0") || normalized.equals("no") || normalized.equals("off")) {
            return false;
        }
        return fallback;
    }

    private static int parseInt(String value, int fallback) {
        if (value == null || value.isBlank()) {
            return fallback;
        }
        try {
            return Integer.parseInt(value.trim());
        } catch (NumberFormatException ignored) {
            return fallback;
        }
    }

    private static int clamp(int value, int minimum, int maximum) {
        return Math.max(minimum, Math.min(maximum, value));
    }

    private static String blankToDefault(String value, String fallback) {
        return value == null || value.isBlank() ? fallback : value.trim();
    }

    private record Endpoint(String host, int port) {}
}
