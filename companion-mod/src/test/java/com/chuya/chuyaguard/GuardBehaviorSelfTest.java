package com.chuya.chuyaguard;

import java.lang.reflect.Constructor;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.components.events.GuiEventListener;
import net.minecraft.client.gui.screens.ConnectScreen;
import net.minecraft.client.gui.screens.DisconnectedScreen;
import net.minecraft.client.gui.screens.PauseScreen;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.gui.screens.TitleScreen;
import net.minecraft.client.gui.screens.multiplayer.JoinMultiplayerScreen;
import net.minecraft.network.chat.CommonComponents;
import net.minecraft.network.chat.Component;
import net.neoforged.neoforge.client.event.ScreenEvent;

/**
 * Dependency-free behavioural coverage for the launcher policy combinations.
 *
 * <p>The test drives the same {@link ClientGuard#applyScreenOpening} method the
 * client uses, with real vanilla screen instances, so the autoReconnect
 * coupling cannot silently come back.</p>
 */
public final class GuardBehaviorSelfTest {
    private static int checks;

    private GuardBehaviorSelfTest() {}

    static int run() {
        checks = 0;
        defaultCombination();
        retryDisabledStillBlocksMultiplayer();
        retryDisabledExitOnPause();
        allowMultiplayerIsNotBlocked();
        forceConnectIsIndependentFromRetry();
        connectScreenHardening();
        noHostIsInert();
        disconnectFailureReasonsAreClassified();
        manualRetryButtonExistsWhenAutoRetryDisabled();
        initialScreenUsesConnectNowLabelAndFitsCompactLayout();
        disconnectReasonExtractionSkipsNarrationTitle();
        return checks;
    }

    private static void defaultCombination() {
        GuardConfig config = config(GuardConfig.HOST_PROPERTY, "mc.chuya.test");
        ClientGuard.RuntimeState state = new ClientGuard.RuntimeState();

        check(config.enabled(), "A: default host enables the guard");
        check(config.forceConnect(), "A: startup join defaults on");
        check(config.autoReconnect(), "A: retry defaults on");
        check(config.exitOnPause(), "A: pause exit defaults on");
        check(!config.allowMultiplayerScreen(), "A: multiplayer is locked");
        check(config.directConnectOnStartup(), "A: startup decision");
        check(config.autoRetryOnDisconnect(), "A: retry decision");
        check(config.blockMultiplayerScreen(), "A: multiplayer block decision");
        check(config.suppressConnectEscape(), "A: connect escape suppression");
        check(config.stopOnPause(), "A: pause stop decision");

        Screen initial = open(config, state, new TitleScreen(), new AtomicInteger());
        check(initial instanceof ReconnectScreen, "A: title replaced by initial reconnect");
        check(((ReconnectScreen) initial).isInitialConnection(), "A: initial reconnect flag");
        check(((ReconnectScreen) initial).isAutoRetryEnabled(), "A: initial reconnect retries");
        check(((ReconnectScreen) initial).willAttemptConnection(), "A: initial reconnect attempts connection");

        Screen join = open(config, state, new JoinMultiplayerScreen(null), new AtomicInteger());
        check(join instanceof ReconnectScreen, "A: multiplayer screen replaced");
        check(((ReconnectScreen) join).isAutoRetryEnabled(), "A: multiplayer block retries");

        Screen disconnected = open(config, state, disconnectedScreen(), new AtomicInteger());
        check(disconnected instanceof ReconnectScreen, "A: disconnect screen replaced");
        check(((ReconnectScreen) disconnected).isAutoRetryEnabled(), "A: disconnect retries");
        check(state.disconnectedOnce, "A: disconnect state recorded");

        AtomicInteger stops = new AtomicInteger();
        ScreenEvent.Opening pause = opening(new PauseScreen(true));
        ClientGuard.applyScreenOpening(config, state, pause, stops::incrementAndGet);
        check(pause.isCanceled(), "A: pause menu canceled");
        equal(1, stops.get(), "A: pause stops Minecraft");
    }

