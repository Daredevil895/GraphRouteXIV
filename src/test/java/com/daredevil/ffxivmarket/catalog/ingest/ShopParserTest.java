package com.daredevil.ffxivmarket.catalog.ingest;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

class ShopParserTest {

    private final ShopParser parser = new ShopParser();

    @Test
    void keepsCheapestOfferPerZoneAndIgnoresNonGilTrades() throws Exception {
        JsonNode shops = JsonMapper.builder().build().readTree("""
                [
                  {
                    "npcs": [1, 2],
                    "trades": [
                      {"currencies": [{"id": 1, "amount": 50}], "items": [{"id": 100, "amount": 1}]},
                      {"currencies": [{"id": 2, "amount": 5}], "items": [{"id": 101, "amount": 1}]}
                    ]
                  },
                  {
                    "npcs": [3],
                    "trades": [
                      {"currencies": [{"id": 1, "amount": 40}], "items": [{"id": 100, "amount": 1}]}
                    ]
                  }
                ]
                """);
        Map<Integer, Parsed.Npc> npcs = Map.of(
                1, new Parsed.Npc(1, "One", "Shop", 10, "Zone A", 100, null, null),
                2, new Parsed.Npc(2, "Two", "Shop", 10, "Zone A", 100, null, null),
                3, new Parsed.Npc(3, "Three", "Shop", 20, "Zone B", 200, null, null));

        List<Parsed.VendorOffer> offers = parser.gilOffers(shops, npcs);

        assertThat(offers).hasSize(2);
        assertThat(offers).anySatisfy(offer -> {
            assertThat(offer.itemId()).isEqualTo(100);
            assertThat(offer.zoneId()).isEqualTo(10);
            assertThat(offer.priceGil()).isEqualTo(50);
        });
        assertThat(offers).anySatisfy(offer -> {
            assertThat(offer.itemId()).isEqualTo(100);
            assertThat(offer.zoneId()).isEqualTo(20);
            assertThat(offer.priceGil()).isEqualTo(40);
        });
    }
}
