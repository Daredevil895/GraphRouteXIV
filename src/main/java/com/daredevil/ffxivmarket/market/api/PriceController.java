package com.daredevil.ffxivmarket.market.api;

import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.daredevil.ffxivmarket.catalog.CatalogService;
import com.daredevil.ffxivmarket.common.BadRequestException;
import com.daredevil.ffxivmarket.market.MarketModels;
import com.daredevil.ffxivmarket.market.MarketService;
import com.daredevil.ffxivmarket.market.api.dto.PriceDtos;

@RestController
@RequestMapping("/api/v1/prices")
public class PriceController {

    private static final int MAX_ITEMS = 50;
    private static final int MAX_ITEM_ID = 2_000_000;

    private final MarketService market;
    private final CatalogService catalog;

    public PriceController(MarketService market, CatalogService catalog) {
        this.market = market;
        this.catalog = catalog;
    }

    @GetMapping
    public List<PriceDtos.ItemPrice> prices(
            @RequestParam(required = false) String items,
            @RequestParam(defaultValue = "false") boolean hq,
            @RequestParam(defaultValue = "false") boolean refresh) {
        List<Integer> ids = parseIds(items);
        // SEC-07/13: only known catalog ids reach Universalis. This also guarantees that
        // the response never contains a nameless 200 entry for an arbitrary integer.
        Map<Integer, String> names = new HashMap<>();
        for (Integer id : ids) {
            var item = catalog.findItem(id)
                    .orElseThrow(() -> new BadRequestException("Unknown item ID: " + id));
            names.put(id, item.name());
        }
        MarketModels.MarketSnapshot snapshot = market.snapshot(ids, refresh);
        return ids.stream()
                .map(id -> toPrice(id, names.get(id), snapshot, hq))
                .toList();
    }

    private PriceDtos.ItemPrice toPrice(int itemId, String name,
                                        MarketModels.MarketSnapshot snapshot, boolean hq) {
        MarketModels.ItemListings item = snapshot.items().get(itemId);
        if (item == null) {
            return new PriceDtos.ItemPrice(itemId, name, hq, null, 0, null, List.of());
        }

        Map<Integer, List<MarketModels.Listing>> byWorld = item.listings().stream()
                .filter(listing -> listing.hq() == hq)
                .collect(Collectors.groupingBy(
                        MarketModels.Listing::worldId,
                        LinkedHashMap::new,
                        Collectors.toList()));

        List<PriceDtos.WorldPrice> worlds = byWorld.values().stream()
                .map(listings -> {
                    MarketModels.Listing cheapest = listings.stream()
                            .min(Comparator.comparingInt(MarketModels.Listing::pricePerUnit))
                            .orElseThrow();
                    int units = listings.stream().mapToInt(MarketModels.Listing::quantity).sum();
                    return new PriceDtos.WorldPrice(
                            cheapest.worldId(),
                            cheapest.worldName(),
                            cheapest.pricePerUnit(),
                            units);
                })
                .sorted(Comparator.comparingInt(PriceDtos.WorldPrice::minPrice))
                .toList();

        Integer minPrice = worlds.isEmpty() ? null : worlds.getFirst().minPrice();
        int totalUnits = worlds.stream().mapToInt(PriceDtos.WorldPrice::units).sum();
        return new PriceDtos.ItemPrice(
                itemId,
                name,
                hq,
                minPrice,
                totalUnits,
                item.lastUploadTime(),
                worlds);
    }

    private static List<Integer> parseIds(String items) {
        if (items == null || items.isBlank()) {
            throw new BadRequestException("Parameter 'items' must contain at least one item ID");
        }
        LinkedHashSet<Integer> ids = new LinkedHashSet<>();
        for (String part : items.split(",")) {
            String value = part.trim();
            if (value.isEmpty()) {
                continue;
            }
            int itemId;
            try {
                itemId = Integer.parseInt(value);
            } catch (NumberFormatException exception) {
                throw new BadRequestException("Invalid item ID: " + value);
            }
            if (itemId < 1 || itemId > MAX_ITEM_ID) {
                throw new BadRequestException(
                        "Invalid item ID: " + itemId + " (must be between 1 and " + MAX_ITEM_ID + ")");
            }
            ids.add(itemId);
        }
        if (ids.isEmpty()) {
            throw new BadRequestException("Parameter 'items' must contain at least one item ID");
        }
        if (ids.size() > MAX_ITEMS) {
            throw new BadRequestException("At most " + MAX_ITEMS + " item IDs are allowed per request");
        }
        return List.copyOf(ids);
    }
}
