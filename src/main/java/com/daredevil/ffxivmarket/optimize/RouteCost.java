package com.daredevil.ffxivmarket.optimize;

/**
 * Move cost of the shopping trip. {@code m} is the number of visited EU worlds
 * other than the home world, {@code k} is the number of visited Materia worlds.
 * Home world is always in Europe; the return trip is included.
 */
public final class RouteCost {

    private RouteCost() {
    }

    public static int of(int euWorlds, int materiaWorlds) {
        if (materiaWorlds == 0) {
            return euWorlds == 0 ? 0 : euWorlds + 1;
        }
        return euWorlds == 0 ? materiaWorlds + 7 : euWorlds + materiaWorlds + 7;
    }
}
