package com.daredevil.ffxivmarket.plan;

import java.util.List;
import java.util.Map;
import java.util.Set;

public final class PlanModels {

    private PlanModels() {
    }

    public record IngredientDef(int itemId, int amount) {
    }

    public record RecipeDef(int id, int resultItemId, int yield, List<IngredientDef> ingredients) {
    }

    public record RecipeGraph(
            Set<Integer> itemIds,
            Map<Integer, List<RecipeDef>> recipesByResult,
            List<RecipeDef> recipes,
            Map<Integer, Integer> demand
    ) {
    }

    public record Lot(int itemId, int worldId, int pricePerUnit, int quantity) {
    }

    public record PlannerInput(
            RecipeGraph graph,
            List<Lot> lots,
            Map<Integer, Long> vendorPrices,
            Set<Integer> craftOnly,
            Set<Integer> materiaWorldIds,
            int homeWorldId,
            int maxMoves
    ) {
    }

    public record SelectedLot(Lot lot, int quantity) {
    }

    public record PlannerOption(
            int moves,
            long totalCost,
            List<SelectedLot> lots,
            Map<Integer, Integer> vendorQuantities,
            Map<Integer, Integer> recipeRuns,
            Map<Integer, Integer> leftovers,
            List<Integer> worlds
    ) {
    }
}
