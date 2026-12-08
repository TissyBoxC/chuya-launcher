package com.chuya.chuyaguard;

import net.neoforged.api.distmarker.Dist;
import net.neoforged.bus.api.IEventBus;
import net.neoforged.fml.ModContainer;
import net.neoforged.fml.common.Mod;
import net.neoforged.fml.config.ModConfig;
import net.neoforged.fml.event.config.ModConfigEvent;
import net.neoforged.fml.event.lifecycle.FMLClientSetupEvent;

@Mod(value = ChuyaGuardMod.MOD_ID, dist = Dist.CLIENT)
public final class ChuyaGuardMod {
    public static final String MOD_ID = "chuyaguard";

    public ChuyaGuardMod(IEventBus modBus, ModContainer container) {
        container.registerConfig(ModConfig.Type.COMMON, ChuyaGuardConfig.SPEC);
        ChuyaGuardClient.register(container);

        modBus.addListener(this::onClientSetup);
        modBus.addListener(this::onConfigLoading);
        modBus.addListener(this::onConfigReloading);
    }

    private void onClientSetup(FMLClientSetupEvent event) {
        event.enqueueWork(ClientGuard::init);
    }

    private void onConfigLoading(ModConfigEvent.Loading event) {
        reloadGuardConfig(event);
    }

    private void onConfigReloading(ModConfigEvent.Reloading event) {
        reloadGuardConfig(event);
    }

    private void reloadGuardConfig(ModConfigEvent event) {
        if (!MOD_ID.equals(event.getConfig().getModId())) {
            return;
        }
        if (event.getConfig().getType() == ModConfig.Type.COMMON) {
            ClientGuard.reload();
        }
    }
}
