package com.daredevil.ffxivmarket.plan;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.junit.jupiter.api.Test;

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
import com.daredevil.ffxivmarket.config.MarketProperties;
import com.daredevil.ffxivmarket.config.PlannerProperties;
import com.daredevil.ffxivmarket.market.MarketService;
import com.daredevil.ffxivmarket.market.MarketModels;
import com.daredevil.ffxivmarket.optimize.CpSatPlanner;
import com.daredevil.ffxivmarket.plan.api.dto.PlanDtos;

import io.micrometer.core.instrument.simple.SimpleMeterRegistry;

class PlanServiceValidationTest {

    private final CatalogService catalog = mock(CatalogService.class);
    private final RecipeGraphService graphService = mock(RecipeGraphService.class);
    private final MarketService market = mock(MarketService.class);
    private final ItemRepository itemRepository = mock(ItemRepository.class);
    private final CpSatPlanner planner = mock(CpSatPlanner.class);
    private final VendorOfferRepository vendorOffers = mock(VendorOfferRepository.class);
    private final VendorNpcRepository vendorNpcs = mock(VendorNpcRepository.class);

    private final PlanService service = new PlanService(
            catalog,
            graphService,
            market,
            itemRepository,
            vendorOffers,
            vendorNpcs,
            planner,
            new MarketProperties(300, 50_000_000, 500_000_000, 60, 20, 50_000, 6, 10_000),
            new PlannerProperties(2, 15000, 40, 250, 20, 4, 10000),
            new SimpleMeterRegistry());

    @Test
    void rejectsTooManyTargets() {
        List<PlanDtos.Target> targets = new ArrayList<>();
        for (int index = 0; index < 41; index++) {
            targets.add(new PlanDtos.Target(index + 1, 1, "NQ"));
        }
        PlanDtos.PlanRequest request = request(39, targets, 4);

        assertThatThrownBy(() -> service.plan(request))
                .isInstanceOf(BadRequestException.class)
                .hasMessageContaining("40");
    }

    @Test
    void rejectsMaxMovesAboveLimit() {
        assertThatThrownBy(() -> service.plan(request(39, targets(5371), 99)))
                .isInstanceOf(BadRequestException.class)
                .hasMessageContaining("maxMoves");
    }

    @Test
    void rejectsNegativeMaxMoves() {
        assertThatThrownBy(() -> service.plan(request(39, targets(5371), -5)))
                .isInstanceOf(BadRequestException.class)
                .hasMessageContaining("maxMoves");
    }

    @Test
    void unknownTargetItemIsNotFoundBeforeUniversalis() {
        givenWorlds();
        when(itemRepository.findAllById(any())).thenReturn(List.of());

        assertThatThrownBy(() -> service.plan(request(39, targets(999999), 4)))
                .isInstanceOf(NotFoundException.class)
                .hasMessageContaining("999999");
        verify(market, never()).snapshot(any(), anyBoolean());
    }

    @Test
    void untradeableTargetIsItemsUnavailableWithNotTradeableReason() {
        givenWorlds();
        ItemEntity walnutWand = item(198, "Dated Walnut Wand", false, true, false);
        when(itemRepository.findAllById(any())).thenReturn(List.of(walnutWand));
        when(graphService.build(any(), any())).thenReturn(new PlanModels.RecipeGraph(
                Set.of(198), Map.of(), List.of(), Map.of(198, 1)));

        assertThatThrownBy(() -> service.plan(request(39, targets(198), 4)))
                .isInstanceOfSatisfying(ItemsUnavailableException.class, exception -> {
                    assertThat(exception.getItems()).singleElement().satisfies(item -> {
                        assertThat(item.itemId()).isEqualTo(198);
                        assertThat(item.reason()).isEqualTo("NOT_TRADEABLE");
                    });
                    assertThat(exception.isCanCraftFallback()).isFalse();
                });
        verify(market, never()).snapshot(any(), anyBoolean());
    }

    @Test
    void hqTargetForItemThatCannotBeHqIsBadRequest() {
        givenWorlds();
        ItemEntity crayfishBall = item(2588, "Crayfish Ball", true, false, false);
        when(itemRepository.findAllById(any())).thenReturn(List.of(crayfishBall));

        assertThatThrownBy(() -> service.plan(request(
                39, List.of(new PlanDtos.Target(2588, 1, "HQ")), 4)))
                .isInstanceOf(BadRequestException.class)
                .hasMessageContaining("cannot be HQ");
    }

