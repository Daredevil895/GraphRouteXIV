package com.daredevil.ffxivmarket.plan;

import static java.util.stream.Collectors.toMap;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.springframework.stereotype.Service;

import com.daredevil.ffxivmarket.catalog.CatalogService;
import com.daredevil.ffxivmarket.catalog.entity.ItemEntity;
import com.daredevil.ffxivmarket.catalog.entity.VendorOfferEntity;
import com.daredevil.ffxivmarket.catalog.model.Rows;
import com.daredevil.ffxivmarket.catalog.repo.ItemRepository;
import com.daredevil.ffxivmarket.catalog.repo.VendorOfferRepository;
import com.daredevil.ffxivmarket.common.BadRequestException;
import com.daredevil.ffxivmarket.common.NotFoundException;
import com.daredevil.ffxivmarket.common.PlanInfeasibleException;
import com.daredevil.ffxivmarket.market.MarketService;
import com.daredevil.ffxivmarket.optimize.CpSatPlanner;
import com.daredevil.ffxivmarket.plan.api.dto.PlanDtos;

@Service
public class PlanService {

    private static final Set<String> EU_DATA_CENTERS = Set.of("chaos", "light");

    private final CatalogService catalog;
    private final RecipeGraphService graphService;
    private final MarketService market;
    private final ItemRepository itemRepository;
    private final VendorOfferRepository vendorOffers;
    private final CpSatPlanner planner;

    public PlanService(CatalogService catalog,
                       RecipeGraphService graphService,
                       MarketService market,
                       ItemRepository itemRepository,
                       VendorOfferRepository vendorOffers,
                       CpSatPlanner planner) {
        this.catalog = catalog;
        this.graphService = graphService;
        this.market = market;
        this.itemRepository = itemRepository;
        this.vendorOffers = vendorOffers;
        this.planner = planner;
    }

    public PlanDtos.PlanResponse plan(PlanDtos.PlanRequest request) {
        validate(request);

        Map<Integer, Integer> targets = new LinkedHashMap<>();
        for (PlanDtos.Target target : request.targets()) {
            targets.merge(target.itemId(), target.quantity(), Integer::sum);
        }
        int maxMoves = request.maxMoves() == null ? 8 : Math.max(0, Math.min(request.maxMoves(), 20));
        boolean includeVendors = request.includeVendors() == null || request.includeVendors();

        Map<Integer, Rows.World> worldsById = catalog.findWorlds().stream()
                .collect(toMap(Rows.World::id, world -> world));
        Rows.World home = worldsById.get(request.homeWorldId());
        if (home == null) {
            throw new NotFoundException("World " + request.homeWorldId() + " not found");
        }
        if (!EU_DATA_CENTERS.contains(home.dataCenterId())) {
            throw new BadRequestException("Home world must be in Chaos or Light");
        }
        Set<Integer> materiaWorlds = worldsById.values().stream()
                .filter(world -> "materia".equals(world.dataCenterId()))
                .map(Rows.World::id)
                .collect(java.util.stream.Collectors.toSet());

        Set<Integer> buyOnly = new HashSet<>();
        Set<Integer> craftOnly = new HashSet<>();
        if (request.locks() != null) {
            for (Map.Entry<Integer, String> lock : request.locks().entrySet()) {
                String mode = lock.getValue() == null ? "" : lock.getValue().trim().toUpperCase();
                switch (mode) {
                    case "BUY" -> buyOnly.add(lock.getKey());
                    case "CRAFT" -> craftOnly.add(lock.getKey());
                    default -> throw new BadRequestException("Unknown lock '" + lock.getValue()
                            + "' for item " + lock.getKey() + " (expected BUY or CRAFT)");
                }
            }
        }
        for (Integer itemId : buyOnly) {
            if (craftOnly.contains(itemId)) {
                throw new BadRequestException("Item " + itemId + " cannot be both BUY and CRAFT");
            }
        }

        PlanModels.RecipeGraph graph = graphService.build(targets, buyOnly);
        Map<Integer, String> itemNames = itemRepository.findAllById(graph.itemIds()).stream()
                .collect(toMap(ItemEntity::getId, ItemEntity::getName));

        var snapshot = market.snapshot(graph.itemIds());
        List<PlanModels.Lot> lots = new ArrayList<>();
        for (int itemId : graph.itemIds()) {
            if (craftOnly.contains(itemId)) {
                continue;
            }
            var listings = snapshot.items().get(itemId);
            if (listings == null) {
                continue;
            }
            for (var listing : listings.listings()) {
                if (!listing.hq() && worldsById.containsKey(listing.worldId())) {
                    lots.add(new PlanModels.Lot(
                            itemId,
                            listing.worldId(),
                            listing.pricePerUnit(),
                            listing.quantity()));
                }
            }
        }

        Map<Integer, Long> vendorPrices = new HashMap<>();
        if (includeVendors) {
            for (VendorOfferEntity offer : vendorOffers.findAllById(graph.itemIds())) {
                if (!craftOnly.contains(offer.getItemId())) {
                    vendorPrices.merge(offer.getItemId(), offer.getPriceGil(), Math::min);
                }
            }
        }

        PlanModels.PlannerInput input = new PlanModels.PlannerInput(
                graph,
                List.copyOf(lots),
                Map.copyOf(vendorPrices),
                Set.copyOf(craftOnly),
                materiaWorlds,
                home.id(),
                maxMoves);

        List<PlanModels.PlannerOption> options = planner.solve(input);
        if (options.isEmpty()) {
            throw new PlanInfeasibleException(
                    "No feasible plan within " + maxMoves + " moves. Try raising maxMoves or adding worlds.");
        }

        Map<Integer, PlanModels.RecipeDef> recipeById = graph.recipes().stream()
                .collect(toMap(PlanModels.RecipeDef::id, recipe -> recipe));

        List<PlanDtos.PlanOption> plans = options.stream()
                .map(option -> toOption(option, itemNames, worldsById, recipeById, vendorPrices))
                .toList();

        return new PlanDtos.PlanResponse(snapshot.fetchedAt(), plans, List.of());
    }

