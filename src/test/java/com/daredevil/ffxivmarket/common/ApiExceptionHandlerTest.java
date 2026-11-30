package com.daredevil.ffxivmarket.common;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import com.daredevil.ffxivmarket.market.MarketDataException;
import com.daredevil.ffxivmarket.plan.PlanService;
import com.daredevil.ffxivmarket.plan.api.PlanController;

import io.micrometer.core.instrument.simple.SimpleMeterRegistry;

class ApiExceptionHandlerTest {

    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        mockMvc = MockMvcBuilders
                .standaloneSetup(new PlanController(mock(PlanService.class)))
                .setControllerAdvice(new ApiExceptionHandler())
                .build();
    }

    @Test
    void malformedJsonIsProblemJsonBadRequest() throws Exception {
        mockMvc.perform(post("/api/v1/plans/model")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{"))
                .andExpect(status().isBadRequest())
                .andExpect(content().contentType("application/problem+json"))
                .andExpect(jsonPath("$.code").value("bad_request"))
                .andExpect(jsonPath("$.detail").value("Malformed JSON request body"));
    }

    @Test
    void wrongFieldTypeIsProblemJsonBadRequest() throws Exception {
        mockMvc.perform(post("/api/v1/plans/model")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"homeWorldId":"abc","targets":[{"itemId":5371,"quantity":1}]}
                                """))
                .andExpect(status().isBadRequest())
                .andExpect(content().contentType("application/problem+json"))
                .andExpect(jsonPath("$.code").value("bad_request"))
                .andExpect(jsonPath("$.detail")
                        .value("Request body contains a value of the wrong type"));
    }

    @Test
    void nonNumericLockKeyIsProblemJsonBadRequest() throws Exception {
        mockMvc.perform(post("/api/v1/plans/model")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"homeWorldId":39,"targets":[{"itemId":5371,"quantity":1}],
                                 "locks":{"abc":"BUY"}}
                                """))
                .andExpect(status().isBadRequest())
                .andExpect(content().contentType("application/problem+json"))
                .andExpect(jsonPath("$.code").value("bad_request"))
                .andExpect(jsonPath("$.detail").value("Request body contains an invalid key"));
    }

    @Test
    void emptyBodyIsProblemJsonBadRequest() throws Exception {
        mockMvc.perform(post("/api/v1/plans/model")
                        .contentType(MediaType.APPLICATION_JSON))
                .andExpect(status().isBadRequest())
                .andExpect(content().contentType("application/problem+json"))
                .andExpect(jsonPath("$.code").value("bad_request"))
                .andExpect(jsonPath("$.detail").value("Request body is required"));
    }

    @Test
    void unsupportedMediaTypeIsProblemJson() throws Exception {
        mockMvc.perform(post("/api/v1/plans/model")
                        .contentType(MediaType.TEXT_PLAIN)
                        .content("homeWorldId=39"))
                .andExpect(status().isUnsupportedMediaType())
                .andExpect(content().contentType("application/problem+json"))
                .andExpect(jsonPath("$.code").value("unsupported_media_type"))
                .andExpect(jsonPath("$.detail").isNotEmpty());
    }

    @Test
    void busyAndMarketDataErrorsIncrementTheirCounters() throws Exception {
        SimpleMeterRegistry registry = new SimpleMeterRegistry();
        MockMvc mvc = MockMvcBuilders.standaloneSetup(new FailingController())
                .setControllerAdvice(new ApiExceptionHandler(new ApiMetrics(registry)))
                .build();

        mvc.perform(get("/test/planner-busy")).andExpect(status().isServiceUnavailable());
        mvc.perform(get("/test/market-data")).andExpect(status().isBadGateway());

        assertThat(registry.get("api.errors").tag("type", "planner_busy").counter().count())
                .isEqualTo(1.0);
        assertThat(registry.get("api.errors").tag("type", "market_data_unavailable").counter().count())
                .isEqualTo(1.0);
    }

    @Test
    void unsupportedMethodIsProblemJson() throws Exception {
        mockMvc.perform(get("/api/v1/plans/model"))
                .andExpect(status().isMethodNotAllowed())
                .andExpect(content().contentType("application/problem+json"))
                .andExpect(jsonPath("$.code").value("method_not_allowed"))
                .andExpect(jsonPath("$.detail").isNotEmpty());
    }

    @RestController
    static class FailingController {

        @GetMapping("/test/planner-busy")
        void plannerBusy() {
            throw new PlanBusyException("busy");
        }

        @GetMapping("/test/market-data")
        void marketData() {
            throw new MarketDataException("upstream down", null);
        }
    }
}