    private static void retryDisabledStillBlocksMultiplayer() {
        GuardConfig config = config(
                GuardConfig.HOST_PROPERTY, "mc.chuya.test",
                GuardConfig.AUTO_RECONNECT_PROPERTY, "false",
                GuardConfig.EXIT_ON_PAUSE_PROPERTY, "false",
                GuardConfig.ALLOW_MULTIPLAYER_SCREEN_PROPERTY, "false");
        ClientGuard.RuntimeState state = new ClientGuard.RuntimeState();

        check(config.enabled(), "B: multiplayer lock keeps the guard active");
        check(!config.forceConnect(), "B: startup join follows legacy retry flag");
        check(!config.autoReconnect(), "B: retry is off");
        check(!config.exitOnPause(), "B: pause exit is separately off");
        check(config.blockMultiplayerScreen(), "B: multiplayer is still blocked");
        check(config.suppressConnectEscape(), "B: connect escape is still suppressed");
        check(!config.autoRetryOnDisconnect(), "B: disconnect does not retry");
        check(!config.directConnectOnStartup(), "B: no startup join without forceConnect");

        Screen title = new TitleScreen();
        check(open(config, state, title, new AtomicInteger()) == title,
                "B: initial title is not auto-joined");

        Screen join = open(config, state, new JoinMultiplayerScreen(null), new AtomicInteger());
        check(join instanceof ReconnectScreen, "B: multiplayer screen replaced");
        check(!((ReconnectScreen) join).isAutoRetryEnabled(), "B: multiplayer block does not retry");
        check(!((ReconnectScreen) join).willAttemptConnection(), "B: multiplayer block does not connect");

        Screen disconnected = open(config, state, disconnectedScreen(), new AtomicInteger());
        check(disconnected instanceof ReconnectScreen, "B: disconnect screen replaced");
        check(!((ReconnectScreen) disconnected).isAutoRetryEnabled(), "B: disconnect screen does not retry");
        check(state.disconnectedOnce, "B: disconnect state recorded");

        Screen afterDisconnect = open(config, state, new TitleScreen(), new AtomicInteger());
        check(afterDisconnect instanceof ReconnectScreen, "B: post-disconnect title is trapped");
        check(!((ReconnectScreen) afterDisconnect).isAutoRetryEnabled(),
                "B: post-disconnect trap does not retry");

        AtomicInteger stops = new AtomicInteger();
        ScreenEvent.Opening pause = opening(new PauseScreen(true));
        ClientGuard.applyScreenOpening(config, state, pause, stops::incrementAndGet);
        check(!pause.isCanceled(), "B: pause is not canceled when exitOnPause=false");
        equal(0, stops.get(), "B: pause does not stop when exitOnPause=false");

        GuardConfig forced = config(
                GuardConfig.HOST_PROPERTY, "mc.chuya.test",
                GuardConfig.FORCE_CONNECT_PROPERTY, "true",
                GuardConfig.AUTO_RECONNECT_PROPERTY, "false",
                GuardConfig.EXIT_ON_PAUSE_PROPERTY, "false",
                GuardConfig.ALLOW_MULTIPLAYER_SCREEN_PROPERTY, "false");
        ClientGuard.RuntimeState forcedState = new ClientGuard.RuntimeState();
        Screen forcedInitial = open(forced, forcedState, new TitleScreen(), new AtomicInteger());
        check(forcedInitial instanceof ReconnectScreen, "B-forced: startup join is forced");
        check(((ReconnectScreen) forcedInitial).isInitialConnection(), "B-forced: initial reconnect flag");
        check(!((ReconnectScreen) forcedInitial).isAutoRetryEnabled(),
                "B-forced: startup join still does not retry");
        check(((ReconnectScreen) forcedInitial).willAttemptConnection(),
                "B-forced: initial join still attempts one connection");
        Screen forcedDisconnect = open(forced, forcedState, disconnectedScreen(), new AtomicInteger());
        check(forcedDisconnect instanceof ReconnectScreen, "B-forced: disconnect is trapped");
        check(!((ReconnectScreen) forcedDisconnect).isAutoRetryEnabled(),
                "B-forced: disconnect does not retry");
    }

