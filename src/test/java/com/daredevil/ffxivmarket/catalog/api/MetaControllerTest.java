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
                        new PlannerProperties(40, 250, 30, 4, 10000),
                        new MarketProperties(300, 50_000_000, 500_000_000, 60, 20, 50_000, 6, 10_000)))
                .build();
    }

    @Test
    void exposesLimits() throws Exception {
        mockMvc.perform(get("/api/v1/meta"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.limits.maxTargets").value(40))
                .andExpect(jsonPath("$.limits.maxRecipeItems").value(250))
                .andExpect(jsonPath("$.limits.maxMoves").value(30))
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
    void exposesTravelMatrix() throws Exception {
        mockMvc.perform(get("/api/v1/meta"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.travel.revision").value("2026-12-01"))
                .andExpect(jsonPath("$.travel.physicalDataCenters.length()").value(4))
                .andExpect(jsonPath("$.travel.physicalDataCenters[0].id").value("north-america"))
                .andExpect(jsonPath("$.travel.physicalDataCenters[0].name").value("North America"))
                .andExpect(jsonPath("$.travel.physicalDataCenters[0].logicalDataCenters.length()").value(4))
                .andExpect(jsonPath("$.travel.physicalDataCenters[3].id").value("japan"))
                .andExpect(jsonPath("$['travel']['reachability']['north-america']['europe']")
                        .value("temporary"))
                .andExpect(jsonPath("$['travel']['reachability']['north-america']['japan']")
                        .value("blocked"))
                .andExpect(jsonPath("$['travel']['reachability']['japan']['north-america']")
                        .value("blocked"))
                .andExpect(jsonPath("$['travel']['reachability']['japan']['oceania']")
                        .value("open"))
                .andExpect(jsonPath("$['travel']['reachability']['oceania']['north-america']")
                        .value("blocked"))
                .andExpect(jsonPath("$['travel']['reachability']['oceania']['oceania']")
                        .value("same"))
                .andExpect(jsonPath("$.travel.costs.world").value(1))
                .andExpect(jsonPath("$.travel.costs.multiPhysicalDiscount").value(0))
                .andExpect(jsonPath("$['travel']['costs']['base']['north-america']['north-america']")
                        .value(1))
                .andExpect(jsonPath("$['travel']['costs']['base']['north-america']['europe']")
                        .value(7))
                .andExpect(jsonPath("$['travel']['costs']['base']['north-america']['japan']")
                        .value(org.hamcrest.Matchers.nullValue()));
    }

    @Test
    void keepsLegacyRouteCostForOneRelease() throws Exception {
        mockMvc.perform(get("/api/v1/meta"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.routeCost.euWorld").exists())
                .andExpect(jsonPath("$.routeCost.bothDiscount").exists());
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