    @Test
    void hqQualityOverrideForItemThatCannotBeHqIsBadRequest() {
        givenWorlds();
        ItemEntity crayfishBall = item(2588, "Crayfish Ball", true, false, false);
        when(itemRepository.findAllById(any())).thenReturn(List.of(crayfishBall));
        PlanDtos.PlanRequest request = new PlanDtos.PlanRequest(
                39, targets(2588), 4, true, null, false, null, null, Map.of(2588, "HQ"));

        assertThatThrownBy(() -> service.plan(request))
                .isInstanceOf(BadRequestException.class)
                .hasMessageContaining("cannot be HQ");
    }

    @Test
    void craftableUntradeableTargetIsCraftedInsteadOfRejected() {
        givenWorlds();
        ItemEntity plywood = item(8032, "Reinforced Spruce Plywood", false, true, true);
        when(itemRepository.findAllById(any())).thenReturn(List.of(plywood));
        PlanModels.RecipeDef recipe = new PlanModels.RecipeDef(
                9000, 8032, 1, true, List.of(new PlanModels.IngredientDef(7612, 1)));
        when(graphService.build(any(), any())).thenReturn(new PlanModels.RecipeGraph(
                Set.of(8032, 7612),
                Map.of(8032, List.of(recipe)),
                List.of(recipe),
                Map.of(8032, 1)));
        when(market.snapshot(any(), anyBoolean())).thenReturn(new MarketModels.MarketSnapshot(
                Instant.parse("2026-11-27T21:41:08.973Z"),
                Map.of(7612, new MarketModels.ItemListings(
                        7612,
                        Instant.parse("2026-11-27T21:00:00Z"),
                        List.of(new MarketModels.Listing(
                                39, "Omega", 10, 5, false, Instant.parse("2026-11-27T21:00:00Z")))))));

        PlanService realSolverService = new PlanService(
                catalog,
                graphService,
                market,
                itemRepository,
                mock(VendorOfferRepository.class),
                mock(VendorNpcRepository.class),
                new CpSatPlanner(),
                new MarketProperties(300, 50_000_000, 500_000_000, 60, 20, 50_000, 6, 10_000),
                new PlannerProperties(2, 15000, 40, 250, 20, 4, 10000),
                new SimpleMeterRegistry());

        PlanDtos.PlanResponse response = realSolverService.plan(request(39, targets(8032), 4));

        assertThat(response.plans()).isNotEmpty();
        assertThat(response.plans().getLast().crafts()).singleElement().satisfies(craft -> {
            assertThat(craft.itemId()).isEqualTo(8032);
            assertThat(craft.hq()).isFalse();
        });
    }

    @Test
    void nonCraftableUntradeableTargetKeepsNotTradeableWithoutFallback() {
        givenWorlds();
        ItemEntity wand = item(198, "Dated Walnut Wand", false, true, false);
        when(itemRepository.findAllById(any())).thenReturn(List.of(wand));
        when(graphService.build(any(), any())).thenReturn(new PlanModels.RecipeGraph(
                Set.of(198), Map.of(), List.of(), Map.of(198, 1)));

        assertThatThrownBy(() -> service.plan(request(39, targets(198), 4)))
                .isInstanceOfSatisfying(ItemsUnavailableException.class, exception -> {
                    assertThat(exception.isCanCraftFallback()).isFalse();
                    assertThat(exception.getItems()).singleElement()
                            .satisfies(item -> assertThat(item.reason()).isEqualTo("NOT_TRADEABLE"));
                });
    }