    private static void retryDisabledExitOnPause() {
        GuardConfig config = config(
                GuardConfig.HOST_PROPERTY, "mc.chuya.test",
                GuardConfig.AUTO_RECONNECT_PROPERTY, "false",
                GuardConfig.EXIT_ON_PAUSE_PROPERTY, "true");
        ClientGuard.RuntimeState state = new ClientGuard.RuntimeState();

        check(config.enabled(), "C: exitOnPause keeps the guard active");
        check(!config.autoReconnect(), "C: retry is off");
        check(config.exitOnPause(), "C: pause exit is on");
        check(config.stopOnPause(), "C: pause stop decision is independent of retry");
        check(config.blockMultiplayerScreen(), "C: default multiplayer lock remains");
        check(config.suppressConnectEscape(), "C: connect escape remains suppressed");
        check(!config.autoRetryOnDisconnect(), "C: disconnect does not retry");

        AtomicInteger stops = new AtomicInteger();
        ScreenEvent.Opening pause = opening(new PauseScreen(true));
        ClientGuard.applyScreenOpening(config, state, pause, stops::incrementAndGet);
        check(pause.isCanceled(), "C: pause menu canceled");
        equal(1, stops.get(), "C: pause stops Minecraft without retry");

        Screen disconnected = open(config, state, disconnectedScreen(), new AtomicInteger());
        check(disconnected instanceof ReconnectScreen, "C: disconnect is trapped");
        check(!((ReconnectScreen) disconnected).isAutoRetryEnabled(),
                "C: disconnect does not retry");

        GuardConfig allowed = config(
                GuardConfig.HOST_PROPERTY, "mc.chuya.test",
                GuardConfig.AUTO_RECONNECT_PROPERTY, "false",
                GuardConfig.EXIT_ON_PAUSE_PROPERTY, "true",
                GuardConfig.ALLOW_MULTIPLAYER_SCREEN_PROPERTY, "true");
        AtomicInteger allowedStops = new AtomicInteger();
        ScreenEvent.Opening allowedPause = opening(new PauseScreen(true));
        ClientGuard.applyScreenOpening(allowed, new ClientGuard.RuntimeState(),
                allowedPause, allowedStops::incrementAndGet);
        check(allowedPause.isCanceled(), "C: pause exit is independent of multiplayer policy");
        equal(1, allowedStops.get(), "C: pause stop is independent of multiplayer policy");
    }

    private static void allowMultiplayerIsNotBlocked() {
        GuardConfig legacy = config(
                GuardConfig.HOST_PROPERTY, "mc.chuya.test",
                GuardConfig.ALLOW_MULTIPLAYER_SCREEN_PROPERTY, "true");
        check(legacy.enabled(), "D: retry default keeps the guard active");
        check(legacy.allowMultiplayerScreen(), "D: multiplayer is allowed");
        check(!legacy.blockMultiplayerScreen(), "D: multiplayer block decision is false");
        check(!legacy.suppressConnectEscape(), "D: connect escape is not suppressed");

        Screen join = new JoinMultiplayerScreen(null);
        check(open(legacy, new ClientGuard.RuntimeState(), join, new AtomicInteger()) == join,
                "D: multiplayer screen is not replaced");

        GuardConfig noRetry = config(
                GuardConfig.HOST_PROPERTY, "mc.chuya.test",
                GuardConfig.AUTO_RECONNECT_PROPERTY, "false",
                GuardConfig.EXIT_ON_PAUSE_PROPERTY, "true",
                GuardConfig.ALLOW_MULTIPLAYER_SCREEN_PROPERTY, "true");
        check(noRetry.enabled(), "D-noRetry: exitOnPause keeps the guard active");
        check(!noRetry.blockMultiplayerScreen(), "D-noRetry: multiplayer is not blocked");
        check(!noRetry.suppressConnectEscape(), "D-noRetry: connect escape is not suppressed");
        Screen noRetryJoin = new JoinMultiplayerScreen(null);
        check(open(noRetry, new ClientGuard.RuntimeState(), noRetryJoin, new AtomicInteger()) == noRetryJoin,
                "D-noRetry: multiplayer screen is not replaced");

        GuardConfig inert = config(
                GuardConfig.HOST_PROPERTY, "mc.chuya.test",
                GuardConfig.AUTO_RECONNECT_PROPERTY, "false",
                GuardConfig.EXIT_ON_PAUSE_PROPERTY, "false",
                GuardConfig.ALLOW_MULTIPLAYER_SCREEN_PROPERTY, "true");
        check(!inert.enabled(), "D-inert: all policies off means the guard is inert");
        Screen inertJoin = new JoinMultiplayerScreen(null);
        check(open(inert, new ClientGuard.RuntimeState(), inertJoin, new AtomicInteger()) == inertJoin,
                "D-inert: inert guard leaves the multiplayer screen alone");
    }

