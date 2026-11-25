package com.daredevil.ffxivmarket.catalog.ingest;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;

import org.junit.jupiter.api.Test;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

class ShopParserTest {

    private final ShopParser parser = new ShopParser();

    @Test
    void keepsOnlyPureGilTradesAndCheapestPrice() throws Exception {
        JsonNode shops = JsonMapper.builder().build().readTree("""
                [
                  {
                    "trades": [
                      {"currencies": [{"id": 1, "amount": 108}], "items": [{"id": 4594, "amount": 1}]},
                      {"currencies": [{"id": 1, "amount": 200}], "items": [{"id": 4595, "amount": 2}]},
                      {"currencies": [{"id": 2, "amount": 5}], "items": [{"id": 4596, "amount": 1}]}
                    ]
                  },
                  {
                    "trades": [
                      {"currencies": [{"id": 1, "amount": 100}], "items": [{"id": 4594, "amount": 1}]}
                    ]
                  }
                ]
                """);

        Map<Integer, Long> offers = parser.cheapestGilOffers(shops);

        assertThat(offers).containsEntry(4594, 100L).containsEntry(4595, 100L);
        assertThat(offers).doesNotContainKey(4596);
    }
}
