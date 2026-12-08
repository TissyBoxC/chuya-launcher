package com.chuya.chuyaguard;

import com.mojang.logging.LogUtils;
import java.lang.reflect.Field;
import java.util.ArrayList;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.components.AbstractButton;
import net.minecraft.client.gui.components.events.GuiEventListener;
import net.minecraft.client.gui.screens.ConnectScreen;
import net.minecraft.client.gui.screens.DisconnectedScreen;
import net.minecraft.client.gui.screens.PauseScreen;
import net.minecraft.client.gui.screens.TitleScreen;
import net.minecraft.client.gui.screens.multiplayer.JoinMultiplayerScreen;
import net.minecraft.network.DisconnectionDetails;
import net.minecraft.network.chat.Component;
import net.neoforged.neoforge.client.event.ScreenEvent;
import net.neoforged.neoforge.common.NeoForge;
import org.slf4j.Logger;

/**
 * Client-only guard rail used by the Chuya launcher and by manually installed
 * copies of the companion mod.
 *
 * <p>Behaviour is resolved by {@link GuardConfig}: a non-blank
 * {@code serverAddress} in {@code config/chuyaguard-common.toml} wins, and the
 * legacy launcher {@code -Dchuya.*} properties are the fallback.  With neither
 * source supplying a host the mod stays completely inert.</p>
 */
public final class ClientGuard {
    private static final Logger LOGGER = LogUtils.getLogger();
    private static final int ESCAPE_KEY = 256;
    private static final RuntimeState STATE = new RuntimeState();
    private static volatile GuardConfig config;
    private static boolean initialized;

    static final class RuntimeState {
        boolean disconnectedOnce;
    }

    private ClientGuard() {}

    /**
     * Registers the screen listeners once.  Listeners are registered even when
     * the current config is inert so a later config reload can enable the
     * guard without restarting the client.
     */
    public static void init() {
        if (initialized) {
            reload();
            return;
        }
        initialized = true;
        reload();

        NeoForge.EVENT_BUS.addListener(ClientGuard::onScreenOpening);
        NeoForge.EVENT_BUS.addListener(ClientGuard::onScreenInit);
        NeoForge.EVENT_BUS.addListener(ClientGuard::onKeyPressed);
    }

    /** Re-reads the config file / legacy properties after an in-game reload. */
    public static void reload() {
        config = GuardConfig.load();
        if (initialized) {
            logState(config);
        }
    }

    private static void logState(GuardConfig current) {
        if (current == null || !current.enabled()) {
            LOGGER.info("[ChuyaGuard] Guard is inert (no configured server address).");
            return;
        }
        LOGGER.info(
                "[ChuyaGuard] Armed for {} (autoConnect={}, autoReconnect={}, exitOnPause={}, allowMultiplayerScreen={}, retryDelay={}s).",
                current.address(),
                current.forceConnect(),
                current.autoReconnect(),
                current.exitOnPause(),
                current.allowMultiplayerScreen(),
                current.reconnectDelaySeconds());
    }

    private static void onScreenOpening(ScreenEvent.Opening event) {
        GuardConfig current = config;
        if (current == null) {
            return;
        }
        applyScreenOpening(current, STATE, event, () -> Minecraft.getInstance().stop());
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
                        ConnectionFailure.initial(Component.translatable("chuyaguard.reconnect.initial").getString()),
                        true,
                        config.autoRetryOnDisconnect()));
                return;
            }
            if (state.disconnectedOnce && config.blockMultiplayerScreen()) {
                // Reconnect is disabled, but the player must not fall back to
                // the vanilla title screen where they can quit the server
                // policy. Keep them on a non-dismissible hand-off screen.
                event.setNewScreen(new ReconnectScreen(
                        config,
                        ConnectionFailure.disconnected(),
                        false,
                        config.autoRetryOnDisconnect()));
                return;
            }
        }

        if (next instanceof DisconnectedScreen disconnectedScreen) {
            state.disconnectedOnce = true;
            ConnectionFailure failure = failureOf(disconnectedScreen);
            LOGGER.info(
                    "[ChuyaGuard] Disconnect classified as {}: {}",
                    failure.kind(),
                    failure.detail().isBlank() ? "(no detail)" : failure.detail());
            // Any active guard policy must own the disconnect screen.  This
            // includes the one-shot combination
            // forceConnect=true + autoReconnect=false + allowMultiplayerScreen=true:
            // the player must still see the classified reason and the manual
            // reconnect button instead of falling back to vanilla's menu.
            if (config.enabled()) {
                event.setNewScreen(new ReconnectScreen(
                        config,
                        failure,
                        false,
                        config.autoRetryOnDisconnect()));
            }
            return;
        }

        if (next instanceof JoinMultiplayerScreen && config.blockMultiplayerScreen()) {
            LOGGER.info("[ChuyaGuard] Multiplayer server browser is disabled by launcher policy.");
            event.setNewScreen(new ReconnectScreen(
                    config,
                    ConnectionFailure.policy(
                            Component.translatable("chuyaguard.reconnect.multiplayer_blocked").getString()),
                    false,
                    config.autoRetryOnDisconnect()));
        }
    }

    private static void onScreenInit(ScreenEvent.Init.Post event) {
        GuardConfig current = config;
        if (current == null) {
            return;
        }
        applyScreenInit(current, event);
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
        GuardConfig current = config;
        if (current == null) {
            return;
        }
        applyKeyPressed(current, event, () -> Minecraft.getInstance().stop());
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

    /**
     * Extracts the actual disconnect reason rather than the combined narration
     * text.  1.21.1 stores it in {@code DisconnectedScreen.details}; the
     * {@code reason} field fallback keeps the code robust across mappings.
     */
    static Component readDisconnectReason(DisconnectedScreen screen) {
        Object details = readField(screen, "details");
        if (details instanceof DisconnectionDetails disconnectionDetails) {
            Component reason = disconnectionDetails.reason();
            if (reason != null) {
                return reason;
            }
        }

        Object legacyReason = readField(screen, "reason");
        if (legacyReason instanceof Component component) {
            return component;
        }
        return screen.getNarrationMessage();
    }

    static ConnectionFailure failureOf(DisconnectedScreen screen) {
        return ConnectionFailure.classify(readDisconnectReason(screen).getString());
    }

    private static Object readField(Object target, String name) {
        Class<?> type = target.getClass();
        while (type != null) {
            try {
                Field field = type.getDeclaredField(name);
                field.setAccessible(true);
                return field.get(target);
            } catch (NoSuchFieldException ignored) {
                type = type.getSuperclass();
            } catch (ReflectiveOperationException | RuntimeException ignored) {
                return null;
            }
        }
        return null;
    }
}