    private static void forceConnectIsIndependentFromRetry() {
        GuardConfig forcedOnce = config(
                GuardConfig.HOST_PROPERTY, "mc.chuya.test",
                GuardConfig.FORCE_CONNECT_PROPERTY, "true",
                GuardConfig.AUTO_RECONNECT_PROPERTY, "false",
                GuardConfig.EXIT_ON_PAUSE_PROPERTY, "false",
                GuardConfig.ALLOW_MULTIPLAYER_SCREEN_PROPERTY, "false");
        check(forcedOnce.directConnectOnStartup(), "E: forceConnect drives startup");
        check(!forcedOnce.autoRetryOnDisconnect(), "E: autoReconnect only drives retry");
        check(forcedOnce.blockMultiplayerScreen(), "E: multiplayer remains blocked");
        check(forcedOnce.suppressConnectEscape(), "E: connect escape remains suppressed");
        Screen oneShotDisconnect = open(
                forcedOnce,
                new ClientGuard.RuntimeState(),
                disconnectedScreen("Connection refused"),
                new AtomicInteger());
        check(oneShotDisconnect instanceof ReconnectScreen,
                "E: forceConnect without retry still owns disconnect screen");
        check(!((ReconnectScreen) oneShotDisconnect).isAutoRetryEnabled(),
                "E: disconnect keeps the manual-only retry policy");

        GuardConfig retryOnly = config(
                GuardConfig.HOST_PROPERTY, "mc.chuya.test",
                GuardConfig.FORCE_CONNECT_PROPERTY, "false",
                GuardConfig.AUTO_RECONNECT_PROPERTY, "true",
                GuardConfig.EXIT_ON_PAUSE_PROPERTY, "false",
                GuardConfig.ALLOW_MULTIPLAYER_SCREEN_PROPERTY, "true");
        check(retryOnly.enabled(), "E: retry keeps the guard active");
        check(!retryOnly.directConnectOnStartup(), "E: retry does not drive startup");
        check(retryOnly.autoRetryOnDisconnect(), "E: retry decision is on");
        check(!retryOnly.blockMultiplayerScreen(), "E: retry does not block multiplayer");
        check(!retryOnly.suppressConnectEscape(), "E: retry does not suppress connect escape");
    }

    private static void noHostIsInert() {
        GuardConfig config = config();
        check(!config.enabled(), "F: no host means inert");
        check(config.allowMultiplayerScreen(), "F: no host allows multiplayer");
        check(!config.directConnectOnStartup(), "F: no host does not direct-connect");
        check(!config.blockMultiplayerScreen(), "F: no host does not block multiplayer");
        check(!config.suppressConnectEscape(), "F: no host does not suppress connect escape");
        check(!config.stopOnPause(), "F: no host does not stop on pause");

        Screen title = new TitleScreen();
        check(open(config, new ClientGuard.RuntimeState(), title, new AtomicInteger()) == title,
                "F: no host leaves title alone");
        Screen join = new JoinMultiplayerScreen(null);
        check(open(config, new ClientGuard.RuntimeState(), join, new AtomicInteger()) == join,
                "F: no host leaves multiplayer alone");
    }

    private static void connectScreenHardening() {
        GuardConfig defaultConfig = config(GuardConfig.HOST_PROPERTY, "mc.chuya.test");
        GuardConfig noRetry = config(
                GuardConfig.HOST_PROPERTY, "mc.chuya.test",
                GuardConfig.AUTO_RECONNECT_PROPERTY, "false",
                GuardConfig.ALLOW_MULTIPLAYER_SCREEN_PROPERTY, "false");
        GuardConfig allowed = config(
                GuardConfig.HOST_PROPERTY, "mc.chuya.test",
                GuardConfig.ALLOW_MULTIPLAYER_SCREEN_PROPERTY, "true");

        check(removesCancelButton(defaultConfig), "G: default removes ConnectScreen cancel");
        check(removesCancelButton(noRetry), "G: autoReconnect=false still removes cancel");
        check(!removesCancelButton(allowed), "G: allowMultiplayer=true keeps cancel");

        equal(1, connectEscStops(defaultConfig), "G: default blocks ConnectScreen ESC");
        equal(1, connectEscStops(noRetry), "G: autoReconnect=false still blocks ConnectScreen ESC");
        equal(0, connectEscStops(allowed), "G: allowMultiplayer=true keeps ConnectScreen ESC");
    }

