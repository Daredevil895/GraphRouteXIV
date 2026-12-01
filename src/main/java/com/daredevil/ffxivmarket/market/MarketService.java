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
    private final Cache<Integer, MarketModels.CachedItem> cache;
    private final Timer fetchTimer;
    private final Semaphore fetchPermits;
    private final long fetchQueueTimeoutMillis;

    public MarketService(MarketDataProvider provider,
                         MarketProperties properties,
                         ItemRepository items,
                         MeterRegistry meterRegistry) {
        this.provider = provider;
        this.items = items;
        // SEC-02 + round 5: cache one entry per itemId, so overlapping id sets reuse the
        // same listings. Weight is the number of listings in an item entry, not the number
        // of arbitrary id-set keys; an oversized catalogue is still bounded by weight.
        this.cache = Caffeine.newBuilder()
                .maximumWeight(Math.max(1, properties.cacheMaxWeight()))
                .weigher((Integer itemId, MarketModels.CachedItem cached) -> weigh(cached))
                .expireAfterWrite(Duration.ofSeconds(properties.cacheTtlSeconds()))
                .recordStats()
                .build();
        CaffeineCacheMetrics.monitor(meterRegistry, cache, "market.prices");
        io.micrometer.core.instrument.Gauge.builder("market.prices.weight", cache,
                        c -> c.policy().eviction()
                                .map(eviction -> eviction.weightedSize().orElse(0L))
                                .orElse(0L))
                .description("Listings held in the price cache (evicts near cache-max-weight)")
                .register(meterRegistry);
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

    /**
     * Builds a snapshot from per-item cache entries.
     *
     * <p>{@code fetchedAt} is the <em>oldest</em> item timestamp in the snapshot: freshness
     * must be conservative, because some of the listings may have been cached several
     * minutes ago while others were fetched just now. {@code refresh} invalidates only the
     * requested item ids; unrelated cached items are reused.
     */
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
        if (refresh) {
            cache.invalidateAll(ids);
        }
        Map<Integer, MarketModels.CachedItem> cached = cache.getAll(
                ids, missing -> fetchTimer.record(() -> loadItems(missing)));

        Map<Integer, MarketModels.ItemListings> listings = new HashMap<>();
        Instant fetchedAt = null;
        for (Integer itemId : ids) {
            MarketModels.CachedItem entry = cached.get(itemId);
            if (entry == null) {
                continue;
            }
            listings.put(itemId, entry.listings());
            if (fetchedAt == null || entry.fetchedAt().isBefore(fetchedAt)) {
                fetchedAt = entry.fetchedAt();
            }
        }
        return new MarketModels.MarketSnapshot(
                fetchedAt == null ? Instant.now() : fetchedAt, listings);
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

    /**
     * Loads a Caffeine {@code getAll} batch. One fetch permit is held for the whole batch,
     * then ids are chunked by 90 per region (all four Universalis regions) and merged.
     *
     * <p>Caffeine requires an entry for every requested key, so every missing id is
     * present in the result even when the provider returns nothing for it. The timestamp
     * is taken once after the batch finishes and shared by all entries in it; a later
     * snapshot that combines batches reports the oldest value.
     */
    private Map<Integer, MarketModels.CachedItem> loadItems(Collection<? extends Integer> missing) {
        List<Integer> ids = missing.stream().map(Integer::valueOf).distinct().sorted().toList();
        if (ids.isEmpty()) {
            return Map.of();
        }
        acquireFetchPermit();
        try {
            Map<Integer, MarketModels.ItemListings> merged = new HashMap<>();
            List<String> regions = List.of("North-America", "Europe", "Oceania", "Japan");
            for (int from = 0; from < ids.size(); from += MAX_IDS_PER_REQUEST) {
                List<Integer> chunk = ids.subList(from, Math.min(from + MAX_IDS_PER_REQUEST, ids.size()));
                for (String region : regions) {
                    mergeRegion(merged, provider.fetchRegion(region, chunk, LISTINGS_PER_ITEM));
                }
            }
            Instant fetchedAt = Instant.now();
            Map<Integer, MarketModels.CachedItem> result = new HashMap<>();
            for (Integer itemId : ids) {
                MarketModels.ItemListings listing = merged.get(itemId);
                if (listing == null) {
                    listing = new MarketModels.ItemListings(itemId, null, List.of());
                }
                result.put(itemId, new MarketModels.CachedItem(listing, fetchedAt));
            }
            return result;
        } finally {
            fetchPermits.release();
        }
    }

    private void acquireFetchPermit() {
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
     * Round 5: an item entry is weighted by its listing count. An empty (or unknown) item
     * still costs one unit so a flood of empty items cannot pin unbounded keys.
     */
    static int weigh(MarketModels.CachedItem cached) {
        return Math.max(1, cached.listings().listings().size());
    }

    Cache<Integer, MarketModels.CachedItem> cacheView() {
        return cache;
    }
}