    private PlanDtos.PlanOption toOption(PlanModels.PlannerOption option,
                                         Map<Integer, String> itemNames,
                                         Map<Integer, Rows.World> worldsById,
                                         Map<Integer, PlanModels.RecipeDef> recipeById,
                                         Map<Integer, Long> vendorPrices) {
        List<PlanDtos.Purchase> purchases = new ArrayList<>();
        for (PlanModels.SelectedLot selected : option.lots()) {
            PlanModels.Lot lot = selected.lot();
            Rows.World world = worldsById.get(lot.worldId());
            purchases.add(new PlanDtos.Purchase(
                    lot.worldId(),
                    world == null ? String.valueOf(lot.worldId()) : world.name(),
                    lot.itemId(),
                    name(itemNames, lot.itemId()),
                    selected.quantity(),
                    lot.pricePerUnit(),
                    (long) lot.pricePerUnit() * selected.quantity()));
        }
        for (Map.Entry<Integer, Integer> vendor : option.vendorQuantities().entrySet()) {
            long unitPrice = vendorPrices.getOrDefault(vendor.getKey(), 0L);
            purchases.add(new PlanDtos.Purchase(
                    0,
                    "NPC vendor",
                    vendor.getKey(),
                    name(itemNames, vendor.getKey()),
                    vendor.getValue(),
                    (int) unitPrice,
                    unitPrice * vendor.getValue()));
        }
        purchases.sort(Comparator.comparing(PlanDtos.Purchase::world)
                .thenComparing(PlanDtos.Purchase::itemName));

        List<PlanDtos.CraftStep> crafts = option.recipeRuns().entrySet().stream()
                .map(entry -> {
                    PlanModels.RecipeDef recipe = recipeById.get(entry.getKey());
                    return new PlanDtos.CraftStep(
                            recipe.resultItemId(),
                            name(itemNames, recipe.resultItemId()),
                            entry.getValue(),
                            recipe.yield(),
                            entry.getValue() * recipe.yield());
                })
                .sorted(Comparator.comparing(PlanDtos.CraftStep::itemName))
                .toList();

        List<PlanDtos.Leftover> leftovers = option.leftovers().entrySet().stream()
                .map(entry -> new PlanDtos.Leftover(
                        entry.getKey(),
                        name(itemNames, entry.getKey()),
                        entry.getValue()))
                .sorted(Comparator.comparing(PlanDtos.Leftover::itemName))
                .toList();

        List<String> worlds = option.worlds().stream()
                .map(id -> {
                    Rows.World world = worldsById.get(id);
                    return world == null ? String.valueOf(id) : world.name();
                })
                .toList();

        return new PlanDtos.PlanOption(
                option.moves(),
                option.totalCost(),
                List.copyOf(purchases),
                crafts,
                leftovers,
                worlds);
    }

    private static String name(Map<Integer, String> names, int itemId) {
        return names.getOrDefault(itemId, "Item " + itemId);
    }

    private static void validate(PlanDtos.PlanRequest request) {
        if (request == null) {
            throw new BadRequestException("Request body is required");
        }
        if (request.homeWorldId() == null) {
            throw new BadRequestException("homeWorldId is required");
        }
        if (request.targets() == null || request.targets().isEmpty()) {
            throw new BadRequestException("targets must contain at least one item");
        }
        for (PlanDtos.Target target : request.targets()) {
            if (target == null || target.itemId() <= 0) {
                throw new BadRequestException("Every target needs a valid itemId");
            }
            if (target.quantity() <= 0 || target.quantity() > 999) {
                throw new BadRequestException("Quantity for item " + target.itemId() + " must be between 1 and 999");
            }
        }
    }
}
