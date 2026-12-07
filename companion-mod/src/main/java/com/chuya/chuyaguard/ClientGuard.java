package com.chuya.chuyaguard;

import com.mojang.logging.LogUtils;
import java.util.ArrayList;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.components.AbstractButton;
import net.minecraft.client.gui.components.events.GuiEventListener;
import net.minecraft.client.gui.screens.ConnectScreen;
import net.minecraft.client.gui.screens.DisconnectedScreen;
import net.minecraft.client.gui.screens.PauseScreen;
import net.minecraft.client.gui.screens.TitleScreen;
import net.minecraft.client.gui.screens.multiplayer.JoinMultiplayerScreen;
import net.neoforged.neoforge.client.event.ScreenEvent;
import net.neoforged.neoforge.common.NeoForge;
import org.slf4j.Logger;

/**
 * Client-only guard rail used by the Chuya launcher.
 *
 * <p>The launcher passes all behaviour through JVM system properties. If they
 * are absent this class does not register listeners and has no gameplay
 * effect.</p>
 */
public final class ClientGuard {
    private static final Logger LOGGER = LogUtils.getLogger();
    private static final int ESCAPE_KEY = 256;
    private static final RuntimeState STATE = new RuntimeState();
    private static GuardConfig config;
    private static boolean initialized;

    static final class RuntimeState {
        boolean disconnectedOnce;
    }

    private ClientGuard() {}

    public static void init() {
        if (initialized) {
            return;
        }
        initialized = true;
        config = GuardConfig.load();

        if (!config.enabled()) {
            LOGGER.info("[ChuyaGuard] No forced-server configuration found; guard is inert.");
            return;
        }

        NeoForge.EVENT_BUS.addListener(ClientGuard::onScreenOpening);
        NeoForge.EVENT_BUS.addListener(ClientGuard::onScreenInit);
        NeoForge.EVENT_BUS.addListener(ClientGuard::onKeyPressed);
        LOGGER.info(
                "[ChuyaGuard] Armed for {}:{} (forceConnect={}, autoReconnect={}, exitOnPause={}, allowMultiplayerScreen={}, retryDelay={}s).",
                config.serverHost(),
                config.serverPort(),
                config.forceConnect(),
                config.autoReconnect(),
                config.exitOnPause(),
                config.allowMultiplayerScreen(),
                config.reconnectDelaySeconds());
    }

    private static void onScreenOpening(ScreenEvent.Opening event) {
        applyScreenOpening(config, STATE, event, () -> Minecraft.getInstance().stop());
    }

    static void applyScreenOpening(
            GuardConfig config,
            RuntimeState state,
            ScreenEvent.Opening event,
            Runnable stopAction) {
        if (!config.enabled()) {
            return;
        }

        var next = event.getNewScreen();
        if (next instanceof PauseScreen pauseScreen && pauseScreen.showsPauseMenu() && config.stopOnPause()) {
            event.setCanceled(true);
            LOGGER.info("[ChuyaGuard] Pause menu intercepted; stopping Minecraft so the launcher can resume.");
            stopAction.run();
            return;
        }

        if (next instanceof TitleScreen) {
            if (config.directConnectOnStartup()) {
                event.setNewScreen(new ReconnectScreen(
                        config,
                        net.minecraft.network.chat.Component.translatable("chuyaguard.reconnect.initial"),
                        true,
                        config.autoRetryOnDisconnect()));
                return;
            }
            if (state.disconnectedOnce && config.blockMultiplayerScreen()) {
                // Reconnect is disabled, but the player must not fall back to
                // the vanilla title screen where they can quit the server
                // policy. Keep them on a non-dismissible hand-off screen.
                boolean retry = config.autoRetryOnDisconnect();
                event.setNewScreen(new ReconnectScreen(
                        config,
                        net.minecraft.network.chat.Component.translatable(retry
                                ? "chuyaguard.reconnect.initial"
                                : "chuyaguard.reconnect.retry_disabled"),
                        false,
                        retry));
                return;
            }
        }

        if (next instanceof DisconnectedScreen disconnectedScreen) {
            if (config.autoRetryOnDisconnect()) {
                state.disconnectedOnce = true;
                event.setNewScreen(new ReconnectScreen(
                        config,
                        disconnectedScreen.getNarrationMessage(),
                        false,
                        true));
                return;
            }
            if (config.blockMultiplayerScreen()) {
                state.disconnectedOnce = true;
                event.setNewScreen(new ReconnectScreen(
                        config,
                        disconnectedScreen.getNarrationMessage(),
                        false,
                        false));
                return;
            }
        }

        if (next instanceof JoinMultiplayerScreen && config.blockMultiplayerScreen()) {
            LOGGER.info("[ChuyaGuard] Multiplayer server browser is disabled by launcher policy.");
            event.setNewScreen(new ReconnectScreen(
                    config,
                    net.minecraft.network.chat.Component.translatable("chuyaguard.reconnect.multiplayer_blocked"),
                    false,
                    config.autoRetryOnDisconnect()));
        }
    }

    private static void onScreenInit(ScreenEvent.Init.Post event) {
        applyScreenInit(config, event);
    }

    static void applyScreenInit(GuardConfig config, ScreenEvent.Init.Post event) {
        if (!config.enabled()
                || !config.suppressConnectEscape()
                || !(event.getScreen() instanceof ConnectScreen)) {
            return;
        }

        // Vanilla exposes a Cancel button while connecting. The launcher's
        // contract is "join the server now", so remove that escape hatch.
        for (GuiEventListener listener : new ArrayList<>(event.getListenersList())) {
            if (listener instanceof AbstractButton) {
                event.removeListener(listener);
            }
        }
        LOGGER.debug("[ChuyaGuard] Removed cancel controls from the connecting screen.");
    }

    private static void onKeyPressed(ScreenEvent.KeyPressed.Pre event) {
        applyKeyPressed(config, event, () -> Minecraft.getInstance().stop());
    }

    static void applyKeyPressed(GuardConfig config, ScreenEvent.KeyPressed.Pre event, Runnable stopAction) {
        if (!config.enabled() || event.getKeyCode() != ESCAPE_KEY) {
            return;
        }
        if (event.getScreen() instanceof ConnectScreen && config.suppressConnectEscape()) {
            event.setCanceled(true);
            LOGGER.info("[ChuyaGuard] ESC pressed while connecting; stopping Minecraft.");
            stopAction.run();
        }
    }
}

