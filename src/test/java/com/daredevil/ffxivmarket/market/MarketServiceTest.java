package com.daredevil.ffxivmarket.market;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.time.Instant;
import java.util.ArrayList;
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
    void cachesSnapshotBySortedIds() {
        CountingProvider provider = new CountingProvider();
        MarketService service = service(provider, mock(ItemRepository.class));

        var first = service.snapshot(List.of(5388, 5371));
        var second = service.snapshot(List.of(5371, 5388));

        assertThat(first.items()).containsKey(5371);
        assertThat(second.items()).containsKey(5371);
        assertThat(first.items().get(5371).listings())
                .extracting(MarketModels.Listing::worldName)
                .containsExactlyInAnyOrder("Omega", "Sophia");
        assertThat(provider.europeCalls).isEqualTo(1);
        assertThat(provider.oceaniaCalls).isEqualTo(1);
    }

    @Test
    void batchesLargeItemSets() {
        CountingProvider provider = new CountingProvider();
        MarketService service = service(provider, mock(ItemRepository.class));

        service.snapshot(IntStream.rangeClosed(1, 200).boxed().toList());

        assertThat(provider.europeCalls).isEqualTo(3);
        assertThat(provider.oceaniaCalls).isEqualTo(3);
    }

    @Test
    void refreshBypassesCache() {
        CountingProvider provider = new CountingProvider();
        MarketService service = service(provider, mock(ItemRepository.class));

        service.snapshot(List.of(5371));
        service.snapshot(List.of(5371), true);

        assertThat(provider.europeCalls).isEqualTo(2);
        assertThat(provider.oceaniaCalls).isEqualTo(2);
    }

    @Test
    void emptyInputDoesNotCallProvider() {
        CountingProvider provider = new CountingProvider();
        MarketService service = service(provider, mock(ItemRepository.class));

        assertThat(service.snapshot(List.of()).items()).isEmpty();
        assertThat(provider.europeCalls).isZero();
        assertThat(provider.oceaniaCalls).isZero();
    }

    @Test
    void nonMarketableItemsNeverReachProvider() {
        CountingProvider provider = new CountingProvider();
        ItemRepository items = mock(ItemRepository.class);
        ItemEntity wand = item(198, false, true);
        ItemEntity lumber = item(5371, true, false);
        when(items.findAllById(any())).thenReturn(List.of(wand, lumber));
        MarketService service = service(provider, items);

        MarketModels.MarketSnapshot snapshot = service.snapshot(List.of(198, 5371));

        assertThat(provider.europeIds).doesNotContain(198).contains(5371);
        assertThat(provider.oceaniaIds).doesNotContain(198).contains(5371);
        assertThat(snapshot.items()).doesNotContainKey(198).containsKey(5371);
    }

    @Test
    void onlyNonMarketableItemsDoNotCallProviderAtAll() {
        CountingProvider provider = new CountingProvider();
        ItemRepository items = mock(ItemRepository.class);
        ItemEntity wand = item(198, false, true);
        when(items.findAllById(any())).thenReturn(List.of(wand));
        MarketService service = service(provider, items);

        assertThat(service.snapshot(List.of(198)).items()).isEmpty();
        assertThat(provider.europeCalls).isZero();
        assertThat(provider.oceaniaCalls).isZero();
    }

    @Test
    void weigherCountsListingsNotKeys() {
        MarketModels.MarketSnapshot snapshot = new MarketModels.MarketSnapshot(
                Instant.now(),
                Map.of(
                        1, listings(1, 2),
                        2, listings(2, 3)));
        MarketModels.MarketSnapshot empty = new MarketModels.MarketSnapshot(
                Instant.now(), Map.of());

        assertThat(MarketService.weigh(snapshot)).isEqualTo(5);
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
            assertThat(first.get(5, TimeUnit.SECONDS).items()).isEmpty();
        } finally {
            provider.release.countDown();
            executor.shutdownNow();
        }
    }

    private static MarketModels.ItemListings listings(int itemId, int count) {
        List<MarketModels.Listing> listings = IntStream.range(0, count)
                .mapToObj(index -> new MarketModels.Listing(
                        39, "Omega", 100 + index, 1, false, Instant.now()))
                .toList();
        return new MarketModels.ItemListings(itemId, Instant.now(), listings);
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
            return itemIds.stream().collect(java.util.stream.Collectors.toMap(
                    itemId -> itemId,
                    itemId -> listings(itemId, listingsPerItem)));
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

    private static final class CountingProvider implements MarketDataProvider {

        private int europeCalls;
        private int oceaniaCalls;
        private List<Integer> europeIds = List.of();
        private List<Integer> oceaniaIds = List.of();

        @Override
        public Map<Integer, MarketModels.ItemListings> fetchRegion(String region,
                                                                   List<Integer> itemIds,
                                                                   int listingsLimit) {
            if ("Europe".equals(region)) {
                europeCalls++;
                europeIds = new ArrayList<>(itemIds);
                return Map.of(5371, new MarketModels.ItemListings(
                        5371,
                        Instant.now(),
                        List.of(new MarketModels.Listing(39, "Omega", 450, 9, false, Instant.now()))));
            }
            oceaniaCalls++;
            oceaniaIds = new ArrayList<>(itemIds);
            return Map.of(5371, new MarketModels.ItemListings(
                    5371,
                    Instant.now(),
                    List.of(new MarketModels.Listing(87, "Sophia", 499, 220, false, Instant.now()))));
        }
    }
}
