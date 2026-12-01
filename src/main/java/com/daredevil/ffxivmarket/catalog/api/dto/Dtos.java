package com.daredevil.ffxivmarket.catalog.api.dto;

import java.time.Instant;
import java.util.List;
import java.util.Map;

public final class Dtos {

    private Dtos() {
    }

    public record ItemSummary(
            int id,
            String name,
            Integer iconId,
            String iconUrl,
            boolean marketable,
            boolean canBeHq
    ) {
    }

    public record IngredientView(
            int itemId,
            String name,
            int amount
    ) {
    }

    public record RecipeView(
            int id,
            String craftType,
            Integer jobLevel,
            int stars,
            int yield,
            boolean canHq,
            boolean expert,
            boolean specializationRequired,
            Integer requiredBookId,
            String requiredBook,
            Integer requiredStatus,
            Integer requiredItem,
            List<IngredientView> ingredients
    ) {
    }

    public record ItemDetails(
            int id,
            String name,
            Integer iconId,
            String iconUrl,
            boolean marketable,
            boolean canBeHq,
            boolean untradable,
            List<RecipeView> recipes
    ) {
    }

    public record WorldView(
            int id,
            String name
    ) {
    }

    public record DataCenterView(
            String id,
            String name,
            String physicalDc,
            String region,
            List<WorldView> worlds
    ) {
    }

    public record MetaResponse(
            String patch,
            Instant importedAt,
            Limits limits,
            RouteCostView routeCost,
            TravelView travel,
            List<DataCenterView> dataCenters,
            int marketTaxPercent
    ) {
    }

    public record Limits(
            int maxTargets,
            int maxRecipeItems,
            int maxMoves,
            int maxLotsPerSku,
            int maxRunsPerRecipe,
            int maxVendorQuantity
    ) {
    }

    public record RouteCostView(
            int euWorld,
            int materiaWorld,
            int euBase,
            int materiaBase,
            int bothDiscount
    ) {
    }

    public record TravelView(
            String revision,
            List<PhysicalDcView> physicalDataCenters,
            Map<String, Map<String, String>> reachability,
            TravelCosts costs
    ) {
    }

    public record PhysicalDcView(
            String id,
            String name,
            List<String> logicalDataCenters
    ) {
    }

    public record TravelCosts(
            int world,
            Map<String, Map<String, Integer>> base,
            int multiPhysicalDiscount
    ) {
    }
}
