package com.daredevil.ffxivmarket.plan;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;
import java.util.Set;

import org.junit.jupiter.api.Test;

class CraftStrategyResolverTest {

    private static final PlanModels.RecipeDef TARGET = new PlanModels.RecipeDef(
            1, 100, 1, List.of(new PlanModels.IngredientDef(200, 1)));
    private static final PlanModels.RecipeDef INTERMEDIATE = new PlanModels.RecipeDef(
            2, 200, 1, List.of(new PlanModels.IngredientDef(300, 1)));
    private static final PlanModels.RecipeDef DEEP = new PlanModels.RecipeDef(
            3, 300, 1, List.of(new PlanModels.IngredientDef(400, 1)));

    private static final List<PlanModels.RecipeDef> RECIPES =
            List.of(TARGET, INTERMEDIATE, DEEP);
    private static final Map<Integer, List<PlanModels.RecipeDef>> BY_RESULT = Map.of(
            100, List.of(TARGET),
            200, List.of(INTERMEDIATE),
            300, List.of(DEEP));
    private static final Map<Integer, String> NAMES = Map.of(
            100, "Target", 200, "Intermediate", 300, "Deep", 400, "Raw");

    @Test
    void autoAllowsEverything() {
        var result = CraftStrategyResolver.resolve(
                CraftStrategy.AUTO, Set.of(100), RECIPES, BY_RESULT,
                Set.of(), Set.of(), Set.of(200, 300), NAMES, false);

        assertThat(result.allowedRecipeIds()).containsExactlyInAnyOrder(1, 2, 3);
        assertThat(result.unavailable()).isEmpty();
        assertThat(result.craftOnly()).isEmpty();
    }

    @Test
    void targetOnlyWithoutFallbackReportsMissingIntermediate() {
        var result = CraftStrategyResolver.resolve(
                CraftStrategy.TARGET_ONLY, Set.of(100), RECIPES, BY_RESULT,
                Set.of(), Set.of(), Set.of(300), NAMES, false);

        assertThat(result.allowedRecipeIds()).containsExactly(1);
        assertThat(result.unavailable()).extracting(UnavailableItem::itemId).containsExactly(200);
        assertThat(result.canCraftFallback()).isTrue();
    }

    @Test
    void targetOnlyWithFallbackAddsRecipeForMissingIntermediate() {
        var result = CraftStrategyResolver.resolve(
                CraftStrategy.TARGET_ONLY, Set.of(100), RECIPES, BY_RESULT,
                Set.of(), Set.of(), Set.of(300), NAMES, true);

        assertThat(result.allowedRecipeIds()).containsExactlyInAnyOrder(1, 2);
        assertThat(result.unavailable()).isEmpty();
    }

    @Test
    void targetOnlyFallbackStopsAtUncraftableRaw() {
        var result = CraftStrategyResolver.resolve(
                CraftStrategy.TARGET_ONLY, Set.of(100), RECIPES, BY_RESULT,
                Set.of(), Set.of(), Set.of(), NAMES, true);

        assertThat(result.allowedRecipeIds()).containsExactlyInAnyOrder(1, 2, 3);
        assertThat(result.unavailable()).extracting(UnavailableItem::itemId).containsExactly(400);
        assertThat(result.canCraftFallback()).isFalse();
    }

    @Test
    void fullTreeForcesCraftForCraftableItems() {
        var result = CraftStrategyResolver.resolve(
                CraftStrategy.FULL_TREE, Set.of(100), List.of(TARGET, INTERMEDIATE), Map.of(
                        100, List.of(TARGET),
                        200, List.of(INTERMEDIATE)),
                Set.of(), Set.of(), Set.of(300), NAMES, false);

        assertThat(result.allowedRecipeIds()).containsExactlyInAnyOrder(1, 2);
        assertThat(result.craftOnly()).containsExactlyInAnyOrder(100, 200);
        assertThat(result.unavailable()).isEmpty();
    }

    @Test
    void buyLockWinsOverFullTree() {
        var result = CraftStrategyResolver.resolve(
                CraftStrategy.FULL_TREE, Set.of(100), List.of(TARGET, INTERMEDIATE), Map.of(
                        100, List.of(TARGET),
                        200, List.of(INTERMEDIATE)),
                Set.of(200), Set.of(), Set.of(200, 300), NAMES, false);

        assertThat(result.allowedRecipeIds()).containsExactly(1);
        assertThat(result.craftOnly()).containsExactly(100);
        assertThat(result.unavailable()).isEmpty();
    }
}