    @Test
    void planResponseEchoesParamsFiltersParetoAndWarnsAboutUnprovenPlans() {
        givenWorlds();
        ItemEntity lumber = item(5371, "Walnut Lumber", true, false, true);
        when(itemRepository.findAllById(any())).thenReturn(List.of(lumber));
        when(graphService.build(any(), any())).thenReturn(new PlanModels.RecipeGraph(
                Set.of(5371), Map.of(), List.of(), Map.of(5371, 1)));
        when(market.snapshot(any(), anyBoolean())).thenReturn(new MarketModels.MarketSnapshot(
                Instant.parse("2026-11-27T21:41:08.973738642Z"), Map.of()));
        when(planner.solve(any())).thenReturn(List.of(
                option(2, 100, false),
                option(3, 150, false),
                option(4, 90, false)));

        PlanDtos.PlanResponse response = service.plan(request(39, targets(5371), 4));

        assertThat(response.homeWorldId()).isEqualTo(39);
        assertThat(response.maxMoves()).isEqualTo(4);
        assertThat(response.pricesAsOf()).isEqualTo(Instant.parse("2026-11-27T21:41:08.973Z"));
        assertThat(response.plans()).extracting(PlanDtos.PlanOption::moves).containsExactly(2, 4);
        assertThat(response.plans().getFirst().provenOptimal()).isFalse();
        assertThat(response.warnings()).anyMatch(warning -> warning.contains("not proven optimal"));
    }

    @Test
    void samePriceVendorWithKnownLocationWinsTieBreak() {
        givenWorlds();
        ItemEntity greens = item(4868, "Gysahl Greens", true, false, false);
        when(itemRepository.findAllById(any())).thenReturn(List.of(greens));
        when(graphService.build(any(), any())).thenReturn(new PlanModels.RecipeGraph(
                Set.of(4868), Map.of(), List.of(), Map.of(4868, 1)));
        when(market.snapshot(any(), anyBoolean())).thenReturn(new MarketModels.MarketSnapshot(
                Instant.parse("2026-11-27T21:41:08.973Z"), Map.of()));
        VendorOfferEntity unknown = offer(4868, 1054637, 0, 36);
        VendorOfferEntity known = offer(4868, 1000168, 29, 36);
        when(vendorOffers.findAllByItemIdIn(any())).thenReturn(List.of(unknown, known));
        VendorNpcEntity noLocation = npc(1054637, "Rarkorgor", "Limsa Lominsa Upper Decks", null, null);
        VendorNpcEntity withLocation = npc(1000168, "Bango Zango", "Limsa Lominsa Lower Decks", 10.0, 11.43);
        when(vendorNpcs.findAllById(any())).thenReturn(List.of(noLocation, withLocation));
        when(planner.solve(any())).thenReturn(List.of(new PlanModels.PlannerOption(
                0,
                180,
                true,
                List.of(),
                Map.of(4868, 5),
                List.of(),
                Map.of(),
                List.of(39))));

        PlanDtos.PlanModelResponse model = service.planModel(request(39, targets(4868), 4));
        List<PlanDtos.VendorModel> offers = model.vendors().stream()
                .filter(vendor -> vendor.itemId() == 4868)
                .toList();
        assertThat(offers).hasSize(2);
        assertThat(offers.getFirst().price()).isEqualTo(36);
        assertThat(offers.getFirst().vendor().zoneId()).isEqualTo(29);
        assertThat(offers.getFirst().vendor().zone()).isEqualTo("Limsa Lominsa Lower Decks");
        assertThat(offers.getFirst().vendor().x()).isEqualTo(10.0);
        assertThat(offers.getLast().vendor().zoneId()).isZero();

        PlanDtos.PlanResponse plan = service.plan(request(39, targets(4868), 4));
        PlanDtos.Purchase vendorPurchase = plan.plans().getFirst().purchases().stream()
                .filter(purchase -> purchase.vendor() != null)
                .findFirst()
                .orElseThrow();
        assertThat(vendorPurchase.vendor().zoneId()).isEqualTo(29);
        assertThat(vendorPurchase.vendor().zone()).isEqualTo("Limsa Lominsa Lower Decks");
        assertThat(vendorPurchase.vendor().x()).isEqualTo(10.0);
        assertThat(vendorPurchase.vendor().y()).isEqualTo(11.43);
    }

