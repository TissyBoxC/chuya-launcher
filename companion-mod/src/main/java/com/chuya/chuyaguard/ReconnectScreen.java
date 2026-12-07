package com.chuya.chuyaguard;

import com.mojang.logging.LogUtils;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphics;
import net.minecraft.client.gui.screens.ConnectScreen;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.multiplayer.ServerData;
import net.minecraft.client.multiplayer.resolver.ServerAddress;
import net.minecraft.network.chat.Component;
import org.slf4j.Logger;

/**
 * A deliberately small, non-dismissible screen shown while the client is
 * waiting to retry the Chuya server. It has no "back to title" button.
 */
final class ReconnectScreen extends Screen {
    private static final Logger LOGGER = LogUtils.getLogger();
    private static final int ESCAPE_KEY = 256;
    private static final int MINT = 0xFF7EE2B8;
    private static final int TEXT = 0xFFE3EFE8;
    private static final int MUTED = 0xFFA8BDB2;
    private static final int PANEL = 0xD20A1512;

    private final GuardConfig config;
    private final Component reason;
    private final boolean initialConnection;
    private final boolean autoRetry;
    private int remainingTicks;
    private boolean connecting;
    private boolean attemptFailed;

    ReconnectScreen(GuardConfig config, Component reason, boolean initialConnection, boolean autoRetry) {
        super(Component.translatable(autoRetry
                ? "chuyaguard.reconnect.title"
                : "chuyaguard.reconnect.title_disabled"));
        this.config = config;
        this.reason = reason;
        this.initialConnection = initialConnection;
        this.autoRetry = autoRetry;
        this.remainingTicks = delayTicks(initialConnection ? Math.min(2, config.reconnectDelaySeconds()) : config.reconnectDelaySeconds());
    }

    @Override
    public void tick() {
        if (!willAttemptConnection() || this.attemptFailed || this.minecraft == null || this.connecting) {
            return;
        }

        if (this.remainingTicks > 0) {
            this.remainingTicks--;
            return;
        }

        this.connecting = true;
        try {
            ServerAddress address = new ServerAddress(this.config.serverHost(), this.config.serverPort());
            ServerData serverData = new ServerData(this.config.serverName(), address.toString(), ServerData.Type.OTHER);
            LOGGER.info(
                    "[ChuyaGuard] Connecting to {}:{} ({})",
                    this.config.serverHost(),
                    this.config.serverPort(),
                    this.initialConnection ? "initial join" : "reconnect");
            ConnectScreen.startConnecting(this, this.minecraft, address, serverData, false, null);
        } catch (Throwable throwable) {
            this.connecting = false;
            this.attemptFailed = !this.autoRetry;
            if (this.autoRetry) {
                this.remainingTicks = delayTicks(this.config.reconnectDelaySeconds());
                LOGGER.error("[ChuyaGuard] Could not start a connection attempt; retrying later.", throwable);
            } else {
                LOGGER.error("[ChuyaGuard] Could not start the one-shot connection attempt.", throwable);
            }
        }
    }

    @Override
    public void render(GuiGraphics graphics, int mouseX, int mouseY, float partialTick) {
        super.render(graphics, mouseX, mouseY, partialTick);

        int panelWidth = Math.min(540, this.width - 48);
        int panelHeight = 206;
        int left = (this.width - panelWidth) / 2;
        int top = Math.max(36, this.height / 2 - panelHeight / 2);
        int center = this.width / 2;

        graphics.fill(left, top, left + panelWidth, top + panelHeight, PANEL);
        graphics.renderOutline(left, top, panelWidth, panelHeight, 0x557EE2B8);
        graphics.fill(center - 44, top + 21, center + 44, top + 23, MINT);
        graphics.drawCenteredString(this.font, Component.literal("初芽"), center, top + 34, MINT);
        graphics.drawCenteredString(this.font, this.title, center, top + 55, TEXT);

        int reasonY = top + 82;
        for (var line : this.font.split(this.reason, panelWidth - 56)) {
            graphics.drawCenteredString(this.font, line, center, reasonY, MUTED);
            reasonY += 10;
        }

        String status;
        if (!willAttemptConnection() || this.attemptFailed) {
            status = Component.translatable("chuyaguard.reconnect.retry_disabled").getString();
        } else if (this.connecting) {
            status = Component.translatable("chuyaguard.reconnect.connecting").getString();
        } else {
            status = Component.translatable(
                    "chuyaguard.reconnect.countdown",
                    Math.max(0, (this.remainingTicks + 19) / 20)).getString();
        }
        graphics.drawCenteredString(this.font, Component.literal(status), center, top + 132, MINT);
        graphics.drawCenteredString(
                this.font,
                Component.translatable("chuyaguard.reconnect.server", this.config.serverName(), this.config.serverHost() + ":" + this.config.serverPort()),
                center,
                top + 151,
                MUTED);
        graphics.drawCenteredString(
                this.font,
                Component.translatable("chuyaguard.reconnect.esc"),
                center,
                top + 176,
                0xFF8EA69A);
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
        return Component.empty().append(this.title).append(Component.literal(". ")).append(this.reason);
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

    private static int delayTicks(int seconds) {
        return Math.max(1, seconds) * 20;
    }
}

