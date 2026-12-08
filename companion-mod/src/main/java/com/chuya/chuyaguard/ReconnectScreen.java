package com.chuya.chuyaguard;

import com.mojang.logging.LogUtils;
import java.util.List;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphics;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.screens.ConnectScreen;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.multiplayer.ServerData;
import net.minecraft.client.multiplayer.resolver.ServerAddress;
import net.minecraft.network.chat.Component;
import net.minecraft.util.FormattedCharSequence;
import org.slf4j.Logger;

/**
 * A non-dismissible connection status / retry screen.
 *
 * <p>It never offers a "back to title" or "back to multiplayer" control.  ESC
 * stops the game so the launcher can resume, while the explicit retry button
 * works even when automatic reconnects are disabled.</p>
 */
final class ReconnectScreen extends Screen {
    private static final Logger LOGGER = LogUtils.getLogger();
    private static final int ESCAPE_KEY = 256;
    private static final int MINT = 0xFF7EE2B8;
    private static final int TEXT = 0xFFE3EFE8;
    private static final int MUTED = 0xFFA8BDB2;
    private static final int WARNING = 0xFFFFC46B;
    private static final int PANEL = 0xF20A1512;
    private static final int PANEL_OUTLINE = 0x667EE2B8;
    private static final int RETRY_WIDTH = 180;

    private final GuardConfig config;
    private ConnectionFailure failure;
    private final boolean initialConnection;
    private final boolean autoRetry;
    private int remainingTicks;
    private boolean connecting;
    private boolean attemptFailed;
    private Button reconnectButton;

    ReconnectScreen(GuardConfig config, Component reason, boolean initialConnection, boolean autoRetry) {
        this(
                config,
                initialConnection
                        ? ConnectionFailure.initial(reason.getString())
                        : ConnectionFailure.classify(reason.getString()),
                initialConnection,
                autoRetry);
    }

    ReconnectScreen(
            GuardConfig config,
            ConnectionFailure failure,
            boolean initialConnection,
            boolean autoRetry) {
        super(Component.translatable(
                initialConnection || autoRetry
                        ? "chuyaguard.reconnect.title"
                        : "chuyaguard.reconnect.title_disconnected"));
        this.config = config;
        this.failure = failure;
        this.initialConnection = initialConnection;
        this.autoRetry = autoRetry;
        this.remainingTicks = delayTicks(
                initialConnection ? Math.min(2, config.reconnectDelaySeconds()) : config.reconnectDelaySeconds());
    }

    @Override
    protected void init() {
        this.reconnectButton = this.addRenderableWidget(buildManualReconnectButton());
    }

    Button buildManualReconnectButton() {
        return Button.builder(
                        Component.translatable(manualReconnectButtonKey()),
                        button -> connectNow())
                .bounds((this.width - RETRY_WIDTH) / 2, panelTop() + buttonOffset(), RETRY_WIDTH, 20)
                .build();
    }

    String manualReconnectButtonKey() {
        return this.initialConnection
                ? "chuyaguard.reconnect.button_initial"
                : "chuyaguard.reconnect.button";
    }

    @Override
    public void tick() {
        updateButtonState();

        if (this.minecraft == null || this.connecting || !willAttemptConnection() || this.attemptFailed) {
            return;
        }
        if (this.remainingTicks > 0) {
            this.remainingTicks--;
            return;
        }
        attemptConnection();
    }

    void connectNow() {
        if (this.connecting) {
            return;
        }
        this.attemptFailed = false;
        this.remainingTicks = 0;
        attemptConnection();
    }

