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
}
