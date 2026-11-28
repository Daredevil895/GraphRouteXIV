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

    /**
     * Per-item cache entry. {@code fetchedAt} is the moment this item's listings were
     * loaded (one timestamp per load batch), not the moment a particular response was
     * assembled. A snapshot's {@code fetchedAt} is the oldest of these values.
     */
    public record CachedItem(
            ItemListings listings,
            Instant fetchedAt
    ) {
    }
}
