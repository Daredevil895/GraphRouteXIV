package com.daredevil.ffxivmarket.optimize;

/**
 * Hard bounds of the server-side MILP. They are exposed in {@code /meta} so the
 * browser solver can build the same model instead of duplicating magic numbers.
 */
public final class PlanLimits {

    public static final int MAX_RUNS_PER_RECIPE = 999;
    public static final int MAX_VENDOR_QUANTITY = 999;

    private PlanLimits() {
    }
}
