package com.daredevil.ffxivmarket.market;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

class MarketServiceTest {

    @Test
    void cachesSnapshotBySortedIds() {
        CountingProvider provider = new CountingProvider();
        MarketService service = new MarketService(provider);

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
    void emptyInputDoesNotCallProvider() {
        CountingProvider provider = new CountingProvider();
        MarketService service = new MarketService(provider);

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
