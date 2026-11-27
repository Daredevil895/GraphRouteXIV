package com.daredevil.ffxivmarket.plan.api.dto;

import java.time.Instant;
import java.util.List;
import java.util.Map;

public final class PlanDtos {

    private PlanDtos() {
    }

    public record Target(int itemId, int quantity) {
    }

    public record PlanRequest(
            Integer homeWorldId,
            List<Target> targets,
            Integer maxMoves,
            Boolean includeVendors,
            Map<Integer, String> locks,
            Boolean refresh,
            String craftStrategy,
            Boolean allowCraftFallback
    ) {
    }

    public record VendorInfo(
            int npcId,
            String npcName,
            String npcTitle,
            int zoneId,
            String zone,
            Integer mapId,
            Double x,
            Double y
    ) {
    }

    public record VendorOfferView(
            int itemId,
            long price,
            VendorInfo vendor
    ) {
    }

    public record Purchase(
            int worldId,
            String world,
            int itemId,
            String itemName,
            int quantity,
            int unitPrice,
            long lineTotal,
            VendorInfo vendor
    ) {
    }

    public record CraftIngredient(
            int itemId,
            String itemName,
            int amount
    ) {
    }

    public record CraftStep(
            int itemId,
            String itemName,
            int recipeId,
            int runs,
            int yield,
            int produced,
            List<CraftIngredient> ingredients
    ) {
    }

    public record Leftover(
            int itemId,
            String itemName,
            int quantity
    ) {
    }

    public record PlanOption(
            int moves,
            long totalCost,
            List<Purchase> purchases,
            List<CraftStep> crafts,
            List<Leftover> leftovers,
            List<String> worlds
    ) {
    }

    public record PlanResponse(
            Instant pricesAsOf,
            String craftStrategy,
            List<PlanOption> plans,
            List<String> warnings
    ) {
    }

    public record WorldRef(
            int id,
            String name,
            String dataCenterId,
            String physicalDc,
            String region
    ) {
    }

    public record ItemDemand(
            int itemId,
            String name,
            int demand
    ) {
    }

    public record IngredientModel(
            int itemId,
            int amount
    ) {
    }

    public record RecipeModel(
            int id,
            int resultItemId,
            int yield,
            List<IngredientModel> ingredients
    ) {
    }

    public record LotModel(
            int itemId,
            int worldId,
            int pricePerUnit,
            int quantity,
            long total
    ) {
    }

    public record VendorModel(
            int itemId,
            long price,
            VendorInfo vendor
    ) {
    }

    public record PlanModelResponse(
            Instant pricesAsOf,
            String craftStrategy,
            int homeWorldId,
            int maxMoves,
            List<WorldRef> worlds,
            List<ItemDemand> items,
            List<RecipeModel> recipes,
            List<LotModel> lots,
            List<VendorModel> vendors,
            List<String> warnings
    ) {
    }
}
