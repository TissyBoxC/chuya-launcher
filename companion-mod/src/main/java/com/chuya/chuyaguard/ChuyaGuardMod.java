package com.chuya.chuyaguard;

import net.neoforged.api.distmarker.Dist;
import net.neoforged.fml.common.Mod;
import net.neoforged.fml.loading.FMLEnvironment;

@Mod(ChuyaGuardMod.MOD_ID)
public final class ChuyaGuardMod {
    public static final String MOD_ID = "chuyaguard";

    public ChuyaGuardMod() {
        if (FMLEnvironment.dist == Dist.CLIENT) {
            ClientGuard.init();
        }
    }
}

