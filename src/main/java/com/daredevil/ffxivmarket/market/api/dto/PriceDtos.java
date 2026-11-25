package com.daredevil.ffxivmarket.market.api.dto;

import java.time.Instant;
import java.util.List;

public final class PriceDtos {

    private PriceDtos() {
    }

    public record WorldPrice(
            int worldId,
            String world,
            int minPrice,
            int units
    ) {
    }

    public record ItemPrice(
            int itemId,
            String name,
            boolean hq,
            Integer minPrice,
            int totalUnits,
            Instant lastUploadTime,
            List<WorldPrice> worlds
    ) {
    }
}