    private static boolean removesCancelButton(GuardConfig config) {
        ConnectScreen screen = newConnectScreen();
        List<GuiEventListener> listeners = new ArrayList<>();
        Button cancel = Button.builder(CommonComponents.GUI_CANCEL, button -> {}).bounds(0, 0, 200, 20).build();
        listeners.add(cancel);
        List<GuiEventListener> removed = new ArrayList<>();
        ScreenEvent.Init.Post event = new ScreenEvent.Init.Post(
                screen,
                listeners,
                listeners::add,
                removed::add);

        ClientGuard.applyScreenInit(config, event);
        return removed.contains(cancel);
    }

    private static int connectEscStops(GuardConfig config) {
        ScreenEvent.KeyPressed.Pre event = new ScreenEvent.KeyPressed.Pre(
                newConnectScreen(),
                256,
                0,
                0);
        AtomicInteger stops = new AtomicInteger();
        ClientGuard.applyKeyPressed(config, event, stops::incrementAndGet);
        equal(stops.get() == 1, event.isCanceled(), "ConnectScreen ESC cancellation matches stop action");
        return stops.get();
    }

    private static ConnectScreen newConnectScreen() {
        try {
            Constructor<ConnectScreen> constructor =
                    ConnectScreen.class.getDeclaredConstructor(Screen.class, Component.class);
            constructor.setAccessible(true);
            return constructor.newInstance(null, Component.literal("connect failed"));
        } catch (ReflectiveOperationException exception) {
            throw new AssertionError("could not construct ConnectScreen probe", exception);
        }
    }

    private static void disconnectFailureReasonsAreClassified() {
        GuardConfig config = config(GuardConfig.HOST_PROPERTY, "mc.chuya.test");

        ReconnectScreen offline = (ReconnectScreen) open(
                config,
                new ClientGuard.RuntimeState(),
                disconnectedScreen("java.net.ConnectException: Connection refused"),
                new AtomicInteger());
        check(offline.failure().kind() == ConnectionFailure.Kind.SERVER_OFFLINE,
                "H: connection refused becomes server-offline");

        ReconnectScreen maintenance = (ReconnectScreen) open(
                config,
                new ClientGuard.RuntimeState(),
                disconnectedScreen("服务器正在维护，请稍后再试"),
                new AtomicInteger());
        check(maintenance.failure().kind() == ConnectionFailure.Kind.MAINTENANCE,
                "H: Chinese maintenance reason is classified");

        ReconnectScreen network = (ReconnectScreen) open(
                config,
                new ClientGuard.RuntimeState(),
                disconnectedScreen("Unknown host mc.chuya.test"),
                new AtomicInteger());
        check(network.failure().kind() == ConnectionFailure.Kind.NETWORK,
                "H: unknown host becomes network");

        ReconnectScreen auth = (ReconnectScreen) open(
                config,
                new ClientGuard.RuntimeState(),
                disconnectedScreen("Invalid session"),
                new AtomicInteger());
        check(auth.failure().kind() == ConnectionFailure.Kind.AUTH_FAILED,
                "H: invalid session becomes auth failure");

        ReconnectScreen version = (ReconnectScreen) open(
                config,
                new ClientGuard.RuntimeState(),
                disconnectedScreen("Incompatible client!"),
                new AtomicInteger());
        check(version.failure().kind() == ConnectionFailure.Kind.VERSION_MISMATCH,
                "H: incompatible client becomes version mismatch");

        ReconnectScreen unknown = (ReconnectScreen) open(
                config,
                new ClientGuard.RuntimeState(),
                disconnectedScreen("something completely unexpected"),
                new AtomicInteger());
        check(unknown.failure().kind() == ConnectionFailure.Kind.UNKNOWN,
                "H: unknown reason keeps the unknown fallback");
    }

