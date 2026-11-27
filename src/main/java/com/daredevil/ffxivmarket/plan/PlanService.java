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
import java.util.concurrent.TimeUnit;

import org.springframework.stereotype.Service;

import com.daredevil.ffxivmarket.catalog.CatalogService;
import com.daredevil.ffxivmarket.catalog.entity.ItemEntity;
import com.daredevil.ffxivmarket.catalog.entity.VendorOfferEntity;
import com.daredevil.ffxivmarket.catalog.model.Rows;
import com.daredevil.ffxivmarket.catalog.repo.ItemRepository;
import com.daredevil.ffxivmarket.catalog.repo.VendorOfferRepository;
import com.daredevil.ffxivmarket.common.BadRequestException;
import com.daredevil.ffxivmarket.common.NotFoundException;
import com.daredevil.ffxivmarket.common.PlanBusyException;
import com.daredevil.ffxivmarket.common.PlanInfeasibleException;
import com.daredevil.ffxivmarket.config.MarketProperties;
import com.daredevil.ffxivmarket.config.PlannerProperties;
import com.daredevil.ffxivmarket.market.MarketModels;
import com.daredevil.ffxivmarket.market.MarketService;
import com.daredevil.ffxivmarket.optimize.CpSatPlanner;
import com.daredevil.ffxivmarket.optimize.LotFilter;
import com.daredevil.ffxivmarket.plan.api.dto.PlanDtos;

import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.Timer;

@Service
public class PlanService {

    private static final Set<String> EU_DATA_CENTERS = Set.of("chaos", "light");

    private final CatalogService catalog;
    private final RecipeGraphService graphService;
    private final MarketService market;
    private final ItemRepository itemRepository;
    private final VendorOfferRepository vendorOffers;
    private final CpSatPlanner planner;
    private final MarketProperties marketProperties;
    private final Timer planTimer;
    private final java.util.concurrent.Semaphore solvePermits;
    private final long queueTimeoutMillis;
    private final PlannerProperties plannerProperties;
    private final io.micrometer.core.instrument.DistributionSummary treeSize;

    public PlanService(CatalogService catalog,
                       RecipeGraphService graphService,
                       MarketService market,
                       ItemRepository itemRepository,
                       VendorOfferRepository vendorOffers,
                       CpSatPlanner planner,
                       MarketProperties marketProperties,
                       PlannerProperties plannerProperties,
                       MeterRegistry meterRegistry) {
        this.catalog = catalog;
        this.graphService = graphService;
        this.market = market;
        this.itemRepository = itemRepository;
        this.vendorOffers = vendorOffers;
        this.planner = planner;
        this.marketProperties = marketProperties;
        this.plannerProperties = plannerProperties;
        this.planTimer = Timer.builder("plan.total")
                .description("Time spent building and solving a plan")
                .register(meterRegistry);
        this.treeSize = io.micrometer.core.instrument.DistributionSummary
                .builder("plan.recipe.items")
                .description("Number of unique items in the recipe graph")
                .register(meterRegistry);
        this.solvePermits = new java.util.concurrent.Semaphore(
                Math.max(1, plannerProperties.maxConcurrentSolves()), true);
        this.queueTimeoutMillis = Math.max(1, plannerProperties.queueTimeoutMillis());
        io.micrometer.core.instrument.Gauge.builder(
                        "planner.permits.available", solvePermits, semaphore -> semaphore.availablePermits())
                .description("Free solver slots")
                .register(meterRegistry);
        io.micrometer.core.instrument.Gauge.builder(
                        "planner.queue.length", solvePermits, semaphore -> semaphore.getQueueLength())
                .description("Requests waiting for a solver slot")
                .register(meterRegistry);
    }

    public PlanDtos.PlanResponse plan(PlanDtos.PlanRequest request) {
        return planTimer.record(() -> planInternal(request));
    }