    @Test
    void marketDataAsOfIsNewestListingUploadTruncatedToMillis() {
        givenWorlds();
        ItemEntity lumber = item(5371, "Walnut Lumber", true, false, true);
        when(itemRepository.findAllById(any())).thenReturn(List.of(lumber));
        when(graphService.build(any(), any())).thenReturn(new PlanModels.RecipeGraph(
                Set.of(5371), Map.of(), List.of(), Map.of(5371, 1)));
        when(market.snapshot(any(), anyBoolean())).thenReturn(new MarketModels.MarketSnapshot(
                Instant.parse("2026-11-27T21:41:08.973738642Z"),
                Map.of(
                        5371, new MarketModels.ItemListings(
                                5371, Instant.parse("2026-11-27T21:00:00.123456Z"), List.of()),
                        5388, new MarketModels.ItemListings(
                                5388, Instant.parse("2026-11-27T21:30:00.987654Z"), List.of()))));
        when(planner.solve(any())).thenReturn(List.of(option(0, 100, true)));

        PlanDtos.PlanResponse response = service.plan(request(39, targets(5371), 4));

        assertThat(response.pricesAsOf()).isEqualTo(Instant.parse("2026-11-27T21:41:08.973Z"));
        assertThat(response.marketDataAsOf()).isEqualTo(Instant.parse("2026-11-27T21:30:00.987Z"));
    }

    @Test
    void marketDataAsOfIsNullWhenNoListingsAreKnown() {
        givenWorlds();
        ItemEntity lumber = item(5371, "Walnut Lumber", true, false, true);
        when(itemRepository.findAllById(any())).thenReturn(List.of(lumber));
        when(graphService.build(any(), any())).thenReturn(new PlanModels.RecipeGraph(
                Set.of(5371), Map.of(), List.of(), Map.of(5371, 1)));
        when(market.snapshot(any(), anyBoolean())).thenReturn(new MarketModels.MarketSnapshot(
                Instant.parse("2026-11-27T21:41:08.973Z"), Map.of()));

        PlanDtos.PlanModelResponse model = service.planModel(request(39, targets(5371), 4));

        assertThat(model.pricesAsOf()).isEqualTo(Instant.parse("2026-11-27T21:41:08.973Z"));
        assertThat(model.marketDataAsOf()).isNull();
    }

    @Test
    void modelItemsExposeLocalIconUrl() {
        givenWorlds();
        ItemEntity lumber = item(5371, "Walnut Lumber", true, false, true);
        when(lumber.getIconId()).thenReturn(21003);
        when(itemRepository.findAllById(any())).thenReturn(List.of(lumber));
        when(graphService.build(any(), any())).thenReturn(new PlanModels.RecipeGraph(
                Set.of(5371), Map.of(), List.of(), Map.of(5371, 1)));
        when(market.snapshot(any(), anyBoolean())).thenReturn(new MarketModels.MarketSnapshot(
                Instant.parse("2026-11-27T21:41:08.973Z"), Map.of()));

        PlanDtos.PlanModelResponse model = service.planModel(request(39, targets(5371), 4));

        assertThat(model.items()).singleElement().satisfies(item -> {
            assertThat(item.itemId()).isEqualTo(5371);
            assertThat(item.iconId()).isEqualTo(21003);
            assertThat(item.iconUrl()).isEqualTo("/api/v1/icons/21003.png");
        });
    }

    @Test
    void modelExposesMinimumVendorPricePerItem() {
        givenWorlds();
        ItemEntity greens = item(4868, "Gysahl Greens", true, false, false);
        when(itemRepository.findAllById(any())).thenReturn(List.of(greens));
        when(graphService.build(any(), any())).thenReturn(new PlanModels.RecipeGraph(
                Set.of(4868), Map.of(), List.of(), Map.of(4868, 1)));
        when(market.snapshot(any(), anyBoolean())).thenReturn(new MarketModels.MarketSnapshot(
                Instant.parse("2026-11-27T21:41:08.973Z"), Map.of()));
        VendorOfferEntity known = offer(4868, 1000168, 29, 36);
        VendorOfferEntity unknown = offer(4868, 1054637, 0, 40);
        VendorOfferEntity other = offer(4868, 1000169, 30, 36);
        when(vendorOffers.findAllByItemIdIn(any())).thenReturn(List.of(known, unknown, other));

        PlanDtos.PlanModelResponse model = service.planModel(request(39, targets(4868), 4));

        assertThat(model.vendors()).hasSize(3);
        assertThat(model.vendorPrices()).containsExactly(Map.entry(4868, 36L));
    }

