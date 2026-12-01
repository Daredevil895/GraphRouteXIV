package com.daredevil.ffxivmarket.market;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.stream.IntStream;

import org.junit.jupiter.api.Test;

import com.daredevil.ffxivmarket.catalog.entity.ItemEntity;
import com.daredevil.ffxivmarket.catalog.repo.ItemRepository;
import com.daredevil.ffxivmarket.common.PlanBusyException;
import com.daredevil.ffxivmarket.config.MarketProperties;

import io.micrometer.core.instrument.simple.SimpleMeterRegistry;

class MarketServiceTest {

    private static final MarketProperties PROPERTIES =
            new MarketProperties(300, 50_000_000, 500_000_000, 60, 20, 50_000, 6, 10_000);

    @Test
    void overlappingSetsReuseTheSameItemEntries() {
        StubProvider provider = new StubProvider();
        MarketService service = service(provider, mock(ItemRepository.class));

        var first = service.snapshot(List.of(5388, 5371));
        var second = service.snapshot(List.of(5371, 5388, 5389));

        assertThat(first.items()).containsOnlyKeys(5371, 5388);
        assertThat(second.items()).containsOnlyKeys(5371, 5388, 5389);
        assertThat(first.items().get(5371).listings())
                .extracting(MarketModels.Listing::worldName)
                .containsExactlyInAnyOrder("Omega", "Sophia");
        // Only 5389 is missing on the second call; 5371/5388 must not be re-fetched.
        assertThat(provider.calls).hasSize(2);
        assertThat(provider.calls.getFirst().ids()).containsExactly(5371, 5388);
        assertThat(provider.calls.getLast().ids()).containsExactly(5389);
        assertThat(provider.regionCalls).containsOnly(
                Map.entry("North-America", 2),
                Map.entry("Europe", 2),
                Map.entry("Oceania", 2),
                Map.entry("Japan", 2));
    }

    @Test
    void batchesLargeItemSets() {
        StubProvider provider = new StubProvider();
        MarketService service = service(provider, mock(ItemRepository.class));

        service.snapshot(IntStream.rangeClosed(1, 200).boxed().toList());

        assertThat(provider.calls).hasSize(3);
        assertThat(provider.calls).extracting(call -> call.ids().size())
                .containsExactly(90, 90, 20);
        assertThat(provider.regionCalls).containsOnly(
                Map.entry("North-America", 3),
                Map.entry("Europe", 3),
                Map.entry("Oceania", 3),
                Map.entry("Japan", 3));
    }

    @Test
    void refreshInvalidatesOnlyRequestedItems() {
        StubProvider provider = new StubProvider();
        MarketService service = service(provider, mock(ItemRepository.class));

        service.snapshot(List.of(1, 2));
        assertThat(provider.calls).hasSize(1);

        service.snapshot(List.of(2), true);
        assertThat(provider.calls).hasSize(2);
        assertThat(provider.calls.getLast().ids()).containsExactly(2);

        // Item 1 was not invalidated and must still be served from the cache.
        var snapshot = service.snapshot(List.of(1));
        assertThat(provider.calls).hasSize(2);
        assertThat(snapshot.items()).containsKey(1);
    }

    @Test
    void snapshotFetchedAtIsTheOldestItemTimestamp() {
        StubProvider provider = new StubProvider();
        MarketService service = service(provider, mock(ItemRepository.class));
        Instant oldest = Instant.parse("2026-11-27T21:41:08.973Z");
        Instant newest = Instant.parse("2026-11-27T21:46:08.973Z");
        service.cacheView().put(1, new MarketModels.CachedItem(listings(1, 1, newest), newest));
        service.cacheView().put(2, new MarketModels.CachedItem(listings(2, 1, oldest), oldest));

        var snapshot = service.snapshot(List.of(1, 2));

        assertThat(snapshot.fetchedAt()).isEqualTo(oldest);
        assertThat(provider.calls).isEmpty();
    }

    @Test
    void emptyInputDoesNotCallProvider() {
        StubProvider provider = new StubProvider();
        MarketService service = service(provider, mock(ItemRepository.class));

        var snapshot = service.snapshot(List.of());

        assertThat(snapshot.items()).isEmpty();
        assertThat(snapshot.fetchedAt()).isNotNull();
        assertThat(provider.calls).isEmpty();
    }