    public PlanDtos.PlanModelResponse planModel(PlanDtos.PlanRequest request) {
        return planTimer.record(() -> modelInternal(request));
    }

    private PlanDtos.PlanResponse planInternal(PlanDtos.PlanRequest request) {
        PreparedPlan prepared = prepare(request);
        List<PlanModels.PlannerOption> options;
        acquirePermit();
        try {
            options = planner.solve(toInput(prepared));
        } finally {
            solvePermits.release();
        }
        if (options.isEmpty()) {
            throw new PlanInfeasibleException(
                    "No feasible plan within " + prepared.maxMoves()
                            + " moves. Try raising maxMoves or adding worlds.");
        }

        Map<Integer, PlanModels.RecipeDef> recipeById = prepared.graph().recipes().stream()
                .collect(toMap(PlanModels.RecipeDef::id, recipe -> recipe));

        List<PlanDtos.PlanOption> plans = options.stream()
                .map(option -> toOption(
                        option,
                        prepared.itemNames(),
                        prepared.worldsById(),
                        recipeById,
                        prepared.vendorPrices()))
                .toList();

        return new PlanDtos.PlanResponse(prepared.snapshot().fetchedAt(), plans, List.of());
    }

    private PlanDtos.PlanModelResponse modelInternal(PlanDtos.PlanRequest request) {
        PreparedPlan prepared = prepare(request);

        List<PlanDtos.WorldRef> worlds = prepared.worldsById().values().stream()
                .map(world -> new PlanDtos.WorldRef(
                        world.id(),
                        world.name(),
                        world.dataCenterId(),
                        world.physicalDc(),
                        world.region()))
                .toList();

        List<PlanDtos.ItemDemand> items = prepared.graph().itemIds().stream()
                .map(itemId -> new PlanDtos.ItemDemand(
                        itemId,
                        name(prepared.itemNames(), itemId),
                        prepared.targets().getOrDefault(itemId, 0)))
                .sorted(Comparator.comparing(PlanDtos.ItemDemand::name))
                .toList();

        List<PlanDtos.RecipeModel> recipes = prepared.graph().recipes().stream()
                .map(recipe -> new PlanDtos.RecipeModel(
                        recipe.id(),
                        recipe.resultItemId(),
                        recipe.yield(),
                        recipe.ingredients().stream()
                                .map(ingredient -> new PlanDtos.IngredientModel(
                                        ingredient.itemId(),
                                        ingredient.amount()))
                                .toList()))
                .toList();

        List<PlanDtos.LotModel> lots = prepared.lots().stream()
                .map(lot -> new PlanDtos.LotModel(
                        lot.itemId(),
                        lot.worldId(),
                        lot.pricePerUnit(),
                        lot.quantity(),
                        (long) lot.pricePerUnit() * lot.quantity()))
                .toList();

        List<PlanDtos.VendorModel> vendors = prepared.vendorPrices().entrySet().stream()
                .map(entry -> new PlanDtos.VendorModel(entry.getKey(), entry.getValue()))
                .sorted(Comparator.comparing(PlanDtos.VendorModel::itemId))
                .toList();

        return new PlanDtos.PlanModelResponse(
                prepared.snapshot().fetchedAt(),
                prepared.home().id(),
                prepared.maxMoves(),
                worlds,
                items,
                recipes,
                lots,
                vendors,
                List.of());
    }

