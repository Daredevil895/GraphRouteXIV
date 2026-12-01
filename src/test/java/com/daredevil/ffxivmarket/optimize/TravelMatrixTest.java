package com.daredevil.ffxivmarket.optimize;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

class TravelMatrixTest {

    private static final List<String> PHYSICAL =
            List.of("north-america", "europe", "oceania", "japan");

    @Test
    void revisionIsPinned() {
        assertThat(TravelMatrix.revision()).isEqualTo("2026-12-01");
    }

    @Test
    void mapsAllElevenLogicalDataCenters() {
        assertThat(TravelMatrix.physicalOf("aether")).isEqualTo("north-america");
        assertThat(TravelMatrix.physicalOf("crystal")).isEqualTo("north-america");
        assertThat(TravelMatrix.physicalOf("dynamis")).isEqualTo("north-america");
        assertThat(TravelMatrix.physicalOf("primal")).isEqualTo("north-america");
        assertThat(TravelMatrix.physicalOf("chaos")).isEqualTo("europe");
        assertThat(TravelMatrix.physicalOf("light")).isEqualTo("europe");
        assertThat(TravelMatrix.physicalOf("materia")).isEqualTo("oceania");
        assertThat(TravelMatrix.physicalOf("elemental")).isEqualTo("japan");
        assertThat(TravelMatrix.physicalOf("gaia")).isEqualTo("japan");
        assertThat(TravelMatrix.physicalOf("mana")).isEqualTo("japan");
        assertThat(TravelMatrix.physicalOf("meteor")).isEqualTo("japan");
        assertThat(TravelMatrix.physicalOf("unknown")).isNull();
    }

    @Test
    void physicalDataCentersCarryTheirLogicalDataCenters() {
        assertThat(TravelMatrix.physicalDataCenters()).hasSize(4);
        assertThat(TravelMatrix.physicalDataCenters().get(0).id()).isEqualTo("north-america");
        assertThat(TravelMatrix.physicalDataCenters().get(0).name()).isEqualTo("North America");
        assertThat(TravelMatrix.physicalDataCenters().get(0).logicalDataCenters())
                .containsExactly("aether", "crystal", "dynamis", "primal");
        assertThat(TravelMatrix.physicalDataCenters().get(2).logicalDataCenters())
                .containsExactly("materia");
        assertThat(TravelMatrix.physicalDataCenters().get(3).logicalDataCenters())
                .containsExactly("elemental", "gaia", "mana", "meteor");
    }

    @Test
    void everyPhysicalCellIsExplicit() {
        for (String home : PHYSICAL) {
            for (String destination : PHYSICAL) {
                assertThat(TravelMatrix.reachability(home, destination))
                        .as("%s -> %s", home, destination)
                        .isIn("same", "open", "temporary", "blocked");
            }
            assertThat(TravelMatrix.reachability(home, home)).isEqualTo("same");
        }
    }

    @Test
    void northAmericaAndEuropeAreTemporaryNeighbours() {
        assertThat(TravelMatrix.reachability("north-america", "europe")).isEqualTo("temporary");
        assertThat(TravelMatrix.reachability("europe", "north-america")).isEqualTo("temporary");
    }

    @Test
    void japanIsBlockedFromNorthAmericaAndEurope() {
        assertThat(TravelMatrix.reachability("north-america", "japan")).isEqualTo("blocked");
        assertThat(TravelMatrix.reachability("europe", "japan")).isEqualTo("blocked");
        assertThat(TravelMatrix.reachability("japan", "north-america")).isEqualTo("blocked");
        assertThat(TravelMatrix.reachability("japan", "europe")).isEqualTo("blocked");
    }

    @Test
    void oceaniaIsInboundOnly() {
        assertThat(TravelMatrix.reachability("north-america", "oceania")).isEqualTo("open");
        assertThat(TravelMatrix.reachability("europe", "oceania")).isEqualTo("open");
        assertThat(TravelMatrix.reachability("japan", "oceania")).isEqualTo("open");
        assertThat(TravelMatrix.reachability("oceania", "north-america")).isEqualTo("blocked");
        assertThat(TravelMatrix.reachability("oceania", "europe")).isEqualTo("blocked");
        assertThat(TravelMatrix.reachability("oceania", "japan")).isEqualTo("blocked");
        assertThat(TravelMatrix.reachablePhysical("oceania")).containsExactly("oceania");
    }

    @Test
    void reachableSetsMatchTheMatrix() {
        assertThat(TravelMatrix.reachablePhysical("north-america"))
                .containsExactlyInAnyOrder("north-america", "europe", "oceania");
        assertThat(TravelMatrix.reachablePhysical("europe"))
                .containsExactlyInAnyOrder("north-america", "europe", "oceania");
        assertThat(TravelMatrix.reachablePhysical("japan"))
                .containsExactlyInAnyOrder("japan", "oceania");
        assertThat(TravelMatrix.reachablePhysical("oceania"))
                .containsExactly("oceania");
    }

    @Test
    void baseCostIsOneForSamePhysicalAndSevenAcross() {
        assertThat(TravelMatrix.baseCost("north-america", "north-america")).isEqualTo(1);
        assertThat(TravelMatrix.baseCost("europe", "north-america")).isEqualTo(7);
        assertThat(TravelMatrix.baseCost("japan", "oceania")).isEqualTo(7);
        assertThat(TravelMatrix.baseCost("north-america", "japan")).isNull();
        assertThat(TravelMatrix.baseCost("oceania", "europe")).isNull();
        assertThat(TravelMatrix.baseCost("unknown", "europe")).isNull();
    }

    @Test
    void baseCostsCoverTheWholeMatrix() {
        Map<String, Map<String, Integer>> costs = TravelMatrix.baseCosts();
        assertThat(costs).containsOnlyKeys(PHYSICAL.toArray(String[]::new));
        for (String home : PHYSICAL) {
            assertThat(costs.get(home)).containsOnlyKeys(PHYSICAL.toArray(String[]::new));
            assertThat(costs.get(home).get(home)).isEqualTo(1);
        }
        assertThat(costs.get("north-america"))
                .containsEntry("japan", null)
                .containsEntry("europe", 7);
        assertThat(costs.get("japan"))
                .containsEntry("north-america", null)
                .containsEntry("oceania", 7);
        assertThat(costs.get("oceania").get("oceania")).isEqualTo(1);
        assertThat(TravelMatrix.WORLD_COST).isEqualTo(1);
        assertThat(TravelMatrix.MULTI_PHYSICAL_DISCOUNT).isZero();
    }
}