    @Test
    void providerReturningNothingStillYieldsOneCachedEntryPerItem() {
        MarketDataProvider empty = (region, ids, limit) -> Map.of();
        MarketService service = service(empty, mock(ItemRepository.class));

        var first = service.snapshot(List.of(700, 701));
        var second = service.snapshot(List.of(700, 701));

        assertThat(first.items()).containsOnlyKeys(700, 701);
        assertThat(first.items().get(700).listings()).isEmpty();
        assertThat(first.items().get(700).lastUploadTime()).isNull();
        assertThat(second.items()).containsOnlyKeys(700, 701);
        // getAll would have thrown if the mapping function had skipped an id.
        assertThat(service.cacheView().getIfPresent(701)).isNotNull();
    }

    @Test
    void nonMarketableItemsNeverReachProvider() {
        StubProvider provider = new StubProvider();
        ItemRepository items = mock(ItemRepository.class);
        ItemEntity wand = item(198, false, true);
        ItemEntity lumber = item(5371, true, false);
        when(items.findAllById(any())).thenReturn(List.of(wand, lumber));
        MarketService service = service(provider, items);

        MarketModels.MarketSnapshot snapshot = service.snapshot(List.of(198, 5371));

        assertThat(provider.calls).singleElement()
                .satisfies(call -> assertThat(call.ids()).containsExactly(5371));
        assertThat(snapshot.items()).doesNotContainKey(198).containsKey(5371);
    }

    @Test
    void onlyNonMarketableItemsDoNotCallProviderAtAll() {
        StubProvider provider = new StubProvider();
        ItemRepository items = mock(ItemRepository.class);
        ItemEntity wand = item(198, false, true);
        when(items.findAllById(any())).thenReturn(List.of(wand));
        MarketService service = service(provider, items);

        assertThat(service.snapshot(List.of(198)).items()).isEmpty();
        assertThat(provider.calls).isEmpty();
    }

    @Test
    void weigherCountsListingsAndEmptyEntryCostsOne() {
        MarketModels.CachedItem dense = new MarketModels.CachedItem(listings(1, 5, Instant.now()), Instant.now());
        MarketModels.CachedItem empty = new MarketModels.CachedItem(
                new MarketModels.ItemListings(2, null, List.of()), Instant.now());

        assertThat(MarketService.weigh(dense)).isEqualTo(5);
        assertThat(MarketService.weigh(empty)).isEqualTo(1);
    }

    @Test
    void cacheEvictsByListingWeight() {
        MarketProperties dense = new MarketProperties(
                300, 50_000_000, 500_000_000, 60, 20, 10, 6, 10_000);
        MarketService service = new MarketService(
                new ListingProvider(5), dense, mock(ItemRepository.class), new SimpleMeterRegistry());

        for (int id = 1; id <= 4; id++) {
            service.snapshot(List.of(id));
        }
        service.cacheView().cleanUp();

        assertThat(service.cacheView().estimatedSize()).isLessThanOrEqualTo(2);
        assertThat(service.cacheView().stats().evictionCount()).isPositive();
    }

    @Test
    void entriesExpireIndependentlyAfterTtl() throws Exception {
        MarketProperties shortTtl = new MarketProperties(
                1, 50_000_000, 500_000_000, 60, 20, 50_000, 6, 10_000);
        StubProvider provider = new StubProvider();
        MarketService service = new MarketService(
                provider, shortTtl, mock(ItemRepository.class), new SimpleMeterRegistry());

        service.snapshot(List.of(1));
        assertThat(provider.calls).hasSize(1);

        Thread.sleep(1_300);
        service.snapshot(List.of(1));

        assertThat(provider.calls).hasSize(2);
    }