    private PreparedPlan prepare(PlanDtos.PlanRequest request) {
        validate(request);

        Map<Integer, Integer> targets = new LinkedHashMap<>();
        for (PlanDtos.Target target : request.targets()) {
            targets.merge(target.itemId(), target.quantity(), Integer::sum);
        }
        int maxMoves = request.maxMoves() == null
                ? 8
                : Math.max(0, Math.min(request.maxMoves(), plannerProperties.maxMovesLimit()));
        boolean includeVendors = request.includeVendors() == null || request.includeVendors();
        boolean refresh = Boolean.TRUE.equals(request.refresh());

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
        treeSize.record(graph.itemIds().size());
        Map<Integer, String> itemNames = itemRepository.findAllById(graph.itemIds()).stream()
                .collect(toMap(ItemEntity::getId, ItemEntity::getName));

        MarketModels.MarketSnapshot snapshot = market.snapshot(graph.itemIds(), refresh);
        List<PlanModels.Lot> rawLots = new ArrayList<>();
        for (int itemId : graph.itemIds()) {
            if (craftOnly.contains(itemId)) {
                continue;
            }
            MarketModels.ItemListings listings = snapshot.items().get(itemId);
            if (listings == null) {
                continue;
            }
            for (MarketModels.Listing listing : listings.listings()) {
                if (!listing.hq() && worldsById.containsKey(listing.worldId())) {
                    rawLots.add(new PlanModels.Lot(
                            itemId,
                            listing.worldId(),
                            listing.pricePerUnit(),
                            listing.quantity()));
                }
            }
        }
        List<PlanModels.Lot> lots = LotFilter.select(rawLots, marketProperties);

        Map<Integer, Long> vendorPrices = new HashMap<>();
        if (includeVendors) {
            for (VendorOfferEntity offer : vendorOffers.findAllById(graph.itemIds())) {
                if (!craftOnly.contains(offer.getItemId())) {
                    vendorPrices.merge(offer.getItemId(), offer.getPriceGil(), Math::min);
                }
            }
        }

        return new PreparedPlan(
                Map.copyOf(targets),
                maxMoves,
                worldsById,
                home,
                materiaWorlds,
                Set.copyOf(craftOnly),
                graph,
                itemNames,
                snapshot,
                lots,
                Map.copyOf(vendorPrices));
    }

    private void acquirePermit() {
        try {
            if (!solvePermits.tryAcquire(queueTimeoutMillis, TimeUnit.MILLISECONDS)) {
                throw new PlanBusyException("Planner is busy, try again in a few seconds");
            }
        } catch (InterruptedException exception) {
            Thread.currentThread().interrupt();
            throw new PlanBusyException("Planner request was interrupted");
        }
    }

    private static PlanModels.PlannerInput toInput(PreparedPlan prepared) {        return new PlanModels.PlannerInput(
                prepared.graph(),
                prepared.lots(),
                prepared.vendorPrices(),
                prepared.craftOnly(),
                prepared.materiaWorlds(),
                prepared.home().id(),
                prepared.maxMoves());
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
                            recipe.id(),
                            entry.getValue(),
                            recipe.yield(),
                            entry.getValue() * recipe.yield(),
                            recipe.ingredients().stream()
                                    .map(ingredient -> new PlanDtos.CraftIngredient(
                                            ingredient.itemId(),
                                            name(itemNames, ingredient.itemId()),
                                            ingredient.amount()))
                                    .toList());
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

    private void validate(PlanDtos.PlanRequest request) {
        if (request == null) {
            throw new BadRequestException("Request body is required");
        }
        if (request.homeWorldId() == null) {
            throw new BadRequestException("homeWorldId is required");
        }
        if (request.targets() == null || request.targets().isEmpty()) {
            throw new BadRequestException("targets must contain at least one item");
        }
        if (request.targets().size() > plannerProperties.maxTargets()) {
            throw new BadRequestException("At most " + plannerProperties.maxTargets() + " targets are allowed");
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

    private record PreparedPlan(
            Map<Integer, Integer> targets,
            int maxMoves,
            Map<Integer, Rows.World> worldsById,
            Rows.World home,
            Set<Integer> materiaWorlds,
            Set<Integer> craftOnly,
            PlanModels.RecipeGraph graph,
            Map<Integer, String> itemNames,
            MarketModels.MarketSnapshot snapshot,
            List<PlanModels.Lot> lots,
            Map<Integer, Long> vendorPrices
    ) {
    }
}