    private void attemptConnection() {
        if (this.minecraft == null || this.connecting) {
            return;
        }

        this.connecting = true;
        updateButtonState();
        try {
            ServerAddress address = new ServerAddress(this.config.serverHost(), this.config.serverPort());
            ServerData serverData = new ServerData(this.config.serverName(), address.toString(), ServerData.Type.OTHER);
            LOGGER.info(
                    "[ChuyaGuard] Connecting to {} ({})",
                    this.config.address(),
                    this.initialConnection ? "initial join" : "manual/automatic retry");
            ConnectScreen.startConnecting(this, this.minecraft, address, serverData, false, null);
        } catch (Throwable throwable) {
            this.connecting = false;
            this.failure = ConnectionFailure.classify(throwable.getMessage());
            this.attemptFailed = !this.autoRetry;
            if (this.autoRetry) {
                this.remainingTicks = delayTicks(this.config.reconnectDelaySeconds());
            }
            updateButtonState();
            LOGGER.error("[ChuyaGuard] Could not start a connection attempt.", throwable);
        }
    }

    private void updateButtonState() {
        if (this.reconnectButton != null) {
            this.reconnectButton.active = !this.connecting;
        }
    }

    @Override
    public void render(GuiGraphics graphics, int mouseX, int mouseY, float partialTick) {
        drawBackdrop(graphics);
        drawPanel(graphics);
        super.render(graphics, mouseX, mouseY, partialTick);
    }

    @Override
    public void renderBackground(GuiGraphics graphics, int mouseX, int mouseY, float partialTick) {
        // render() owns the full-screen backdrop and panel; calling the vanilla
        // background here would dim the themed panel.
    }

    private void drawBackdrop(GuiGraphics graphics) {
        graphics.fill(0, 0, this.width, this.height, 0xE6050B09);
    }

    private void drawPanel(GuiGraphics graphics) {
        int panelWidth = panelWidth();
        int panelHeight = panelHeight();
        int left = (this.width - panelWidth) / 2;
        int top = panelTop();
        int center = this.width / 2;

        graphics.fill(left, top, left + panelWidth, top + panelHeight, PANEL);
        graphics.renderOutline(left, top, panelWidth, panelHeight, PANEL_OUTLINE);
        graphics.fill(center - 44, top + (isCompact() ? 6 : 12), center + 44, top + (isCompact() ? 8 : 14), MINT);

        drawCentered(graphics, Component.literal("初芽"), center, top + brandOffset(), MINT);
        drawCentered(graphics, this.title, center, top + titleOffset(), TEXT);

        drawCentered(
                graphics,
                Component.translatable(this.failure.titleKey()),
                center,
                top + categoryOffset(),
                WARNING);

        int adviceY = top + adviceOffset();
        List<FormattedCharSequence> adviceLines =
                this.font.split(Component.translatable(this.failure.adviceKey()), panelWidth - 56);
        for (int index = 0; index < Math.min(2, adviceLines.size()); index++) {
            drawCentered(graphics, adviceLines.get(index), center, adviceY + index * 10, MUTED);
        }

        String detail = this.failure.detail();
        if (this.failure.isFailure() && !detail.isBlank()) {
            drawCentered(
                    graphics,
                    Component.translatable("chuyaguard.reconnect.detail_label"),
                    center,
                    top + detailLabelOffset(),
                    0xFF8EA69A);
            List<FormattedCharSequence> detailLines =
                    this.font.split(Component.literal(detail), panelWidth - 64);
            int detailY = top + detailOffset();
            for (int index = 0; index < Math.min(2, detailLines.size()); index++) {
                drawCentered(graphics, detailLines.get(index), center, detailY + index * 10, MUTED);
            }
        }

        drawCentered(graphics, Component.literal(statusText()), center, top + statusOffset(), MINT);
        List<FormattedCharSequence> serverLines = this.font.split(
                Component.translatable(
                        "chuyaguard.reconnect.server",
                        this.config.serverName(),
                        this.config.address()),
                panelWidth - 40);
        for (int index = 0; index < Math.min(2, serverLines.size()); index++) {
            drawCentered(graphics, serverLines.get(index), center, top + serverOffset() + index * 10, MUTED);
        }
        drawCentered(
                graphics,
                Component.translatable("chuyaguard.reconnect.esc"),
                center,
                top + escOffset(),
                0xFF8EA69A);
    }

