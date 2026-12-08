package com.chuya.chuyaguard;

import net.neoforged.fml.ModContainer;
import net.neoforged.neoforge.client.gui.ConfigurationScreen;
import net.neoforged.neoforge.client.gui.IConfigScreenFactory;

/**
 * Client-only integration points.  Kept separate from the common mod class so
 * a dedicated server never attempts to load client GUI classes.
 */
final class ChuyaGuardClient {
    private ChuyaGuardClient() {}

    static void register(ModContainer container) {
        container.registerExtensionPoint(
                IConfigScreenFactory.class,
                (mod, parent) -> new ConfigurationScreen(mod, parent));
    }
}
