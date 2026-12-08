package com.chuya.chuyaguard;

/** Single entry point for the offline {@code selfTest} Gradle task. */
public final class SelfTests {
    private SelfTests() {}

    public static void main(String[] args) {
        int configChecks = GuardConfigSelfTest.run();
        int specChecks = ConfigSpecSelfTest.run();
        int behaviorChecks = GuardBehaviorSelfTest.run();
        int failureChecks = ConnectionFailureSelfTest.run();
        System.out.println("PASS: " + configChecks + " GuardConfig contract checks");
        System.out.println("PASS: " + specChecks + " config schema checks");
        System.out.println("PASS: " + behaviorChecks + " guard behaviour/combination checks");
        System.out.println("PASS: " + failureChecks + " connection failure classification checks");
        System.out.println("PASS: "
                + (configChecks + specChecks + behaviorChecks + failureChecks)
                + " total self-test checks");
    }
}
