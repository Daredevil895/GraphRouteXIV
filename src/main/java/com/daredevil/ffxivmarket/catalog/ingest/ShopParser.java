package com.daredevil.ffxivmarket.catalog.ingest;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.springframework.stereotype.Component;

import tools.jackson.databind.JsonNode;

@Component
public class ShopParser {

    private static final int GIL_CURRENCY_ID = 1;

    /**
     * Teamcraft shops.json contains vendor trades. We keep only pure gil trades,
     * expand them to the NPCs that sell them, and keep the cheapest offer per
     * (item, zone). This keeps all accessible locations without multiplying rows
     * for every NPC standing in the same zone.
     */
    public List<Parsed.VendorOffer> gilOffers(JsonNode shops, Map<Integer, Parsed.Npc> npcs) {
        Map<OfferKey, Parsed.VendorOffer> best = new LinkedHashMap<>();
        if (shops == null || !shops.isArray()) {
            return List.of();
        }
        for (JsonNode shop : shops) {
            List<Integer> npcIds = npcIds(shop);
            if (npcIds.isEmpty()) {
                continue;
            }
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
                    for (Integer npcId : npcIds) {
                        Parsed.Npc npc = npcs.get(npcId);
                        if (npc == null) {
                            continue;
                        }
                        Parsed.VendorOffer candidate = new Parsed.VendorOffer(
                                itemId, unitPrice, npcId, npc.zoneId());
                        OfferKey key = new OfferKey(itemId, npc.zoneId());
                        best.merge(key, candidate,
                                (first, second) -> first.priceGil() <= second.priceGil() ? first : second);
                    }
                }
            }
        }
        return List.copyOf(best.values());
    }

    private static List<Integer> npcIds(JsonNode shop) {
        JsonNode npcs = shop.get("npcs");
        if (npcs == null || !npcs.isArray()) {
            return List.of();
        }
        List<Integer> ids = new ArrayList<>(npcs.size());
        for (JsonNode npc : npcs) {
            int id = npc.asInt(0);
            if (id > 0) {
                ids.add(id);
            }
        }
        return ids;
    }

    private record OfferKey(int itemId, int zoneId) {
    }
}
