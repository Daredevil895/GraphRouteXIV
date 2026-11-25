package com.daredevil.ffxivmarket.catalog.model;

import java.time.Instant;

public final class Rows {

    private Rows() {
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

    public record Recipe(
            int id,
            int resultItemId,
            int yield,
            String craftType,
            Integer jobLevel,
            int stars,
            boolean canHq,
            boolean expert,
            boolean specializationRequired,
            Integer bookId,
            String bookName,
            Integer statusRequired,
            Integer itemRequired
    ) {
    }

    public record Ingredient(
            int itemId,
            String name,
            int amount,
            int slot
    ) {
    }

    public record World(
            int id,
            String name,
            String dataCenterId,
            String dataCenterName,
            String physicalDc,
            String region
    ) {
    }

    public record ImportRun(
            String patch,
            Instant finishedAt,
            int items,
            int recipes,
            String status
    ) {
    }
}
