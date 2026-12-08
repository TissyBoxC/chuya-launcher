package com.chuya.chuyaguard;

/** Single entry point for the offline {@code selfTest} Gradle task. */
public final class SelfTests {
    private SelfTests() {}

    public static void main(String[] args) {
        int configChecks = GuardConfigSelfTest.run();
        int behaviorChecks = GuardBehaviorSelfTest.run();
        System.out.println("PASS: " + configChecks + " GuardConfig contract checks");
        System.out.println("PASS: " + behaviorChecks + " guard behaviour/combination checks");
        System.out.println("PASS: " + (configChecks + behaviorChecks) + " total self-test checks");
    }
}
