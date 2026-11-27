package com.daredevil.ffxivmarket.optimize;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

import com.daredevil.ffxivmarket.config.MarketProperties;
import com.daredevil.ffxivmarket.plan.PlanModels;
import com.daredevil.ffxivmarket.plan.Sku;

/**
 * Drops nonsense listings and keeps the search space small enough for a 2-vCPU box.
 */
public final class LotFilter {

    private LotFilter() {
    }

    public static List<PlanModels.Lot> select(List<PlanModels.Lot> lots, MarketProperties properties) {
        Map<Sku, List<PlanModels.Lot>> byItem = new LinkedHashMap<>();
        for (PlanModels.Lot lot : lots) {
            if (lot.pricePerUnit() <= 0 || lot.quantity() <= 0) {
                continue;
            }
            if (lot.pricePerUnit() > properties.maxUnitPrice()) {
                continue;
            }
            long total = (long) lot.pricePerUnit() * lot.quantity();
            if (total > properties.maxLotTotal()) {
                continue;
            }
            byItem.computeIfAbsent(lot.sku(), key -> new ArrayList<>()).add(lot);
        }

        List<PlanModels.Lot> result = new ArrayList<>();
        for (List<PlanModels.Lot> itemLots : byItem.values()) {
            result.addAll(trim(itemLots, properties));
        }
        return List.copyOf(result);
    }

    private static List<PlanModels.Lot> trim(List<PlanModels.Lot> lots, MarketProperties properties) {
        Map<Integer, List<PlanModels.Lot>> byWorld = lots.stream()
                .collect(Collectors.groupingBy(
                        PlanModels.Lot::worldId,
                        LinkedHashMap::new,
                        Collectors.toList()));

        Comparator<PlanModels.Lot> cheapestFirst = Comparator
                .comparingInt(PlanModels.Lot::pricePerUnit)
                .thenComparingInt(PlanModels.Lot::quantity);

        List<PlanModels.Lot> kept = new ArrayList<>();
        for (List<PlanModels.Lot> worldLots : byWorld.values()) {
            worldLots.stream()
                    .sorted(cheapestFirst)
                    .limit(properties.maxLotsPerWorldItem())
                    .forEach(kept::add);
        }

        if (kept.size() <= properties.maxLotsPerItem()) {
            return kept;
        }

        // Keep one lot per world first, then fill the remaining budget with the cheapest lots.
        List<PlanModels.Lot> trimmed = new ArrayList<>();
        for (List<PlanModels.Lot> worldLots : byWorld.values()) {
            worldLots.stream().min(cheapestFirst).ifPresent(trimmed::add);
        }
        Set<PlanModels.Lot> chosen = new HashSet<>(trimmed);
        for (PlanModels.Lot lot : kept.stream().sorted(cheapestFirst).toList()) {
            if (trimmed.size() >= properties.maxLotsPerItem()) {
                break;
            }
            if (chosen.add(lot)) {
                trimmed.add(lot);
            }
        }
        return trimmed;
    }
}
