package com.daredevil.ffxivmarket.market;

import java.time.Instant;
import java.util.List;
import java.util.Map;

public final class MarketModels {

    private MarketModels() {
    }

    public record Listing(
            int worldId,
            String worldName,
            int pricePerUnit,
            int quantity,
            boolean hq,
            Instant lastReviewTime
    ) {
    }

    public record ItemListings(
            int itemId,
            Instant lastUploadTime,
            List<Listing> listings
    ) {
    }

    public record MarketSnapshot(
            Instant fetchedAt,
            Map<Integer, ItemListings> items
    ) {
        public MarketSnapshot {
            items = Map.copyOf(items);
        }
    }
}