    @Test
    void modelPermitIsSeparateFromTheSolverPermit() throws Exception {
        givenWorlds();
        ItemEntity lumber = item(5371, "Walnut Lumber", true, false, true);
        when(itemRepository.findAllById(any())).thenReturn(List.of(lumber));
        when(graphService.build(any(), any())).thenReturn(new PlanModels.RecipeGraph(
                Set.of(5371), Map.of(), List.of(), Map.of(5371, 1)));
        when(planner.solve(any())).thenReturn(List.of(option(0, 100, true)));

        java.util.concurrent.atomic.AtomicInteger calls = new java.util.concurrent.atomic.AtomicInteger();
        java.util.concurrent.CountDownLatch firstEntered = new java.util.concurrent.CountDownLatch(1);
        java.util.concurrent.CountDownLatch release = new java.util.concurrent.CountDownLatch(1);
        when(market.snapshot(any(), anyBoolean())).thenAnswer(invocation -> {
            if (calls.incrementAndGet() == 1) {
                firstEntered.countDown();
                release.await(5, java.util.concurrent.TimeUnit.SECONDS);
            }
            return new MarketModels.MarketSnapshot(
                    Instant.parse("2026-11-27T21:41:08.973Z"), Map.of());
        });

        PlanService limited = new PlanService(
                catalog,
                graphService,
                market,
                itemRepository,
                vendorOffers,
                vendorNpcs,
                planner,
                new MarketProperties(300, 50_000_000, 500_000_000, 60, 20, 50_000, 6, 10_000),
                new PlannerProperties(2, 15000, 40, 250, 20, 1, 200),
                new SimpleMeterRegistry());

        java.util.concurrent.ExecutorService executor =
                java.util.concurrent.Executors.newSingleThreadExecutor();
        try {
            java.util.concurrent.Future<PlanDtos.PlanModelResponse> first =
                    executor.submit(() -> limited.planModel(request(39, targets(5371), 4)));
            assertThat(firstEntered.await(5, java.util.concurrent.TimeUnit.SECONDS)).isTrue();

            assertThatThrownBy(() -> limited.planModel(request(39, targets(5371), 4)))
                    .isInstanceOf(PlanBusyException.class);

            // The model semaphore must not throttle the regular /plans endpoint.
            PlanDtos.PlanResponse plan = limited.plan(request(39, targets(5371), 4));
            assertThat(plan.plans()).isNotEmpty();

            release.countDown();
            assertThat(first.get(5, java.util.concurrent.TimeUnit.SECONDS).homeWorldId()).isEqualTo(39);
        } finally {
            release.countDown();
            executor.shutdownNow();
        }
    }

    @Test
    void rejectsTooManyLockEntries() {
        Map<Integer, String> locks = new java.util.HashMap<>();
        for (int index = 1; index <= 251; index++) {
            locks.put(index, "BUY");
        }
        PlanDtos.PlanRequest request = new PlanDtos.PlanRequest(
                39, targets(5371), 4, true, locks, false, null, null, null);

        assertThatThrownBy(() -> service.plan(request))
                .isInstanceOf(BadRequestException.class)
                .hasMessageContaining("locks")
                .hasMessageContaining("250");
    }

    @Test
    void rejectsTooManyQualityOverrideEntries() {
        Map<Integer, String> overrides = new java.util.HashMap<>();
        for (int index = 1; index <= 251; index++) {
            overrides.put(index, "HQ");
        }
        PlanDtos.PlanRequest request = new PlanDtos.PlanRequest(
                39, targets(5371), 4, true, null, false, null, null, overrides);

        assertThatThrownBy(() -> service.plan(request))
                .isInstanceOf(BadRequestException.class)
                .hasMessageContaining("qualityOverrides")
                .hasMessageContaining("250");
    }

