package com.daredevil.ffxivmarket.optimize;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

import com.daredevil.ffxivmarket.plan.PlanModels;

class ParetoFilterTest {

    @Test
    void removesPointsDominatedByCheaperOrEqualMoves() {
        List<PlanModels.PlannerOption> points = List.of(
                point(0, 100),
                point(1, 100),
                point(2, 80),
                point(3, 90),
                point(5, 70),
                point(4, 95));

        List<PlanModels.PlannerOption> filtered = ParetoFilter.nonDominated(points);

        assertThat(filtered).extracting(PlanModels.PlannerOption::moves)
                .containsExactly(0, 2, 5);
        assertThat(filtered).extracting(PlanModels.PlannerOption::totalCost)
                .containsExactly(100L, 80L, 70L);
    }

    @Test
    void keepsEqualCostAcrossDifferentMoveCountsOnlyOnce() {
        List<PlanModels.PlannerOption> filtered = ParetoFilter.nonDominated(List.of(
                point(2, 50),
                point(3, 50),
                point(4, 60)));

        assertThat(filtered).extracting(PlanModels.PlannerOption::moves).containsExactly(2);
    }

    @Test
    void emptyInputStaysEmpty() {
        assertThat(ParetoFilter.nonDominated(List.of())).isEmpty();
    }

    private static PlanModels.PlannerOption point(int moves, long cost) {
        return new PlanModels.PlannerOption(
                moves,
                cost,
                true,
                List.of(),
                Map.of(),
                List.of(),
                Map.of(),
                List.of());
    }
}
