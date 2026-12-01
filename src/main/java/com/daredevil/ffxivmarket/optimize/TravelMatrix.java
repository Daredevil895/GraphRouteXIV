package com.daredevil.ffxivmarket.optimize;

import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Physical data-center travel matrix (ADR 0008). Reachability is physical, not
 * per-world: a logical DC and its Worlds inherit their physical DC's cell.
 * The home World can be in any physical DC; the matrix replaces the old
 * Chaos/Light assumption.
 */
public final class TravelMatrix {

    public static final String REVISION = "2026-12-01";
    public static final int WORLD_COST = 1;
    public static final int SAME_BASE = 1;
    public static final int CROSS_BASE = 7;
    public static final int MULTI_PHYSICAL_DISCOUNT = 0;

    private static final String SAME = "same";
    private static final String OPEN = "open";
    private static final String TEMPORARY = "temporary";
    private static final String BLOCKED = "blocked";

    public record PhysicalDc(String id, String name, List<String> logicalDataCenters) {
    }

    private static final List<PhysicalDc> PHYSICAL_DATA_CENTERS = List.of(
            new PhysicalDc("north-america", "North America",
                    List.of("aether", "crystal", "dynamis", "primal")),
            new PhysicalDc("europe", "Europe", List.of("chaos", "light")),
            new PhysicalDc("oceania", "Oceania", List.of("materia")),
            new PhysicalDc("japan", "Japan",
                    List.of("elemental", "gaia", "mana", "meteor")));

    private static final Map<String, String> LOGICAL_TO_PHYSICAL = buildLogicalIndex();

    private static final Map<String, Map<String, String>> REACHABILITY = buildReachability();

    private TravelMatrix() {
    }

    public static String revision() {
        return REVISION;
    }

    public static List<PhysicalDc> physicalDataCenters() {
        return PHYSICAL_DATA_CENTERS;
    }

    public static String physicalOf(String logicalDcId) {
        return LOGICAL_TO_PHYSICAL.get(logicalDcId);
    }

    /** Destination physical DCs a character on {@code homePhysical} can visit. */
    public static Set<String> reachablePhysical(String homePhysical) {
        Map<String, String> row = REACHABILITY.get(homePhysical);
        if (row == null) {
            return Set.of();
        }
        Set<String> reachable = new LinkedHashSet<>();
        row.forEach((dest, cell) -> {
            if (!BLOCKED.equals(cell)) {
                reachable.add(dest);
            }
        });
        return reachable;
    }

    /** {@code same}, {@code open}, {@code temporary} or {@code blocked}. */
    public static String reachability(String homePhysical, String destinationPhysical) {
        Map<String, String> row = REACHABILITY.get(homePhysical);
        return row == null ? BLOCKED : row.getOrDefault(destinationPhysical, BLOCKED);
    }

    /** Base trip cost for a destination physical DC; {@code null} when blocked. */
    public static Integer baseCost(String homePhysical, String destinationPhysical) {
        if (!REACHABILITY.containsKey(homePhysical)
                || BLOCKED.equals(reachability(homePhysical, destinationPhysical))) {
            return null;
        }
        return homePhysical.equals(destinationPhysical) ? SAME_BASE : CROSS_BASE;
    }

    public static Map<String, Map<String, Integer>> baseCosts() {
        Map<String, Map<String, Integer>> costs = new LinkedHashMap<>();
        for (PhysicalDc home : PHYSICAL_DATA_CENTERS) {
            Map<String, Integer> row = new LinkedHashMap<>();
            for (PhysicalDc destination : PHYSICAL_DATA_CENTERS) {
                row.put(destination.id(), baseCost(home.id(), destination.id()));
            }
            costs.put(home.id(), row);
        }
        return costs;
    }

    private static Map<String, String> buildLogicalIndex() {
        Map<String, String> index = new LinkedHashMap<>();
        for (PhysicalDc physical : PHYSICAL_DATA_CENTERS) {
            for (String logical : physical.logicalDataCenters()) {
                index.put(logical, physical.id());
            }
        }
        return Map.copyOf(index);
    }

    private static Map<String, Map<String, String>> buildReachability() {
        Map<String, Map<String, String>> matrix = new LinkedHashMap<>();
        matrix.put("north-america", row(
                "north-america", SAME, "europe", TEMPORARY, "oceania", OPEN, "japan", BLOCKED));
        matrix.put("europe", row(
                "north-america", TEMPORARY, "europe", SAME, "oceania", OPEN, "japan", BLOCKED));
        matrix.put("oceania", row(
                "north-america", BLOCKED, "europe", BLOCKED, "oceania", SAME, "japan", BLOCKED));
        matrix.put("japan", row(
                "north-america", BLOCKED, "europe", BLOCKED, "oceania", OPEN, "japan", SAME));
        return Map.copyOf(matrix);
    }

    private static Map<String, String> row(String... cells) {
        Map<String, String> row = new LinkedHashMap<>();
        for (int index = 0; index < cells.length; index += 2) {
            row.put(cells[index], cells[index + 1]);
        }
        return Map.copyOf(row);
    }
}
