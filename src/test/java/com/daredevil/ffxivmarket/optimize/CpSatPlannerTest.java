package com.daredevil.ffxivmarket.optimize;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;
import java.util.Set;

import org.junit.jupiter.api.Test;

import com.daredevil.ffxivmarket.plan.PlanModels;

class CpSatPlannerTest {

    private final CpSatPlanner planner = new CpSatPlanner();

    @Test
    void picksCheapestLotsAcrossWorlds() {
        PlanModels.PlannerInput input = input(5, List.of(
                new PlanModels.Lot(1, 10, 100, 2),
                new PlanModels.Lot(1, 10, 120, 4),
                new PlanModels.Lot(1, 11, 90, 3)), 3);

        List<PlanModels.PlannerOption> options = planner.solve(input);

        assertThat(options).isNotEmpty();
        PlanModels.PlannerOption best = options.getLast();
        assertThat(best.totalCost()).isEqualTo(470);
        assertThat(best.moves()).isEqualTo(2);
        assertThat(best.lots()).hasSize(2);
    }

    @Test
    void overbuysWhenOneBigLotIsCheaper() {
        PlanModels.PlannerInput input = input(1, List.of(
                new PlanModels.Lot(1, 10, 5, 10),
                new PlanModels.Lot(1, 11, 100, 1)), 2);

        List<PlanModels.PlannerOption> options = planner.solve(input);

        assertThat(options).hasSize(1);
        PlanModels.PlannerOption best = options.getFirst();
        assertThat(best.totalCost()).isEqualTo(50);
        assertThat(best.moves()).isZero();
        assertThat(best.leftovers()).containsEntry(1, 9);
    }

    private static PlanModels.PlannerInput input(int demand, List<PlanModels.Lot> lots, int maxMoves) {
        PlanModels.RecipeGraph graph = new PlanModels.RecipeGraph(
                Set.of(1),
                Map.of(),
                List.of(),
                Map.of(1, demand));
        return new PlanModels.PlannerInput(
                graph,
                lots,
                Map.of(),
                Set.of(),
                Set.of(),
                10,
                maxMoves);
    }
}
