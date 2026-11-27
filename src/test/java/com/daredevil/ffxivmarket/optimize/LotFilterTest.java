package com.daredevil.ffxivmarket.optimize;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;

import org.junit.jupiter.api.Test;

import com.daredevil.ffxivmarket.config.MarketProperties;
import com.daredevil.ffxivmarket.plan.PlanModels;
import com.daredevil.ffxivmarket.plan.Sku;

class LotFilterTest {

    private static final MarketProperties PROPERTIES =
            new MarketProperties(300, 10_000_000, 100_000_000, 3, 2, 50_000, 6, 10_000);

    @Test
    void dropsAbsurdUnitPricesAndTotals() {
        List<PlanModels.Lot> lots = List.of(
                new PlanModels.Lot(Sku.nq(1), 10, 999_999_999, 1),
                new PlanModels.Lot(Sku.nq(1), 10, 5_000_000, 200),
                new PlanModels.Lot(Sku.nq(1), 10, 100, 1));

        List<PlanModels.Lot> filtered = LotFilter.select(lots, PROPERTIES);

        assertThat(filtered).containsExactly(new PlanModels.Lot(Sku.nq(1), 10, 100, 1));
    }

    @Test
    void capsLotsPerWorldAndPerItem() {
        List<PlanModels.Lot> lots = List.of(
                new PlanModels.Lot(Sku.nq(1), 10, 100, 1),
                new PlanModels.Lot(Sku.nq(1), 10, 110, 1),
                new PlanModels.Lot(Sku.nq(1), 10, 120, 1),
                new PlanModels.Lot(Sku.nq(1), 11, 200, 1),
                new PlanModels.Lot(Sku.nq(1), 11, 210, 1),
                new PlanModels.Lot(Sku.nq(1), 11, 220, 1));

        List<PlanModels.Lot> filtered = LotFilter.select(lots, PROPERTIES);

        assertThat(filtered).containsExactlyInAnyOrder(
                new PlanModels.Lot(Sku.nq(1), 10, 100, 1),
                new PlanModels.Lot(Sku.nq(1), 10, 110, 1),
                new PlanModels.Lot(Sku.nq(1), 11, 200, 1));
    }
}
