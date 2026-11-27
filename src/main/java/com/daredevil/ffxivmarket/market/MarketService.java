package com.daredevil.ffxivmarket.market;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;

import org.springframework.stereotype.Service;

import com.daredevil.ffxivmarket.catalog.entity.ItemEntity;
import com.daredevil.ffxivmarket.catalog.repo.ItemRepository;
import com.daredevil.ffxivmarket.common.PlanBusyException;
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
    private final ItemRepository items;
    private final Cache<Query, MarketModels.MarketSnapshot> cache;
    private final Timer fetchTimer;
    private final Semaphore fetchPermits;
    private final long fetchQueueTimeoutMillis;

    public MarketService(MarketDataProvider provider,
                         MarketProperties properties,
                         ItemRepository items,
                         MeterRegistry meterRegistry) {
        this.provider = provider;
        this.items = items;
        // SEC-02: bound the cache by the number of listings it holds, not by the number of
        // arbitrary id-set keys. An oversized set is evicted instead of growing the heap.
        this.cache = Caffeine.newBuilder()
                .maximumWeight(Math.max(1, properties.cacheMaxWeight()))
                .weigher((Query query, MarketModels.MarketSnapshot snapshot) -> weigh(snapshot))
                .expireAfterWrite(Duration.ofSeconds(properties.cacheTtlSeconds()))
                .recordStats()
                .build();
        CaffeineCacheMetrics.monitor(meterRegistry, cache, "market.prices");
        this.fetchTimer = Timer.builder("market.fetch")
                .description("Time spent fetching Universalis data")
                .register(meterRegistry);
        // SEC-01: the shared upstream (Universalis) is protected for /prices and for plan
        // preparation alike. Cache hits never touch this semaphore.
        this.fetchPermits = new Semaphore(Math.max(1, properties.maxConcurrentFetches()), true);
        this.fetchQueueTimeoutMillis = Math.max(1, properties.fetchQueueTimeoutMillis());
        io.micrometer.core.instrument.Gauge.builder(
                        "market.fetch.permits.available", fetchPermits, Semaphore::availablePermits)
                .description("Free Universalis fetch slots")
                .register(meterRegistry);
        io.micrometer.core.instrument.Gauge.builder(
                        "market.fetch.queue.length", fetchPermits, Semaphore::getQueueLength)
                .description("Requests waiting for a Universalis fetch slot")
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
        ids = tradeableOnly(ids);
        if (ids.isEmpty()) {
            return new MarketModels.MarketSnapshot(Instant.now(), Map.of());
        }
        Query key = new Query(ids);
        if (refresh) {
            cache.invalidate(key);
        }
        return cache.get(key, query -> fetchTimer.record(() -> loadWithPermit(query)));
    }

    /**
     * B3: non-marketable and untradable ids are never sent to Universalis. Unknown ids are
     * passed through unchanged so other callers (for example {@code /prices}) keep their
     * current behaviour.
     */
    private List<Integer> tradeableOnly(List<Integer> ids) {
        if (ids.isEmpty()) {
            return ids;
        }
        Set<Integer> blocked = new HashSet<>();
        for (ItemEntity item : items.findAllById(ids)) {
            if (!item.isMarketable() || item.isUntradable()) {
                blocked.add(item.getId());
            }
        }
        if (blocked.isEmpty()) {
            return ids;
        }
        return ids.stream().filter(id -> !blocked.contains(id)).toList();
    }

    private MarketModels.MarketSnapshot loadWithPermit(Query query) {
        boolean acquired;
        try {
            acquired = fetchPermits.tryAcquire(fetchQueueTimeoutMillis, TimeUnit.MILLISECONDS);
        } catch (InterruptedException exception) {
            Thread.currentThread().interrupt();
            throw new PlanBusyException("Market data fetch was interrupted");
        }
        if (!acquired) {
            throw new PlanBusyException("Market data provider is busy, try again in a few seconds");
        }
        try {
            return load(query);
        } finally {
            fetchPermits.release();
        }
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

    /**
     * SEC-02: weight is the number of listings stored in the snapshot. An empty snapshot
     * still costs one unit so a flood of empty id-sets cannot pin unbounded keys.
     */
    static int weigh(MarketModels.MarketSnapshot snapshot) {
        int listings = 0;
        for (MarketModels.ItemListings item : snapshot.items().values()) {
            listings += item.listings().size();
        }
        return Math.max(1, listings);
    }

    Cache<Query, MarketModels.MarketSnapshot> cacheView() {
        return cache;
    }

    public record Query(List<Integer> ids) {
        public Query {
            ids = List.copyOf(ids);
        }
    }
}
