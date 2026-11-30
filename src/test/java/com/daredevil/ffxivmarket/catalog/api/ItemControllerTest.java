package com.daredevil.ffxivmarket.catalog.api;

import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.List;
import java.util.Optional;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import com.daredevil.ffxivmarket.catalog.CatalogService;
import com.daredevil.ffxivmarket.catalog.model.Rows;
import com.daredevil.ffxivmarket.common.ApiExceptionHandler;

class ItemControllerTest {

    private CatalogService catalog;
    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        catalog = mock(CatalogService.class);
        mockMvc = MockMvcBuilders
                .standaloneSetup(new ItemController(catalog))
                .setControllerAdvice(new ApiExceptionHandler())
                .build();
    }

    @Test
    void searchReturnsItemSummary() throws Exception {
        when(catalog.searchItems("walnut", 20)).thenReturn(List.of(
                new Rows.Item(5371, "Walnut Lumber", 21003, 50, "Lumber", true, false, false, 999)));

        mockMvc.perform(get("/api/v1/items").param("q", "walnut"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].id").value(5371))
                .andExpect(jsonPath("$[0].name").value("Walnut Lumber"))
                .andExpect(jsonPath("$[0].iconUrl").value("/api/v1/icons/21003.png"));
    }

    @Test
    void shortQueryIsBadRequest() throws Exception {
        mockMvc.perform(get("/api/v1/items").param("q", "w"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("bad_request"));
    }

    @Test
    void longQueryIsBadRequest() throws Exception {
        mockMvc.perform(get("/api/v1/items").param("q", "a".repeat(129)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("bad_request"))
                .andExpect(jsonPath("$.detail").value("Query parameter 'q' must contain at most 128 characters"));
    }

    @Test
    void limitBelowRangeIsBadRequest() throws Exception {
        mockMvc.perform(get("/api/v1/items").param("q", "walnut").param("limit", "0"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("bad_request"))
                .andExpect(jsonPath("$.detail").value("limit must be between 1 and 100"));
    }

    @Test
    void limitAboveRangeIsBadRequest() throws Exception {
        mockMvc.perform(get("/api/v1/items").param("q", "walnut").param("limit", "101"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("bad_request"))
                .andExpect(jsonPath("$.detail").value("limit must be between 1 and 100"));
    }

    @Test
    void unknownItemIsNotFound() throws Exception {
        when(catalog.findItem(999)).thenReturn(Optional.empty());

        mockMvc.perform(get("/api/v1/items/999"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("not_found"));
    }
}