    @Test
    void fetchSemaphoreRejectsWhenUniversalisSlotsAreExhausted() throws Exception {
        MarketProperties limited = new MarketProperties(
                300, 50_000_000, 500_000_000, 60, 20, 50_000, 1, 50);
        BlockingProvider provider = new BlockingProvider();
        MarketService service = new MarketService(
                provider, limited, mock(ItemRepository.class), new SimpleMeterRegistry());
        var executor = Executors.newSingleThreadExecutor();
        try {
            var first = executor.submit(() -> service.snapshot(List.of(1)));
            assertThat(provider.entered.await(5, TimeUnit.SECONDS)).isTrue();

            assertThatThrownBy(() -> service.snapshot(List.of(2)))
                    .isInstanceOf(PlanBusyException.class);

            provider.release.countDown();
            assertThat(first.get(5, TimeUnit.SECONDS).items()).containsKey(1);
        } finally {
            provider.release.countDown();
            executor.shutdownNow();
        }
    }

    private static MarketModels.ItemListings listings(int itemId, int count, Instant upload) {
        List<MarketModels.Listing> listings = IntStream.range(0, count)
                .mapToObj(index -> new MarketModels.Listing(
                        39, "Omega", 100 + index, 1, false, upload))
                .toList();
        return new MarketModels.ItemListings(itemId, upload, listings);
    }

    private static final class ListingProvider implements MarketDataProvider {

        private final int listingsPerItem;

        private ListingProvider(int listingsPerItem) {
            this.listingsPerItem = listingsPerItem;
        }

        @Override
        public Map<Integer, MarketModels.ItemListings> fetchRegion(String region,
                                                                   List<Integer> itemIds,
                                                                   int listingsLimit) {
            Instant now = Instant.now();
            return itemIds.stream().collect(java.util.stream.Collectors.toMap(
                    itemId -> itemId,
                    itemId -> listings(itemId, listingsPerItem, now)));
        }
    }

    private static final class BlockingProvider implements MarketDataProvider {

        private final CountDownLatch entered = new CountDownLatch(1);
        private final CountDownLatch release = new CountDownLatch(1);
        private final AtomicBoolean firstCall = new AtomicBoolean(true);

        @Override
        public Map<Integer, MarketModels.ItemListings> fetchRegion(String region,
                                                                   List<Integer> itemIds,
                                                                   int listingsLimit) {
            if (firstCall.compareAndSet(true, false)) {
                entered.countDown();
                try {
                    release.await(5, TimeUnit.SECONDS);
                } catch (InterruptedException exception) {
                    Thread.currentThread().interrupt();
                }
            }
            return Map.of();
        }
    }

    private static MarketService service(MarketDataProvider provider, ItemRepository items) {
        return new MarketService(provider, PROPERTIES, items, new SimpleMeterRegistry());
    }

    private static ItemEntity item(int id, boolean marketable, boolean untradable) {
        ItemEntity item = mock(ItemEntity.class);
        when(item.getId()).thenReturn(id);
        when(item.isMarketable()).thenReturn(marketable);
        when(item.isUntradable()).thenReturn(untradable);
        return item;
    }

    private record Call(List<Integer> ids) {
    }

    private static final class StubProvider implements MarketDataProvider {

        private final List<Call> calls = new ArrayList<>();
        private final Map<String, Integer> regionCalls = new HashMap<>();
        private final Map<Integer, Integer> sequence = new HashMap<>();

        @Override
        public Map<Integer, MarketModels.ItemListings> fetchRegion(String region,
                                                                   List<Integer> itemIds,
                                                                   int listingsLimit) {
            regionCalls.merge(region, 1, Integer::sum);
            if ("Europe".equals(region)) {
                calls.add(new Call(List.copyOf(itemIds)));
            }
            if (!"Europe".equals(region) && !"Oceania".equals(region)) {
                return Map.of();
            }
            boolean europe = "Europe".equals(region);
            Map<Integer, MarketModels.ItemListings> result = new LinkedHashMap<>();
            Instant now = Instant.now();
            for (Integer itemId : itemIds) {
                int n = sequence.merge(itemId, 1, Integer::sum);
                int worldId = europe ? 39 : 87;
                String worldName = europe ? "Omega" : "Sophia";
                result.put(itemId, new MarketModels.ItemListings(
                        itemId, now, List.of(new MarketModels.Listing(
                        worldId, worldName, (europe ? 400 : 500) + n, europe ? 9 : 20, false, now))));
            }
            return result;
        }
    }
}
