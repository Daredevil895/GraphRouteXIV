package com.daredevil.ffxivmarket.catalog.ingest;

import java.util.HashMap;
import java.util.Map;

import org.springframework.stereotype.Component;

import tools.jackson.databind.JsonNode;

@Component
public class ShopParser {

    private static final int GIL_CURRENCY_ID = 1;

    /**
     * Teamcraft shops.json contains vendor trades. We keep only pure gil trades
     * and remember the cheapest price per item.
     */
    public Map<Integer, Long> cheapestGilOffers(JsonNode shops) {
        Map<Integer, Long> best = new HashMap<>();
        if (shops == null || !shops.isArray()) {
            return best;
        }
        for (JsonNode shop : shops) {
            JsonNode trades = shop.get("trades");
            if (trades == null || !trades.isArray()) {
                continue;
            }
            for (JsonNode trade : trades) {
                JsonNode currencies = trade.get("currencies");
                if (currencies == null || !currencies.isArray() || currencies.size() != 1) {
                    continue;
                }
                JsonNode currency = currencies.get(0);
                if (currency.path("id").asInt(-1) != GIL_CURRENCY_ID) {
                    continue;
                }
                long gil = currency.path("amount").asLong(0);
                if (gil <= 0) {
                    continue;
                }
                JsonNode items = trade.get("items");
                if (items == null || !items.isArray()) {
                    continue;
                }
                for (JsonNode item : items) {
                    int itemId = item.path("id").asInt(0);
                    int amount = item.path("amount").asInt(0);
                    if (itemId <= 0 || amount <= 0) {
                        continue;
                    }
                    long unitPrice = (gil + amount - 1) / amount;
                    best.merge(itemId, unitPrice, Math::min);
                }
            }
        }
        return best;
    }
}
