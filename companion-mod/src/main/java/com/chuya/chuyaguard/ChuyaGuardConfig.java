package com.chuya.chuyaguard;

import net.neoforged.neoforge.common.ModConfigSpec;

/**
 * NeoForge common configuration for the companion mod.
 *
 * <p>The launcher still passes the legacy {@code -Dchuya.*} properties.  A
 * non-blank {@code serverAddress} makes this file authoritative for the
 * endpoint, name, delay and all behaviour switches, which lets a player drop
 * the jar into a compatible NeoForge modpack and configure a server without
 * changing the launcher profile.  A blank {@code serverAddress} delegates the
 * whole policy back to the legacy properties, so generated defaults never
 * override a launcher-supplied policy.</p>
 */
public final class ChuyaGuardConfig {
    public static final ModConfigSpec SPEC;

    private static final ModConfigSpec.BooleanValue ENABLED;
    private static final ModConfigSpec.ConfigValue<String> SERVER_ADDRESS;
    private static final ModConfigSpec.ConfigValue<String> SERVER_NAME;
    private static final ModConfigSpec.BooleanValue AUTO_CONNECT;
    private static final ModConfigSpec.BooleanValue AUTO_RECONNECT;
    private static final ModConfigSpec.IntValue RECONNECT_DELAY_SECONDS;
    private static final ModConfigSpec.BooleanValue EXIT_ON_PAUSE;
    private static final ModConfigSpec.BooleanValue ALLOW_MULTIPLAYER_SCREEN;

    static {
        ModConfigSpec.Builder builder = new ModConfigSpec.Builder();

        ENABLED = builder
                .comment("是否启用初芽守护。关闭后不会自动连接、不会重连，也不会拦截多人菜单。")
                .translation("chuyaguard.configuration.enabled")
                .define("enabled", true);

        SERVER_ADDRESS = builder
                .comment(
                        "服务器地址，支持 host、host:port、[IPv6]:port 三种写法。",
                        "示例：mc.example.com:25565",
                        "留空时整体回退到启动器传入的全部 -Dchuya.* 参数（地址与四个行为开关）。",
                        "此值非空时，本文件是唯一权威来源，启动器参数不再生效。")
                .translation("chuyaguard.configuration.serverAddress")
                .define("serverAddress", "");

        SERVER_NAME = builder
                .comment("重连界面显示的服务器名称。")
                .translation("chuyaguard.configuration.serverName")
                .define("serverName", "初芽");

        AUTO_CONNECT = builder
                .comment("启动时是否自动连接 serverAddress。")
                .translation("chuyaguard.configuration.autoConnect")
                .define("autoConnect", true);

        AUTO_RECONNECT = builder
                .comment("连接失败或断线后是否自动重连。关闭后仍会显示“立即重连”按钮。")
                .translation("chuyaguard.configuration.autoReconnect")
                .define("autoReconnect", true);

        RECONNECT_DELAY_SECONDS = builder
                .comment("自动重连倒计时（秒），范围 1-120。")
                .translation("chuyaguard.configuration.reconnectDelaySeconds")
                .defineInRange("reconnectDelaySeconds", 5, 1, 120);

        EXIT_ON_PAUSE = builder
                .comment("游戏中按 ESC 是否直接退出游戏并返回启动器。")
                .translation("chuyaguard.configuration.exitOnPause")
                .define("exitOnPause", true);

        ALLOW_MULTIPLAYER_SCREEN = builder
                .comment("是否允许打开原版多人服务器列表。默认关闭，避免玩家绕开初芽服务器。")
                .translation("chuyaguard.configuration.allowMultiplayerScreen")
                .define("allowMultiplayerScreen", false);

        SPEC = builder.build();
    }

    private ChuyaGuardConfig() {}

    public static boolean isLoaded() {
        return SPEC.isLoaded();
    }

    static Snapshot readIfLoaded() {
        return isLoaded() ? read() : null;
    }

    private static Snapshot read() {
        return new Snapshot(
                ENABLED.get(),
                SERVER_ADDRESS.get(),
                SERVER_NAME.get(),
                AUTO_CONNECT.get(),
                AUTO_RECONNECT.get(),
                RECONNECT_DELAY_SECONDS.get(),
                EXIT_ON_PAUSE.get(),
                ALLOW_MULTIPLAYER_SCREEN.get());
    }

    record Snapshot(
            boolean enabled,
            String serverAddress,
            String serverName,
            boolean autoConnect,
            boolean autoReconnect,
            int reconnectDelaySeconds,
            boolean exitOnPause,
            boolean allowMultiplayerScreen) {}
}
