package com.daredevil.ffxivmarket.optimize;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;
import java.util.Set;

import org.junit.jupiter.api.Test;

import com.daredevil.ffxivmarket.plan.PlanModels;
import com.daredevil.ffxivmarket.plan.Sku;

class CpSatPlannerTest {

    private final CpSatPlanner planner = new CpSatPlanner();

    @Test
    void picksCheapestLotsAcrossWorlds() {
        PlanModels.PlannerInput input = input(Map.of(Sku.nq(1), 5), List.of(
                new PlanModels.Lot(Sku.nq(1), 10, 100, 2),
                new PlanModels.Lot(Sku.nq(1), 10, 120, 4),
                new PlanModels.Lot(Sku.nq(1), 11, 90, 3)), 3);

        List<PlanModels.PlannerOption> options = planner.solve(input);

        assertThat(options).isNotEmpty();
        PlanModels.PlannerOption best = options.getLast();
        assertThat(best.totalCost()).isEqualTo(470);
        assertThat(best.moves()).isEqualTo(2);
        assertThat(best.lots()).hasSize(2);
        assertThat(best.provenOptimal()).isTrue();
    }

    @Test
    void overbuysWhenOneBigLotIsCheaper() {
        PlanModels.PlannerInput input = input(Map.of(Sku.nq(1), 1), List.of(
                new PlanModels.Lot(Sku.nq(1), 10, 5, 10),
                new PlanModels.Lot(Sku.nq(1), 11, 100, 1)), 2);

        List<PlanModels.PlannerOption> options = planner.solve(input);

        assertThat(options).hasSize(1);
        PlanModels.PlannerOption best = options.getFirst();
        assertThat(best.totalCost()).isEqualTo(50);
        assertThat(best.moves()).isZero();
        assertThat(best.leftovers()).containsEntry(Sku.nq(1), 9);
    }

    @Test
    void hqDemandUsesOnlyHqLots() {
        PlanModels.PlannerInput input = input(Map.of(Sku.of(1, true), 1), List.of(
                new PlanModels.Lot(Sku.nq(1), 10, 10, 10),
                new PlanModels.Lot(Sku.of(1, true), 11, 100, 1)), 2);

        PlanModels.PlannerOption best = planner.solve(input).getLast();

        assertThat(best.totalCost()).isEqualTo(100);
        assertThat(best.lots()).singleElement()
                .satisfies(selected -> assertThat(selected.lot().sku()).isEqualTo(Sku.of(1, true)));
    }

    @Test
    void neverCraftsHqWhenRecipeCannotProduceHq() {
        PlanModels.RecipeDef recipe = new PlanModels.RecipeDef(
                7, 1, 1, false, List.of(new PlanModels.IngredientDef(2, 1)));
        PlanModels.RecipeGraph graph = new PlanModels.RecipeGraph(
                Set.of(1, 2),
                Map.of(1, List.of(recipe)),
                List.of(recipe),
                Map.of(1, 1));
        PlanModels.PlannerInput input = new PlanModels.PlannerInput(
                graph,
                List.of(new PlanModels.Lot(Sku.nq(2), 10, 5, 1)),
                Map.of(),
                Set.of(1),
                Set.of(),
                10,
                2,
                Map.of(Sku.nq(1), 1),
                Map.of());

        PlanModels.PlannerOption best = planner.solve(input).getLast();

        assertThat(best.recipeRuns()).isNotEmpty()
                .allSatisfy(run -> assertThat(run.hq()).isFalse());
        assertThat(best.totalCost()).isEqualTo(5);
    }

    @Test
    void movesFollowTheActuallyVisitedWorlds() {
        PlanModels.PlannerInput input = new PlanModels.PlannerInput(
                new PlanModels.RecipeGraph(Set.of(1), Map.of(), List.of(), Map.of(1, 1)),
                List.of(new PlanModels.Lot(Sku.nq(1), 87, 10, 5)),
                Map.of(),
                Set.of(),
                Set.of(87),
                10,
                20,
                Map.of(Sku.nq(1), 1),
                Map.of());

        PlanModels.PlannerOption best = planner.solve(input).getLast();

        assertThat(best.moves()).isEqualTo(RouteCost.of(0, 1));
        assertThat(best.worlds()).containsExactly(10, 87);
    }

    private static PlanModels.PlannerInput input(Map<Sku, Integer> demand,
                                                 List<PlanModels.Lot> lots,
                                                 int maxMoves) {
        PlanModels.RecipeGraph graph = new PlanModels.RecipeGraph(
                Set.of(1),
                Map.of(),
                List.of(),
                Map.of(1, demand.values().stream().mapToInt(Integer::intValue).sum()));
        return new PlanModels.PlannerInput(
                graph,
                lots,
                Map.of(),
                Set.of(),
                Set.of(),
                10,
                maxMoves,
                demand,
                Map.of());
    }
}
