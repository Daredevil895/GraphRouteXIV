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
            Map<Integer, String> locks
    ) {
    }

    public record Purchase(
            int worldId,
            String world,
            int itemId,
            String itemName,
            int quantity,
            int unitPrice,
            long lineTotal
    ) {
    }

    public record CraftStep(
            int itemId,
            String itemName,
            int runs,
            int yield,
            int produced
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
            List<PlanOption> plans,
            List<String> warnings
    ) {
    }
}
