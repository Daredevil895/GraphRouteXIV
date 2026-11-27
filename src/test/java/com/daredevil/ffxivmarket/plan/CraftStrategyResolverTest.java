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
    private static final Map<Sku, Integer> TARGET_NQ = Map.of(Sku.nq(100), 1);

    @Test
    void autoAllowsEverything() {
        var result = CraftStrategyResolver.resolve(
                CraftStrategy.AUTO, TARGET_NQ, RECIPES, BY_RESULT,
                Set.of(), Set.of(), Set.of(Sku.nq(200), Sku.nq(300), Sku.nq(400)),
                Map.of(), NAMES, false);

        assertThat(result.allowedRecipeIds()).containsExactlyInAnyOrder(1, 2, 3);
        assertThat(result.unavailable()).isEmpty();
        assertThat(result.craftOnly()).isEmpty();
    }

    @Test
    void targetOnlyWithoutFallbackReportsMissingIntermediate() {
        var result = CraftStrategyResolver.resolve(
                CraftStrategy.TARGET_ONLY, TARGET_NQ, RECIPES, BY_RESULT,
                Set.of(), Set.of(), Set.of(Sku.nq(300)),
                Map.of(), NAMES, false);

        assertThat(result.allowedRecipeIds()).containsExactly(1);
        assertThat(result.craftOnly()).containsExactly(100);
        assertThat(result.unavailable()).extracting(UnavailableItem::itemId).containsExactly(200);
        assertThat(result.unavailable()).extracting(UnavailableItem::hq).containsExactly(false);
        assertThat(result.canCraftFallback()).isTrue();
    }

    @Test
    void targetOnlyWithFallbackAddsRecipeForMissingIntermediate() {
        var result = CraftStrategyResolver.resolve(
                CraftStrategy.TARGET_ONLY, TARGET_NQ, RECIPES, BY_RESULT,
                Set.of(), Set.of(), Set.of(Sku.nq(300)),
                Map.of(), NAMES, true);

        assertThat(result.allowedRecipeIds()).containsExactlyInAnyOrder(1, 2);
        assertThat(result.unavailable()).isEmpty();
    }

    @Test
    void targetOnlyFallbackStopsAtUncraftableRaw() {
        var result = CraftStrategyResolver.resolve(
                CraftStrategy.TARGET_ONLY, TARGET_NQ, RECIPES, BY_RESULT,
                Set.of(), Set.of(), Set.of(),
                Map.of(), NAMES, true);

        assertThat(result.allowedRecipeIds()).containsExactlyInAnyOrder(1, 2, 3);
        assertThat(result.unavailable()).extracting(UnavailableItem::itemId).containsExactly(400);
        assertThat(result.canCraftFallback()).isFalse();
    }

    @Test
    void fullTreeForcesCraftForCraftableItems() {
        var result = CraftStrategyResolver.resolve(
                CraftStrategy.FULL_TREE, TARGET_NQ, List.of(TARGET, INTERMEDIATE), Map.of(
                        100, List.of(TARGET),
                        200, List.of(INTERMEDIATE)),
                Set.of(), Set.of(), Set.of(Sku.nq(300)),
                Map.of(), NAMES, false);

        assertThat(result.allowedRecipeIds()).containsExactlyInAnyOrder(1, 2);
        assertThat(result.craftOnly()).containsExactlyInAnyOrder(100, 200);
        assertThat(result.unavailable()).isEmpty();
    }

    @Test
    void buyLockWinsOverFullTree() {
        var result = CraftStrategyResolver.resolve(
                CraftStrategy.FULL_TREE, TARGET_NQ, List.of(TARGET, INTERMEDIATE), Map.of(
                        100, List.of(TARGET),
                        200, List.of(INTERMEDIATE)),
                Set.of(200), Set.of(), Set.of(Sku.nq(200), Sku.nq(300)),
                Map.of(), NAMES, false);

        assertThat(result.allowedRecipeIds()).containsExactly(1);
        assertThat(result.craftOnly()).containsExactly(100);
        assertThat(result.unavailable()).isEmpty();
    }

    @Test
    void hqTargetCanBeCraftedFromNqIngredient() {
        var result = CraftStrategyResolver.resolve(
                CraftStrategy.TARGET_ONLY, Map.of(Sku.of(100, true), 1), RECIPES, BY_RESULT,
                Set.of(), Set.of(), Set.of(Sku.nq(200)),
                Map.of(), NAMES, false);

        assertThat(result.allowedRecipeIds()).containsExactly(1);
        assertThat(result.craftOnly()).containsExactly(100);
        assertThat(result.unavailable()).isEmpty();
    }

    @Test
    void hqIngredientOverrideNeedsHqSupplyOrFallback() {
        var result = CraftStrategyResolver.resolve(
                CraftStrategy.TARGET_ONLY, TARGET_NQ, RECIPES, BY_RESULT,
                Set.of(), Set.of(), Set.of(Sku.nq(200)),
                Map.of(200, true), NAMES, false);

        assertThat(result.unavailable()).extracting(UnavailableItem::itemId).containsExactly(200);
        assertThat(result.unavailable()).extracting(UnavailableItem::hq).containsExactly(true);
        assertThat(result.canCraftFallback()).isTrue();
    }
}