    private void drawCentered(GuiGraphics graphics, Component text, int center, int y, int color) {
        graphics.drawCenteredString(this.font, text, center, y, color);
    }

    private void drawCentered(GuiGraphics graphics, FormattedCharSequence text, int center, int y, int color) {
        graphics.drawCenteredString(this.font, text, center, y, color);
    }

    private String statusText() {
        if (this.connecting) {
            return Component.translatable("chuyaguard.reconnect.connecting").getString();
        }
        if (!willAttemptConnection() || this.attemptFailed) {
            return Component.translatable("chuyaguard.reconnect.manual_hint").getString();
        }
        return Component.translatable(
                        "chuyaguard.reconnect.countdown",
                        Math.max(0, (this.remainingTicks + 19) / 20))
                .getString();
    }

    @Override
    public boolean keyPressed(int keyCode, int scanCode, int modifiers) {
        if (keyCode == ESCAPE_KEY) {
            LOGGER.info("[ChuyaGuard] ESC pressed on reconnect screen; stopping Minecraft.");
            this.minecraft.stop();
            return true;
        }
        return super.keyPressed(keyCode, scanCode, modifiers);
    }

    @Override
    public boolean shouldCloseOnEsc() {
        return false;
    }

    @Override
    public void onClose() {
        // Intentionally no-op: this screen must never return to a title or
        // multiplayer menu. ESC is handled explicitly above as a client stop.
    }

    @Override
    public Component getNarrationMessage() {
        return Component.empty()
                .append(this.title)
                .append(Component.literal(". "))
                .append(Component.translatable(this.failure.titleKey()))
                .append(Component.literal(". "))
                .append(this.failure.detail());
    }

    ConnectionFailure failure() {
        return this.failure;
    }

    boolean isManualReconnectAvailable() {
        return true;
    }

    boolean isAutoRetryEnabled() {
        return this.autoRetry;
    }

    boolean isInitialConnection() {
        return this.initialConnection;
    }

    boolean willAttemptConnection() {
        return this.initialConnection || this.autoRetry;
    }

    private boolean isCompact() {
        return panelHeight() < 238;
    }

    private int panelWidth() {
        return Math.max(0, Math.min(540, this.width - 32));
    }

    private int panelHeight() {
        // Never draw a panel taller than the actual GUI.  The compact layout
        // below scales its offsets down when a modded GUI or a very small
        // window gives us less than the usual 240 px height.
        return Math.max(0, Math.min(238, this.height - 16));
    }

    private int panelTop() {
        return Math.max(0, (this.height - panelHeight()) / 2);
    }

    private int brandOffset() {
        return isCompact() ? compactOffset(10) : 18;
    }

    private int titleOffset() {
        return isCompact() ? compactOffset(26) : 36;
    }

    private int categoryOffset() {
        return isCompact() ? compactOffset(48) : 62;
    }

    private int adviceOffset() {
        return isCompact() ? compactOffset(64) : 80;
    }

    private int detailLabelOffset() {
        return isCompact() ? compactOffset(88) : 106;
    }

    private int detailOffset() {
        return isCompact() ? compactOffset(100) : 118;
    }

    private int statusOffset() {
        return isCompact() ? compactOffset(128) : 146;
    }

    private int serverOffset() {
        return isCompact() ? compactOffset(146) : 164;
    }

    private int buttonOffset() {
        return isCompact() ? compactOffset(168) : 188;
    }

    private int escOffset() {
        return isCompact() ? compactOffset(202) : 216;
    }

    private int compactOffset(int offset) {
        // 218 is the height occupied by the normal compact layout including
        // the ESC hint.  Scaling keeps every control inside the panel when a
        // small GUI is used, while leaving the common 240 px screen unchanged.
        double scale = Math.min(1.0, panelHeight() / 218.0);
        return (int) Math.round(offset * scale);
    }

    private static int delayTicks(int seconds) {
        return Math.max(1, seconds) * 20;
    }
}
