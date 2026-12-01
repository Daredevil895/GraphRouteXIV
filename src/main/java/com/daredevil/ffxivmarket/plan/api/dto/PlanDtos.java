package com.daredevil.ffxivmarket.plan.api.dto;

import java.time.Instant;
import java.util.List;
import java.util.Map;

public final class PlanDtos {

    private PlanDtos() {
    }

    public record Target(int itemId, int quantity, String quality) {
    }

    public record PlanRequest(
            Integer homeWorldId,
            List<Target> targets,
            Integer maxMoves,
            Boolean includeVendors,
            Map<Integer, String> locks,
            Boolean refresh,
            String craftStrategy,
            Boolean allowCraftFallback,
            Map<Integer, String> qualityOverrides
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

    public record WorldRef(
            int id,
            String name,
            String dataCenterId,
            String physicalDc,
            String region
    ) {
    }

    public record ItemInfo(
            int itemId,
            String name,
            Integer iconId,
            String iconUrl,
            boolean canBeHq
    ) {
    }

    public record Demand(
            int itemId,
            String name,
            boolean hq,
            int quantity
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
            boolean canHq,
            List<IngredientModel> ingredients
    ) {
    }

    public record LotModel(
            int itemId,
            int worldId,
            boolean hq,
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
            Instant marketDataAsOf,
            String craftStrategy,
            int homeWorldId,
            int maxMoves,
            List<WorldRef> worlds,
            List<ItemInfo> items,
            List<Demand> demands,
            Map<Integer, String> qualityOverrides,
            List<RecipeModel> recipes,
            List<LotModel> lots,
            List<VendorModel> vendors,
            Map<Integer, Long> vendorPrices,
            List<String> warnings,
            int marketTaxPercent,
            String travelRevision
    ) {
    }
}
