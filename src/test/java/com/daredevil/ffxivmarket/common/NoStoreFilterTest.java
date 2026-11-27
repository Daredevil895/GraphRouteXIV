package com.daredevil.ffxivmarket.common;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import jakarta.servlet.http.HttpServletResponse;

class NoStoreFilterTest {

    private final NoStoreFilter filter = new NoStoreFilter();

    @Test
    void apiResponsesAreNotCached() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/v1/meta");
        MockHttpServletResponse response = new MockHttpServletResponse();

        filter.doFilter(request, response, (servletRequest, servletResponse) -> {
        });

        assertThat(response.getHeader("Cache-Control")).isEqualTo("no-store");
    }

    @Test
    void nonApiResponsesKeepTheirOwnCaching() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/actuator/health");
        MockHttpServletResponse response = new MockHttpServletResponse();

        filter.doFilter(request, response, (servletRequest, servletResponse) -> {
        });

        assertThat(response.getHeader("Cache-Control")).isNull();
    }

    @Test
    void corsHeadersSetDownstreamArePreserved() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/v1/plans/model");
        MockHttpServletResponse response = new MockHttpServletResponse();

        filter.doFilter(request, response, (servletRequest, servletResponse) ->
                ((HttpServletResponse) servletResponse)
                        .setHeader("Access-Control-Allow-Origin", "http://localhost:5173"));

        assertThat(response.getHeader("Cache-Control")).isEqualTo("no-store");
        assertThat(response.getHeader("Access-Control-Allow-Origin"))
                .isEqualTo("http://localhost:5173");
    }
}
