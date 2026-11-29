package com.daredevil.ffxivmarket.common;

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

import com.daredevil.ffxivmarket.plan.PlanService;
import com.daredevil.ffxivmarket.plan.api.PlanController;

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
    void unsupportedMethodIsProblemJson() throws Exception {
        mockMvc.perform(get("/api/v1/plans/model"))
                .andExpect(status().isMethodNotAllowed())
                .andExpect(content().contentType("application/problem+json"))
                .andExpect(jsonPath("$.code").value("method_not_allowed"))
                .andExpect(jsonPath("$.detail").isNotEmpty());
    }
}
