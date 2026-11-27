package com.daredevil.ffxivmarket.plan;

import java.util.List;
import java.util.Map;
import java.util.Set;

public final class PlanModels {

    private PlanModels() {
    }

    public record IngredientDef(int itemId, int amount) {
    }

    public record RecipeDef(int id, int resultItemId, int yield, boolean canHq, List<IngredientDef> ingredients) {
    }

    public record RecipeGraph(
            Set<Integer> itemIds,
            Map<Integer, List<RecipeDef>> recipesByResult,
            List<RecipeDef> recipes,
            Map<Integer, Integer> demand
    ) {
    }

    public record Lot(Sku sku, int worldId, int pricePerUnit, int quantity) {
        public int itemId() {
            return sku.itemId();
        }

        public boolean hq() {
            return sku.hq();
        }
    }

    public record RecipeRun(int recipeId, boolean hq, int times) {
    }

    public record PlannerInput(
            RecipeGraph graph,
            List<Lot> lots,
            Map<Integer, Long> vendorPrices,
            Set<Integer> craftOnly,
            Set<Integer> materiaWorldIds,
            int homeWorldId,
            int maxMoves,
            Map<Sku, Integer> demand,
            Map<Integer, Boolean> ingredientQuality
    ) {
    }

    public record SelectedLot(Lot lot, int quantity) {
    }

    public record PlannerOption(
            int moves,
            long totalCost,
            boolean provenOptimal,
            List<SelectedLot> lots,
            Map<Integer, Integer> vendorQuantities,
            List<RecipeRun> recipeRuns,
            Map<Sku, Integer> leftovers,
            List<Integer> worlds
    ) {
    }
}
