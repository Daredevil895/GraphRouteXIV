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
import com.daredevil.ffxivmarket.catalog.entity.VendorNpcEntity;
import com.daredevil.ffxivmarket.catalog.entity.VendorOfferEntity;
import com.daredevil.ffxivmarket.catalog.model.Rows;
import com.daredevil.ffxivmarket.catalog.repo.ItemRepository;
import com.daredevil.ffxivmarket.catalog.repo.VendorNpcRepository;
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
    private final VendorNpcRepository vendorNpcs;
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
                       VendorNpcRepository vendorNpcs,
                       CpSatPlanner planner,
                       MarketProperties marketProperties,
                       PlannerProperties plannerProperties,
                       MeterRegistry meterRegistry) {
        this.catalog = catalog;
        this.graphService = graphService;
        this.market = market;
        this.itemRepository = itemRepository;
        this.vendorOffers = vendorOffers;
        this.vendorNpcs = vendorNpcs;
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
                        prepared.vendorPrices(),
                        prepared.vendorOffers()))
                .toList();

        return new PlanDtos.PlanResponse(
                prepared.snapshot().fetchedAt(),
                prepared.strategy().name(),
                plans,
                warnings(prepared));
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

        List<PlanDtos.ItemInfo> items = prepared.graph().itemIds().stream()
                .map(itemId -> new PlanDtos.ItemInfo(
                        itemId,
                        name(prepared.itemNames(), itemId),
                        prepared.canBeHq().getOrDefault(itemId, false)))
                .sorted(Comparator.comparing(PlanDtos.ItemInfo::name))
                .toList();

        List<PlanDtos.Demand> demands = prepared.demand().entrySet().stream()
                .map(entry -> new PlanDtos.Demand(
                        entry.getKey().itemId(),
                        name(prepared.itemNames(), entry.getKey().itemId()),
                        entry.getKey().hq(),
                        entry.getValue()))
                .sorted(Comparator.comparing(PlanDtos.Demand::name)
                        .thenComparing(PlanDtos.Demand::hq))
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
                        lot.sku().itemId(),
                        lot.worldId(),
                        lot.sku().hq(),
                        lot.pricePerUnit(),
                        lot.quantity(),
                        (long) lot.pricePerUnit() * lot.quantity()))
                .toList();

        List<PlanDtos.VendorModel> vendors = prepared.vendorOffers().stream()
                .map(offer -> new PlanDtos.VendorModel(offer.itemId(), offer.price(), offer.vendor()))
                .sorted(Comparator.comparing(PlanDtos.VendorModel::itemId)
                        .thenComparingLong(PlanDtos.VendorModel::price))
                .toList();

        return new PlanDtos.PlanModelResponse(
                prepared.snapshot().fetchedAt(),
                prepared.strategy().name(),
                prepared.home().id(),
                prepared.maxMoves(),
                worlds,
                items,
                demands,
                prepared.qualityOverrides(),
                recipes,
                lots,
                vendors,
                warnings(prepared));
    }

    private PreparedPlan prepare(PlanDtos.PlanRequest request) {
        validate(request);

        Map<Integer, Integer> targets = new LinkedHashMap<>();
        Map<Sku, Integer> demand = new LinkedHashMap<>();
        for (PlanDtos.Target target : request.targets()) {
            boolean hq = parseQuality(target.quality());
            targets.merge(target.itemId(), target.quantity(), Integer::sum);
            demand.merge(new Sku(target.itemId(), hq), target.quantity(), Integer::sum);
        }
        int maxMoves = request.maxMoves() == null
                ? 8
                : Math.max(0, Math.min(request.maxMoves(), plannerProperties.maxMovesLimit()));
        boolean includeVendors = request.includeVendors() == null || request.includeVendors();
        boolean refresh = Boolean.TRUE.equals(request.refresh());
        CraftStrategy strategy = parseStrategy(request.craftStrategy());
        boolean allowFallback = Boolean.TRUE.equals(request.allowCraftFallback())
                && strategy == CraftStrategy.TARGET_ONLY;

        Map<Integer, Boolean> ingredientQuality = new HashMap<>();
        if (request.qualityOverrides() != null) {
            for (Map.Entry<Integer, String> override : request.qualityOverrides().entrySet()) {
                ingredientQuality.put(override.getKey(), parseQuality(override.getValue()));
            }
        }
        Map<Integer, String> qualityOverrides = new LinkedHashMap<>();
        ingredientQuality.forEach((itemId, hq) -> {
            if (hq) {
                qualityOverrides.put(itemId, "HQ");
            }
        });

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
        if (strategy == CraftStrategy.TARGET_ONLY) {
            for (Integer targetId : targets.keySet()) {
                if (graph.recipesByResult().containsKey(targetId) && !buyOnly.contains(targetId)) {
                    craftOnly.add(targetId);
                }
            }
        }
        if (strategy == CraftStrategy.FULL_TREE) {
            craftOnly.addAll(graph.recipesByResult().keySet());
            craftOnly.removeAll(buyOnly);
        }
        treeSize.record(graph.itemIds().size());
        List<ItemEntity> itemEntities = itemRepository.findAllById(graph.itemIds());
        Map<Integer, String> itemNames = itemEntities.stream()
                .collect(toMap(ItemEntity::getId, ItemEntity::getName));
        Map<Integer, Boolean> canBeHq = itemEntities.stream()
                .collect(toMap(ItemEntity::getId, ItemEntity::isCanBeHq));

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
                if (worldsById.containsKey(listing.worldId())) {
                    rawLots.add(new PlanModels.Lot(
                            new Sku(itemId, listing.hq()),
                            listing.worldId(),
                            listing.pricePerUnit(),
                            listing.quantity()));
                }
            }
        }
        List<PlanModels.Lot> lots = LotFilter.select(rawLots, marketProperties);

        List<PlanDtos.VendorOfferView> vendorOffersView = new ArrayList<>();
        Map<Integer, Long> vendorPrices = new HashMap<>();
        if (includeVendors) {
            List<VendorOfferEntity> offers = vendorOffers.findAllByItemIdIn(graph.itemIds());
            Set<Integer> npcIds = offers.stream()
                    .map(VendorOfferEntity::getNpcId)
                    .filter(java.util.Objects::nonNull)
                    .collect(java.util.stream.Collectors.toSet());
            Map<Integer, VendorNpcEntity> npcById = vendorNpcs.findAllById(npcIds).stream()
                    .collect(toMap(VendorNpcEntity::getId, npc -> npc));
            for (VendorOfferEntity offer : offers) {
                if (craftOnly.contains(offer.getItemId())) {
                    continue;
                }
                VendorNpcEntity npc = offer.getNpcId() == null ? null : npcById.get(offer.getNpcId());
                PlanDtos.VendorInfo info = new PlanDtos.VendorInfo(
                        offer.getNpcId() == null ? 0 : offer.getNpcId(),
                        npc == null ? null : npc.getName(),
                        npc == null ? null : npc.getTitle(),
                        offer.getZoneId() == null ? 0 : offer.getZoneId(),
                        npc == null ? null : npc.getZoneName(),
                        npc == null ? null : npc.getMapId(),
                        npc == null || npc.getX() == null ? null : npc.getX().doubleValue(),
                        npc == null || npc.getY() == null ? null : npc.getY().doubleValue());
                vendorOffersView.add(new PlanDtos.VendorOfferView(
                        offer.getItemId(), offer.getPriceGil(), info));
                vendorPrices.merge(offer.getItemId(), offer.getPriceGil(), Math::min);
            }
        }

        Set<Sku> purchasable = new HashSet<>();
        for (PlanModels.Lot lot : lots) {
            purchasable.add(lot.sku());
        }
        for (Integer itemId : vendorPrices.keySet()) {
            purchasable.add(Sku.nq(itemId));
        }
        purchasable.removeIf(sku -> craftOnly.contains(sku.itemId()));

        CraftStrategyResolver.Result resolution = CraftStrategyResolver.resolve(
                strategy,
                demand,
                graph.recipes(),
                graph.recipesByResult(),
                buyOnly,
                craftOnly,
                purchasable,
                ingredientQuality,
                itemNames,
                allowFallback);
        if (!resolution.unavailable().isEmpty()) {
            throw new ItemsUnavailableException(resolution.unavailable(), resolution.canCraftFallback());
        }
        PlanModels.RecipeGraph filteredGraph = filterGraph(graph, resolution.allowedRecipeIds());

        return new PreparedPlan(
                Map.copyOf(demand),
                maxMoves,
                worldsById,
                home,
                materiaWorlds,
                resolution.craftOnly(),
                filteredGraph,
                itemNames,
                canBeHq,
                snapshot,
                lots,
                Map.copyOf(vendorPrices),
                List.copyOf(vendorOffersView),
                Map.copyOf(ingredientQuality),
                Map.copyOf(qualityOverrides),
                strategy);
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

    private static PlanModels.PlannerInput toInput(PreparedPlan prepared) {
        return new PlanModels.PlannerInput(
                prepared.graph(),
                prepared.lots(),
                prepared.vendorPrices(),
                prepared.craftOnly(),
                prepared.materiaWorlds(),
                prepared.home().id(),
                prepared.maxMoves(),
                prepared.demand(),
                prepared.ingredientQuality());
    }

    private PlanDtos.PlanOption toOption(PlanModels.PlannerOption option,
                                         Map<Integer, String> itemNames,
                                         Map<Integer, Rows.World> worldsById,
                                         Map<Integer, PlanModels.RecipeDef> recipeById,
                                         Map<Integer, Long> vendorPrices,
                                         List<PlanDtos.VendorOfferView> vendorOffers) {
        List<PlanDtos.Purchase> purchases = new ArrayList<>();
        for (PlanModels.SelectedLot selected : option.lots()) {
            PlanModels.Lot lot = selected.lot();
            Rows.World world = worldsById.get(lot.worldId());
            purchases.add(new PlanDtos.Purchase(
                    lot.worldId(),
                    world == null ? String.valueOf(lot.worldId()) : world.name(),
                    lot.sku().itemId(),
                    name(itemNames, lot.sku().itemId()),
                    selected.quantity(),
                    lot.pricePerUnit(),
                    (long) lot.pricePerUnit() * selected.quantity(),
                    lot.sku().hq(),
                    null));
        }
        for (Map.Entry<Integer, Integer> vendor : option.vendorQuantities().entrySet()) {
            PlanDtos.VendorOfferView chosen = vendorOffers.stream()
                    .filter(offer -> offer.itemId() == vendor.getKey())
                    .min(Comparator.comparingLong(PlanDtos.VendorOfferView::price))
                    .orElse(null);
            long unitPrice = chosen == null
                    ? vendorPrices.getOrDefault(vendor.getKey(), 0L)
                    : chosen.price();
            purchases.add(new PlanDtos.Purchase(
                    0,
                    "NPC vendor",
                    vendor.getKey(),
                    name(itemNames, vendor.getKey()),
                    vendor.getValue(),
                    (int) unitPrice,
                    unitPrice * vendor.getValue(),
                    false,
                    chosen == null ? null : chosen.vendor()));
        }
        purchases.sort(Comparator.comparing(PlanDtos.Purchase::world)
                .thenComparing(PlanDtos.Purchase::itemName));

        List<PlanDtos.CraftStep> crafts = option.recipeRuns().stream()
                .map(run -> {
                    PlanModels.RecipeDef recipe = recipeById.get(run.recipeId());
                    return new PlanDtos.CraftStep(
                            recipe.resultItemId(),
                            name(itemNames, recipe.resultItemId()),
                            recipe.id(),
                            run.hq(),
                            run.times(),
                            recipe.yield(),
                            run.times() * recipe.yield(),
                            recipe.ingredients().stream()
                                    .map(ingredient -> new PlanDtos.CraftIngredient(
                                            ingredient.itemId(),
                                            name(itemNames, ingredient.itemId()),
                                            ingredient.amount()))
                                    .toList());
                })
                .sorted(Comparator.comparing(PlanDtos.CraftStep::itemName)
                        .thenComparing(PlanDtos.CraftStep::hq))
                .toList();

        List<PlanDtos.Leftover> leftovers = option.leftovers().entrySet().stream()
                .map(entry -> new PlanDtos.Leftover(
                        entry.getKey().itemId(),
                        name(itemNames, entry.getKey().itemId()),
                        entry.getValue(),
                        entry.getKey().hq()))
                .sorted(Comparator.comparing(PlanDtos.Leftover::itemName)
                        .thenComparing(PlanDtos.Leftover::hq))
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

    private static List<String> warnings(PreparedPlan prepared) {
        boolean hq = prepared.demand().keySet().stream().anyMatch(Sku::hq)
                || prepared.ingredientQuality().values().stream().anyMatch(Boolean::booleanValue);
        return hq
                ? List.of("HQ crafting chance is not modeled; the plan assumes HQ can be produced from the same ingredients.")
                : List.of();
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

    private static CraftStrategy parseStrategy(String value) {
        if (value == null || value.isBlank()) {
            return CraftStrategy.AUTO;
        }
        try {
            return CraftStrategy.valueOf(value.trim().toUpperCase());
        } catch (IllegalArgumentException exception) {
            throw new BadRequestException("Unknown craftStrategy '" + value
                    + "' (expected AUTO, TARGET_ONLY or FULL_TREE)");
        }
    }

    private static boolean parseQuality(String value) {
        if (value == null || value.isBlank()) {
            return false;
        }
        return switch (value.trim().toUpperCase()) {
            case "NQ" -> false;
            case "HQ" -> true;
            default -> throw new BadRequestException("Unknown quality '" + value + "' (expected NQ or HQ)");
        };
    }

    private static PlanModels.RecipeGraph filterGraph(PlanModels.RecipeGraph graph, Set<Integer> allowed) {
        if (allowed.size() >= graph.recipes().size()) {
            return graph;
        }
        List<PlanModels.RecipeDef> recipes = graph.recipes().stream()
                .filter(recipe -> allowed.contains(recipe.id()))
                .toList();
        Map<Integer, List<PlanModels.RecipeDef>> byResult = recipes.stream()
                .collect(java.util.stream.Collectors.groupingBy(PlanModels.RecipeDef::resultItemId));
        return new PlanModels.RecipeGraph(
                graph.itemIds(),
                Map.copyOf(byResult),
                recipes,
                graph.demand());
    }

    private record PreparedPlan(
            Map<Sku, Integer> demand,
            int maxMoves,
            Map<Integer, Rows.World> worldsById,
            Rows.World home,
            Set<Integer> materiaWorlds,
            Set<Integer> craftOnly,
            PlanModels.RecipeGraph graph,
            Map<Integer, String> itemNames,
            Map<Integer, Boolean> canBeHq,
            MarketModels.MarketSnapshot snapshot,
            List<PlanModels.Lot> lots,
            Map<Integer, Long> vendorPrices,
            List<PlanDtos.VendorOfferView> vendorOffers,
            Map<Integer, Boolean> ingredientQuality,
            Map<Integer, String> qualityOverrides,
            CraftStrategy strategy
    ) {
    }
}