    private static void manualRetryButtonExistsWhenAutoRetryDisabled() {
        GuardConfig config = config(
                GuardConfig.HOST_PROPERTY, "mc.chuya.test",
                GuardConfig.AUTO_RECONNECT_PROPERTY, "false",
                GuardConfig.EXIT_ON_PAUSE_PROPERTY, "false",
                GuardConfig.ALLOW_MULTIPLAYER_SCREEN_PROPERTY, "false");
        ReconnectScreen screen = new ReconnectScreen(
                config,
                ConnectionFailure.classify("Read timed out"),
                false,
                false);
        screen.width = 320;
        screen.height = 240;

        Button button = screen.buildManualReconnectButton();
        check(button != null, "I: manual retry button is created");
        check(button.active, "I: manual retry button is active when not connecting");
        check(screen.isManualReconnectAvailable(), "I: manual retry is advertised");
        check(!screen.isAutoRetryEnabled(), "I: automatic retry is off");
        check(!screen.willAttemptConnection(), "I: disabled auto-retry does not schedule a connection");
        check(button.getY() >= 0 && button.getY() + button.getHeight() <= screen.height,
                "I: retry button fits vertically");
        check(button.getX() >= 0 && button.getX() + button.getWidth() <= screen.width,
                "I: retry button fits horizontally");

        String label = button.getMessage().getString();
        check(label.equals("chuyaguard.reconnect.button")
                        || label.contains("立即重连")
                        || label.contains("Reconnect"),
                "I: retry button uses the reconnect label");

        try {
            button.onPress();
        } catch (Throwable throwable) {
            throw new AssertionError("manual retry button must be safe before a Minecraft instance is attached", throwable);
        }
        check(button.active, "I: pressing retry without a client leaves the button usable");
    }

    private static void initialScreenUsesConnectNowLabelAndFitsCompactLayout() {
        GuardConfig config = config(GuardConfig.HOST_PROPERTY, "mc.chuya.test");
        ReconnectScreen screen = new ReconnectScreen(
                config,
                ConnectionFailure.initial("joining"),
                true,
                true);
        screen.width = 320;
        screen.height = 240;

        Button button = screen.buildManualReconnectButton();
        check(screen.isInitialConnection(), "J: initial screen flag");
        check(screen.willAttemptConnection(), "J: initial screen attempts a connection");
        check(button.getY() + button.getHeight() <= screen.height, "J: initial button fits compact height");
        screen.height = 180;
        Button smallButton = screen.buildManualReconnectButton();
        check(smallButton.getY() >= 0, "J: small GUI button has a non-negative Y");
        check(smallButton.getY() + smallButton.getHeight() <= screen.height,
                "J: small GUI button stays inside the screen");

        String label = button.getMessage().getString();
        check(label.equals("chuyaguard.reconnect.button_initial")
                        || label.contains("立即连接")
                        || label.contains("Connect now"),
                "J: initial screen uses the connect-now label");

        ReconnectScreen oneShot = new ReconnectScreen(
                config,
                ConnectionFailure.initial("joining"),
                true,
                false);
        String oneShotTitle = oneShot.getTitle().getString();
        check(!oneShotTitle.contains("title_disconnected") && !oneShotTitle.contains("连接已断开"),
                "J: one-shot initial screen uses the connecting title");
        check(oneShot.willAttemptConnection(), "J: one-shot initial screen still makes its first attempt");
    }

    private static void disconnectReasonExtractionSkipsNarrationTitle() {
        DisconnectedScreen screen = disconnectedScreen("Connection refused");
        Component reason = ClientGuard.readDisconnectReason(screen);
        equal("Connection refused", reason.getString(), "K: reason is extracted without the narration title");
        check(ClientGuard.failureOf(screen).kind() == ConnectionFailure.Kind.SERVER_OFFLINE,
                "K: extracted reason classifies as server-offline");
    }

    private static GuardConfig config(String... pairs) {
        Map<String, String> values = new HashMap<>();
        for (int index = 0; index < pairs.length; index += 2) {
            values.put(pairs[index], pairs[index + 1]);
        }
        return GuardConfig.from(values::get);
    }

    private static ScreenEvent.Opening opening(Screen screen) {
        return new ScreenEvent.Opening(null, screen);
    }

    private static Screen open(
            GuardConfig config,
            ClientGuard.RuntimeState state,
            Screen screen,
            AtomicInteger stops) {
        ScreenEvent.Opening event = opening(screen);
        ClientGuard.applyScreenOpening(config, state, event, stops::incrementAndGet);
        return event.getNewScreen();
    }

    private static DisconnectedScreen disconnectedScreen() {
        return new DisconnectedScreen(
                null,
                Component.literal("Disconnected"),
                Component.literal("connection lost"));
    }

    private static DisconnectedScreen disconnectedScreen(String reason) {
        return new DisconnectedScreen(
                null,
                Component.literal("Disconnected"),
                Component.literal(reason));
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
