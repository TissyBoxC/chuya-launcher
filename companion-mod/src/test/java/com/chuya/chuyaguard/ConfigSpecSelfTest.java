package com.chuya.chuyaguard;

import com.electronwill.nightconfig.core.UnmodifiableConfig;
import net.neoforged.neoforge.common.ModConfigSpec;

/**
 * Validates the generated NeoForge config schema without booting a client.
 * This catches missing keys, accidental default changes and broken translation
 * keys before a jar is shipped.
 */
public final class ConfigSpecSelfTest {
    private static final String[] KEYS = {
        "enabled",
        "serverAddress",
        "serverName",
        "autoConnect",
        "autoReconnect",
        "reconnectDelaySeconds",
        "exitOnPause",
        "allowMultiplayerScreen"
    };

    private static int checks;

    private ConfigSpecSelfTest() {}

    static int run() {
        checks = 0;
        UnmodifiableConfig spec = ChuyaGuardConfig.SPEC.getSpec();
        check(spec != null, "config spec is built");

        for (String key : KEYS) {
            check(spec.contains(key), "config key exists: " + key);
            ModConfigSpec.ValueSpec value = value(spec, key);
            check(value.getComment() != null && !value.getComment().isBlank(),
                    "config key has a comment: " + key);
            equal("chuyaguard.configuration." + key, value.getTranslationKey(),
                    "translation key for " + key);
        }

        equal(true, value(spec, "enabled").getDefault(), "enabled default");
        equal("", value(spec, "serverAddress").getDefault(), "serverAddress default");
        equal("初芽", value(spec, "serverName").getDefault(), "serverName default");
        equal(true, value(spec, "autoConnect").getDefault(), "autoConnect default");
        equal(true, value(spec, "autoReconnect").getDefault(), "autoReconnect default");
        equal(5, value(spec, "reconnectDelaySeconds").getDefault(), "reconnect delay default");
        equal(true, value(spec, "exitOnPause").getDefault(), "exitOnPause default");
        equal(false, value(spec, "allowMultiplayerScreen").getDefault(), "multiplayer screen default");

        ModConfigSpec.ValueSpec delay = value(spec, "reconnectDelaySeconds");
        ModConfigSpec.Range<?> range = delay.getRange();
        check(range != null, "reconnect delay has a range");
        equal(1, range.getMin(), "reconnect delay minimum");
        equal(120, range.getMax(), "reconnect delay maximum");
        return checks;
    }

    private static ModConfigSpec.ValueSpec value(UnmodifiableConfig spec, String key) {
        Object raw = spec.get(key);
        check(raw instanceof ModConfigSpec.ValueSpec, "config key is a value spec: " + key);
        return (ModConfigSpec.ValueSpec) raw;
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
