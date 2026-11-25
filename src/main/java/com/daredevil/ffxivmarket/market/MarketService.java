package com.daredevil.ffxivmarket.market;

import java.time.Duration;
import java.time.Instant;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;

import org.springframework.stereotype.Service;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;

@Service
public class MarketService {

    static final int LISTINGS_PER_ITEM = 50;

    private final MarketDataProvider provider;
    private final Cache<Query, MarketModels.MarketSnapshot> cache = Caffeine.newBuilder()
            .maximumSize(500)
            .expireAfterWrite(Duration.ofSeconds(90))
            .build();

    public MarketService(MarketDataProvider provider) {
        this.provider = provider;
    }

    public MarketModels.MarketSnapshot snapshot(Collection<Integer> itemIds) {
        List<Integer> ids = itemIds.stream()
                .filter(Objects::nonNull)
                .distinct()
                .sorted()
                .toList();
        if (ids.isEmpty()) {
            return new MarketModels.MarketSnapshot(Instant.now(), Map.of());
        }
        return cache.get(new Query(ids), this::load);
    }

    private MarketModels.MarketSnapshot load(Query query) {
        Map<Integer, MarketModels.ItemListings> merged = new HashMap<>();
        mergeRegion(merged, provider.fetchRegion("Europe", query.ids(), LISTINGS_PER_ITEM));
        mergeRegion(merged, provider.fetchRegion("Oceania", query.ids(), LISTINGS_PER_ITEM));
        return new MarketModels.MarketSnapshot(Instant.now(), merged);
    }

    private static void mergeRegion(Map<Integer, MarketModels.ItemListings> target,
                                    Map<Integer, MarketModels.ItemListings> region) {
        region.forEach((itemId, incoming) -> target.merge(itemId, incoming, MarketService::combine));
    }

    private static MarketModels.ItemListings combine(MarketModels.ItemListings first,
                                                     MarketModels.ItemListings second) {
        List<MarketModels.Listing> listings = new java.util.ArrayList<>(first.listings());
        listings.addAll(second.listings());
        Instant lastUpload;
        if (first.lastUploadTime() == null) {
            lastUpload = second.lastUploadTime();
        } else if (second.lastUploadTime() == null) {
            lastUpload = first.lastUploadTime();
        } else {
            lastUpload = first.lastUploadTime().isAfter(second.lastUploadTime())
                    ? first.lastUploadTime()
                    : second.lastUploadTime();
        }
        return new MarketModels.ItemListings(first.itemId(), lastUpload, List.copyOf(listings));
    }

    public record Query(List<Integer> ids) {
        public Query {
            ids = List.copyOf(ids);
        }
    }
}
