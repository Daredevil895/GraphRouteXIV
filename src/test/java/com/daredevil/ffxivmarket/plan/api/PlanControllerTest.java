package com.daredevil.ffxivmarket.plan.api;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Instant;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import com.daredevil.ffxivmarket.common.ApiExceptionHandler;
import com.daredevil.ffxivmarket.plan.ItemsUnavailableException;
import com.daredevil.ffxivmarket.plan.PlanService;
import com.daredevil.ffxivmarket.plan.UnavailableItem;
import com.daredevil.ffxivmarket.plan.api.dto.PlanDtos;

class PlanControllerTest {

    private PlanService planService;
    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        planService = mock(PlanService.class);
        mockMvc = MockMvcBuilders.standaloneSetup(new PlanController(planService))
                .setControllerAdvice(new ApiExceptionHandler())
                .build();
    }

    @Test
    void craftsContainRecipeAndIngredients() throws Exception {
        PlanDtos.PlanOption option = new PlanDtos.PlanOption(
                2,
                1434,
                true,
                List.of(),
                List.of(new PlanDtos.CraftStep(
                        5371,
                        "Walnut Lumber",
                        1056,
                        false,
                        3,
                        1,
                        3,
                        List.of(new PlanDtos.CraftIngredient(5388, "Walnut Log", 9)))),
                List.of(),
                List.of("Omega", "Phoenix"));
        when(planService.plan(any())).thenReturn(new PlanDtos.PlanResponse(
                Instant.parse("2026-11-27T00:00:00Z"),
                Instant.parse("2026-11-26T23:55:00Z"),
                "AUTO",
                39,
                4,
                List.of(option),
                List.of()));

        mockMvc.perform(post("/api/v1/plans")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"homeWorldId":39,"targets":[{"itemId":5371,"quantity":3}],"maxMoves":4}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.homeWorldId").value(39))
                .andExpect(jsonPath("$.maxMoves").value(4))
                .andExpect(jsonPath("$.marketDataAsOf").value("2026-11-26T23:55:00Z"))
                .andExpect(jsonPath("$.plans[0].provenOptimal").value(true))
                .andExpect(jsonPath("$.plans[0].crafts[0].recipeId").value(1056))
                .andExpect(jsonPath("$.plans[0].crafts[0].hq").value(false))
                .andExpect(jsonPath("$.plans[0].crafts[0].ingredients[0].itemId").value(5388))
                .andExpect(jsonPath("$.plans[0].crafts[0].ingredients[0].itemName").value("Walnut Log"))
                .andExpect(jsonPath("$.plans[0].crafts[0].ingredients[0].amount").value(9));
    }

    @Test
    void modelExposesCanHqAndEchoedParameters() throws Exception {
        when(planService.planModel(any())).thenReturn(new PlanDtos.PlanModelResponse(
                Instant.parse("2026-11-27T00:00:00Z"),
                Instant.parse("2026-11-26T23:55:00Z"),
                "AUTO",
                39,
                4,
                List.of(new PlanDtos.WorldRef(39, "Omega", "chaos", "Chaos", "Europe")),
                List.of(new PlanDtos.ItemInfo(2588, "Crayfish Ball", 21003,
                        "/api/v1/icons/21003.png", false)),
                List.of(),
                Map.of(),
                List.of(new PlanDtos.RecipeModel(1496, 2588, 1, false, List.of())),
                List.of(),
                List.of(),
                Map.of(4868, 36L),
                List.of()));

        mockMvc.perform(post("/api/v1/plans/model")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"homeWorldId":39,"targets":[{"itemId":2588,"quantity":1}],"maxMoves":4}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.homeWorldId").value(39))
                .andExpect(jsonPath("$.maxMoves").value(4))
                .andExpect(jsonPath("$.marketDataAsOf").value("2026-11-26T23:55:00Z"))
                .andExpect(jsonPath("$.vendorPrices.4868").value(36))
                .andExpect(jsonPath("$.items[0].iconId").value(21003))
                .andExpect(jsonPath("$.items[0].iconUrl").value("/api/v1/icons/21003.png"))
                .andExpect(jsonPath("$.recipes[0].canHq").value(false));
    }

    @Test
    void unavailableItemsAreStructuredForTheFrontend() throws Exception {
        when(planService.plan(any())).thenThrow(new ItemsUnavailableException(
                List.of(new UnavailableItem(200, "Missing Ingredient", "NO_MARKET_OR_VENDOR", false)),
                true));

        mockMvc.perform(post("/api/v1/plans")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"homeWorldId":39,"targets":[{"itemId":5371,"quantity":3}],"maxMoves":4}
                                """))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.code").value("items_unavailable"))
                .andExpect(jsonPath("$.items[0].itemId").value(200))
                .andExpect(jsonPath("$.items[0].name").value("Missing Ingredient"))
                .andExpect(jsonPath("$.canCraftFallback").value(true));
    }
}
