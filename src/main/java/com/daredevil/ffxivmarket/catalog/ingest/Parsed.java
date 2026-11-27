package com.daredevil.ffxivmarket.catalog.ingest;

import java.util.List;

public final class Parsed {

    private Parsed() {
    }

    public record Item(
            int id,
            String name,
            Integer iconId,
            Integer uiCategoryId,
            String uiCategoryName,
            boolean marketable,
            boolean canBeHq,
            boolean untradable,
            Integer stackSize
    ) {
    }

    public record Ingredient(
            int slot,
            int itemId,
            int amount
    ) {
    }

    public record Recipe(
            int id,
            int resultItemId,
            int yield,
            Integer craftTypeId,
            String craftTypeName,
            Integer jobLevel,
            int stars,
            int requiredQuality,
            boolean canHq,
            boolean canQuickSynth,
            boolean expert,
            boolean specializationRequired,
            Integer bookId,
            Integer statusRequired,
            Integer itemRequired,
            Integer patchNumber,
            List<Ingredient> ingredients
    ) {
    }

    public record Book(
            int id,
            String name,
            Integer itemId
    ) {
    }

    public record RecipeLevel(
            Integer jobLevel,
            int stars
    ) {
    }

    public record NpcName(
            String name,
            String title
    ) {
    }

    public record LevelInfo(
            Integer mapId,
            Integer territoryId
    ) {
    }

    public record Npc(
            int id,
            String name,
            String title,
            int zoneId,
            String zoneName,
            Integer mapId,
            Double x,
            Double y
    ) {
    }

    public record VendorOffer(
            int itemId,
            long priceGil,
            int npcId,
            int zoneId
    ) {
    }
}
