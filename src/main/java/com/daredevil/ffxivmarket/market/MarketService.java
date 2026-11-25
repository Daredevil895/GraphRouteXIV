package com.daredevil.ffxivmarket.market;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;

import org.springframework.stereotype.Service;

import com.daredevil.ffxivmarket.config.MarketProperties;
import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;

import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.Timer;
import io.micrometer.core.instrument.binder.cache.CaffeineCacheMetrics;

@Service
public class MarketService {

    static final int LISTINGS_PER_ITEM = 50;
    private static final int MAX_IDS_PER_REQUEST = 90;

    private final MarketDataProvider provider;
    private final Cache<Query, MarketModels.MarketSnapshot> cache;
    private final Timer fetchTimer;

    public MarketService(MarketDataProvider provider,
                         MarketProperties properties,
                         MeterRegistry meterRegistry) {
        this.provider = provider;
        this.cache = Caffeine.newBuilder()
                .maximumSize(500)
                .expireAfterWrite(Duration.ofSeconds(properties.cacheTtlSeconds()))
                .recordStats()
                .build();
        CaffeineCacheMetrics.monitor(meterRegistry, cache, "market.prices");
        this.fetchTimer = Timer.builder("market.fetch")
                .description("Time spent fetching Universalis data")
                .register(meterRegistry);
    }

    public MarketModels.MarketSnapshot snapshot(Collection<Integer> itemIds) {
        return snapshot(itemIds, false);
    }

    public MarketModels.MarketSnapshot snapshot(Collection<Integer> itemIds, boolean refresh) {
        List<Integer> ids = itemIds.stream()
                .filter(Objects::nonNull)
                .distinct()
                .sorted()
                .toList();
        if (ids.isEmpty()) {
            return new MarketModels.MarketSnapshot(Instant.now(), Map.of());
        }
        Query key = new Query(ids);
        if (refresh) {
            cache.invalidate(key);
        }
        return cache.get(key, query -> fetchTimer.record(() -> load(query)));
    }

    private MarketModels.MarketSnapshot load(Query query) {
        Map<Integer, MarketModels.ItemListings> merged = new HashMap<>();
        List<Integer> ids = query.ids();
        for (int from = 0; from < ids.size(); from += MAX_IDS_PER_REQUEST) {
            List<Integer> chunk = ids.subList(from, Math.min(from + MAX_IDS_PER_REQUEST, ids.size()));
            mergeRegion(merged, provider.fetchRegion("Europe", chunk, LISTINGS_PER_ITEM));
            mergeRegion(merged, provider.fetchRegion("Oceania", chunk, LISTINGS_PER_ITEM));
        }
        return new MarketModels.MarketSnapshot(Instant.now(), merged);
    }

    private static void mergeRegion(Map<Integer, MarketModels.ItemListings> target,
                                    Map<Integer, MarketModels.ItemListings> region) {
        region.forEach((itemId, incoming) -> target.merge(itemId, incoming, MarketService::combine));
    }

    private static MarketModels.ItemListings combine(MarketModels.ItemListings first,
                                                     MarketModels.ItemListings second) {
        List<MarketModels.Listing> listings = new ArrayList<>(first.listings());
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
