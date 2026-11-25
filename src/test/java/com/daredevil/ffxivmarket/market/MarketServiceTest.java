package com.daredevil.ffxivmarket.market;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.stream.IntStream;

import org.junit.jupiter.api.Test;

import com.daredevil.ffxivmarket.config.MarketProperties;

import io.micrometer.core.instrument.simple.SimpleMeterRegistry;

class MarketServiceTest {

    private static final MarketProperties PROPERTIES =
            new MarketProperties(300, 50_000_000, 500_000_000, 60, 20);

    @Test
    void cachesSnapshotBySortedIds() {
        CountingProvider provider = new CountingProvider();
        MarketService service = new MarketService(provider, PROPERTIES, new SimpleMeterRegistry());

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
        MarketService service = new MarketService(provider, PROPERTIES, new SimpleMeterRegistry());

        service.snapshot(IntStream.rangeClosed(1, 200).boxed().toList());

        assertThat(provider.europeCalls).isEqualTo(3);
        assertThat(provider.oceaniaCalls).isEqualTo(3);
    }

    @Test
    void refreshBypassesCache() {
        CountingProvider provider = new CountingProvider();
        MarketService service = new MarketService(provider, PROPERTIES, new SimpleMeterRegistry());

        service.snapshot(List.of(5371));
        service.snapshot(List.of(5371), true);

        assertThat(provider.europeCalls).isEqualTo(2);
        assertThat(provider.oceaniaCalls).isEqualTo(2);
    }

    @Test
    void emptyInputDoesNotCallProvider() {
        CountingProvider provider = new CountingProvider();
        MarketService service = new MarketService(provider, PROPERTIES, new SimpleMeterRegistry());

        assertThat(service.snapshot(List.of()).items()).isEmpty();
        assertThat(provider.europeCalls).isZero();
        assertThat(provider.oceaniaCalls).isZero();
    }

    private static final class CountingProvider implements MarketDataProvider {

        private int europeCalls;
        private int oceaniaCalls;

        @Override
        public Map<Integer, MarketModels.ItemListings> fetchRegion(String region,
                                                                   List<Integer> itemIds,
                                                                   int listingsLimit) {
            if ("Europe".equals(region)) {
                europeCalls++;
                return Map.of(5371, new MarketModels.ItemListings(
                        5371,
                        Instant.now(),
                        List.of(new MarketModels.Listing(39, "Omega", 450, 9, false, Instant.now()))));
            }
            oceaniaCalls++;
            return Map.of(5371, new MarketModels.ItemListings(
                    5371,
                    Instant.now(),
                    List.of(new MarketModels.Listing(87, "Sophia", 499, 220, false, Instant.now()))));
        }
    }
}
