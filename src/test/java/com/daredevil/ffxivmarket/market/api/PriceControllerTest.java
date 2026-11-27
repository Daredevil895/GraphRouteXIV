package com.daredevil.ffxivmarket.market.api;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import com.daredevil.ffxivmarket.catalog.CatalogService;
import com.daredevil.ffxivmarket.catalog.model.Rows;
import com.daredevil.ffxivmarket.common.ApiExceptionHandler;
import com.daredevil.ffxivmarket.market.MarketModels;
import com.daredevil.ffxivmarket.market.MarketService;

class PriceControllerTest {

    private MarketService market;
    private CatalogService catalog;
    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        market = mock(MarketService.class);
        catalog = mock(CatalogService.class);
        mockMvc = MockMvcBuilders.standaloneSetup(new PriceController(market, catalog))
                .setControllerAdvice(new ApiExceptionHandler())
                .build();
    }

    @Test
    void negativeAndZeroIdsAreBadRequestBeforeUniversalis() throws Exception {
        mockMvc.perform(get("/api/v1/prices").param("items", "-1,0"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("bad_request"))
                .andExpect(jsonPath("$.detail").value(
                        "Invalid item ID: -1 (must be between 1 and 2000000)"));

        verifyNoInteractions(market);
    }

    @Test
    void idAboveCatalogMaximumIsBadRequest() throws Exception {
        mockMvc.perform(get("/api/v1/prices").param("items", "2000001"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("bad_request"));

        verifyNoInteractions(market);
    }

    @Test
    void unknownCatalogIdIsBadRequestBeforeUniversalis() throws Exception {
        when(catalog.findItem(1_999_999)).thenReturn(Optional.empty());

        mockMvc.perform(get("/api/v1/prices").param("items", "1999999"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("bad_request"))
                .andExpect(jsonPath("$.detail").value("Unknown item ID: 1999999"));

        verify(market, never()).snapshot(any(), anyBoolean());
    }

    @Test
    void moreThanFiftyIdsAreRejected() throws Exception {
        String ids = IntStream.rangeClosed(1, 51)
                .mapToObj(Integer::toString)
                .collect(Collectors.joining(","));

        mockMvc.perform(get("/api/v1/prices").param("items", ids))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.detail").value(
                        "At most 50 item IDs are allowed per request"));

        verifyNoInteractions(market);
    }

    @Test
    void knownIdsReturnPrices() throws Exception {
        when(catalog.findItem(5371)).thenReturn(Optional.of(item(5371, "Walnut Lumber")));
        when(market.snapshot(List.of(5371), false)).thenReturn(new MarketModels.MarketSnapshot(
                Instant.parse("2026-11-27T21:41:08.973Z"), Map.of()));

        mockMvc.perform(get("/api/v1/prices").param("items", "5371"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].itemId").value(5371))
                .andExpect(jsonPath("$[0].name").value("Walnut Lumber"));
    }

    private static Rows.Item item(int id, String name) {
        return new Rows.Item(id, name, 21003, 50, "Lumber", true, false, false, 999);
    }
}