    @Test
    void solverPermitIsHeldBeforePreparationStarts() throws Exception {
        java.util.concurrent.atomic.AtomicInteger findWorldsCalls =
                new java.util.concurrent.atomic.AtomicInteger();
        java.util.concurrent.CountDownLatch firstEntered =
                new java.util.concurrent.CountDownLatch(1);
        java.util.concurrent.CountDownLatch release = new java.util.concurrent.CountDownLatch(1);
        when(catalog.findWorlds()).thenAnswer(invocation -> {
            if (findWorldsCalls.incrementAndGet() == 1) {
                firstEntered.countDown();
                release.await(5, java.util.concurrent.TimeUnit.SECONDS);
            }
            return List.of(
                    new Rows.World(39, "Omega", "chaos", "Chaos", "Europe", "Europe"),
                    new Rows.World(87, "Sophia", "materia", "Materia", "Oceania", "Oceania"));
        });
        ItemEntity lumber = item(5371, "Walnut Lumber", true, false, true);
        when(itemRepository.findAllById(any())).thenReturn(List.of(lumber));
        when(graphService.build(any(), any())).thenReturn(new PlanModels.RecipeGraph(
                Set.of(5371), Map.of(), List.of(), Map.of(5371, 1)));
        when(market.snapshot(any(), anyBoolean())).thenReturn(new MarketModels.MarketSnapshot(
                Instant.parse("2026-11-27T21:41:08.973Z"), Map.of()));
        when(planner.solve(any())).thenReturn(List.of(option(0, 100, true)));

        PlanService limited = new PlanService(
                catalog,
                graphService,
                market,
                itemRepository,
                vendorOffers,
                vendorNpcs,
                planner,
                new MarketProperties(300, 50_000_000, 500_000_000, 60, 20, 50_000, 6, 10_000),
                new PlannerProperties(1, 100, 40, 250, 20, 4, 10000),
                new SimpleMeterRegistry());

        var executor = java.util.concurrent.Executors.newSingleThreadExecutor();
        try {
            var first = executor.submit(() -> limited.plan(request(39, targets(5371), 4)));
            assertThat(firstEntered.await(5, java.util.concurrent.TimeUnit.SECONDS)).isTrue();

            // Preparation of the second request must not start while the only solver
            // permit is held by the first one.
            assertThatThrownBy(() -> limited.plan(request(39, targets(5371), 4)))
                    .isInstanceOf(PlanBusyException.class);
            assertThat(findWorldsCalls).hasValue(1);

            release.countDown();
            assertThat(first.get(5, java.util.concurrent.TimeUnit.SECONDS).homeWorldId()).isEqualTo(39);
        } finally {
            release.countDown();
            executor.shutdownNow();
        }
    }

    private static VendorOfferEntity offer(int itemId, int npcId, int zoneId, long price) {
        VendorOfferEntity offer = mock(VendorOfferEntity.class);
        when(offer.getItemId()).thenReturn(itemId);
        when(offer.getNpcId()).thenReturn(npcId);
        when(offer.getZoneId()).thenReturn(zoneId);
        when(offer.getPriceGil()).thenReturn(price);
        return offer;
    }

    private static VendorNpcEntity npc(int id, String name, String zoneName, Double x, Double y) {
        VendorNpcEntity npc = mock(VendorNpcEntity.class);
        when(npc.getId()).thenReturn(id);
        when(npc.getName()).thenReturn(name);
        when(npc.getZoneName()).thenReturn(zoneName);
        when(npc.getMapId()).thenReturn(9);
        when(npc.getX()).thenReturn(x == null ? null : BigDecimal.valueOf(x));
        when(npc.getY()).thenReturn(y == null ? null : BigDecimal.valueOf(y));
        return npc;
    }

    private static PlanModels.PlannerOption option(int moves, long cost, boolean provenOptimal) {
        return new PlanModels.PlannerOption(
                moves, cost, provenOptimal, List.of(), Map.of(), List.of(), Map.of(), List.of());
    }

    private void givenWorlds() {
        when(catalog.findWorlds()).thenReturn(List.of(
                new Rows.World(39, "Omega", "chaos", "Chaos", "Europe", "Europe"),
                new Rows.World(87, "Sophia", "materia", "Materia", "Oceania", "Oceania")));
    }

    private static List<PlanDtos.Target> targets(int itemId) {
        return List.of(new PlanDtos.Target(itemId, 1, "NQ"));
    }

    private static PlanDtos.PlanRequest request(int homeWorldId,
                                                List<PlanDtos.Target> targets,
                                                int maxMoves) {
        return new PlanDtos.PlanRequest(
                homeWorldId, targets, maxMoves, true, null, false, null, null, null);
    }

    private static ItemEntity item(int id, String name, boolean marketable,
                                   boolean untradable, boolean canBeHq) {
        ItemEntity item = mock(ItemEntity.class);
        when(item.getId()).thenReturn(id);
        when(item.getName()).thenReturn(name);
        when(item.isMarketable()).thenReturn(marketable);
        when(item.isUntradable()).thenReturn(untradable);
        when(item.isCanBeHq()).thenReturn(canBeHq);
        return item;
    }
}
