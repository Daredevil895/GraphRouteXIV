package com.daredevil.ffxivmarket.catalog.api;

import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import com.daredevil.ffxivmarket.catalog.CatalogService;
import com.daredevil.ffxivmarket.catalog.model.Rows;
import com.daredevil.ffxivmarket.config.MarketProperties;
import com.daredevil.ffxivmarket.config.PlannerProperties;
import com.daredevil.ffxivmarket.optimize.RouteCost;

class MetaControllerTest {

    private CatalogService catalog;
    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        catalog = mock(CatalogService.class);
        when(catalog.latestImport()).thenReturn(Optional.empty());
        when(catalog.findWorlds()).thenReturn(List.of());
        mockMvc = MockMvcBuilders
                .standaloneSetup(new MetaController(
                        catalog,
                        new PlannerProperties(40, 250, 20, 4, 10000),
                        new MarketProperties(300, 50_000_000, 500_000_000, 60, 20, 50_000, 6, 10_000)))
                .build();
    }

    @Test
    void exposesLimits() throws Exception {
        mockMvc.perform(get("/api/v1/meta"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.limits.maxTargets").value(40))
                .andExpect(jsonPath("$.limits.maxRecipeItems").value(250))
                .andExpect(jsonPath("$.limits.maxMoves").value(20))
                .andExpect(jsonPath("$.limits.maxLotsPerSku").value(60))
                .andExpect(jsonPath("$.limits.maxRunsPerRecipe").value(999))
                .andExpect(jsonPath("$.limits.maxVendorQuantity").value(999));
    }

    @Test
    void exposesRouteCostMatchingTheSolverFormula() throws Exception {
        mockMvc.perform(get("/api/v1/meta"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.routeCost.euWorld").value(RouteCost.EU_WORLD))
                .andExpect(jsonPath("$.routeCost.materiaWorld").value(RouteCost.MATERIA_WORLD))
                .andExpect(jsonPath("$.routeCost.euBase").value(RouteCost.EU_BASE))
                .andExpect(jsonPath("$.routeCost.materiaBase").value(RouteCost.MATERIA_BASE))
                .andExpect(jsonPath("$.routeCost.bothDiscount").value(RouteCost.BOTH_DISCOUNT));
    }

    @Test
    void exposesMarketTaxPercent() throws Exception {
        mockMvc.perform(get("/api/v1/meta"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.marketTaxPercent").value(5));
    }

    @Test
    void importedAtIsTruncatedToMilliseconds() throws Exception {
        when(catalog.latestImport()).thenReturn(Optional.of(new Rows.ImportRun(
                "7.58",
                Instant.parse("2026-11-27T19:16:42.599630Z"),
                10,
                20,
                "OK")));

        mockMvc.perform(get("/api/v1/meta"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.importedAt").value("2026-11-27T19:16:42.599Z"));
    }
}
