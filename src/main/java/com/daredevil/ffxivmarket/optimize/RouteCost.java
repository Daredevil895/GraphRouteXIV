package com.daredevil.ffxivmarket.optimize;

/**
 * Move cost of the shopping trip. {@code m} is the number of visited EU worlds
 * other than the home world, {@code k} is the number of visited Materia worlds.
 * Home world is always in Europe; the return trip is included.
 *
 * <p>The constants are the single source of truth for both the CP-SAT route
 * constraint and the {@code routeCost} block in {@code /meta}:
 * {@code cost = euWorld*m + materiaWorld*k + euBase*[m>0] + materiaBase*[k>0]
 * - bothDiscount*[m>0 && k>0]}.
 */
public final class RouteCost {

    public static final int EU_WORLD = 1;
    public static final int MATERIA_WORLD = 1;
    public static final int EU_BASE = 1;
    public static final int MATERIA_BASE = 7;
    public static final int BOTH_DISCOUNT = 1;

    private RouteCost() {
    }

    public static int of(int euWorlds, int materiaWorlds) {
        boolean eu = euWorlds > 0;
        boolean materia = materiaWorlds > 0;
        return EU_WORLD * euWorlds
                + MATERIA_WORLD * materiaWorlds
                + (eu ? EU_BASE : 0)
                + (materia ? MATERIA_BASE : 0)
                - ((eu && materia) ? BOTH_DISCOUNT : 0);
    }
}
