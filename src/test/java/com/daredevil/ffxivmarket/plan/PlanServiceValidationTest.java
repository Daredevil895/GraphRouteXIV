package com.daredevil.ffxivmarket.plan;

import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;

import java.util.ArrayList;
import java.util.List;

import org.junit.jupiter.api.Test;

import com.daredevil.ffxivmarket.catalog.CatalogService;
import com.daredevil.ffxivmarket.catalog.repo.ItemRepository;
import com.daredevil.ffxivmarket.catalog.repo.VendorNpcRepository;
import com.daredevil.ffxivmarket.catalog.repo.VendorOfferRepository;
import com.daredevil.ffxivmarket.common.BadRequestException;
import com.daredevil.ffxivmarket.config.MarketProperties;
import com.daredevil.ffxivmarket.config.PlannerProperties;
import com.daredevil.ffxivmarket.market.MarketService;
import com.daredevil.ffxivmarket.optimize.CpSatPlanner;
import com.daredevil.ffxivmarket.plan.api.dto.PlanDtos;

import io.micrometer.core.instrument.simple.SimpleMeterRegistry;

class PlanServiceValidationTest {

    private final PlanService service = new PlanService(
            mock(CatalogService.class),
            mock(RecipeGraphService.class),
            mock(MarketService.class),
            mock(ItemRepository.class),
            mock(VendorOfferRepository.class),
            mock(VendorNpcRepository.class),
            mock(CpSatPlanner.class),
            new MarketProperties(300, 50_000_000, 500_000_000, 60, 20),
            new PlannerProperties(2, 15000, 40, 250, 20),
            new SimpleMeterRegistry());

    @Test
    void rejectsTooManyTargets() {
        List<PlanDtos.Target> targets = new ArrayList<>();
        for (int index = 0; index < 41; index++) {
            targets.add(new PlanDtos.Target(index + 1, 1, "NQ"));
        }
        PlanDtos.PlanRequest request = new PlanDtos.PlanRequest(
                39, targets, 4, true, null, false, null, null, null);

        assertThatThrownBy(() -> service.plan(request))
                .isInstanceOf(BadRequestException.class)
                .hasMessageContaining("40");
    }
}
