package com.daredevil.ffxivmarket.common;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.concurrent.atomic.AtomicInteger;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import com.daredevil.ffxivmarket.config.RateLimitProperties;

class RateLimitFilterTest {

    private static RateLimitProperties properties(boolean trustForwarded, int burst) {
        return new RateLimitProperties(true, 6, burst, 10, trustForwarded);
    }

    @Test
    void burstIsAllowedAndNextRequestGetsProblemJson429WithRetryAfter() throws Exception {
        RateLimitFilter filter = new RateLimitFilter(properties(false, 2));
        AtomicInteger passed = new AtomicInteger();

        for (int index = 0; index < 2; index++) {
            MockHttpServletResponse response = new MockHttpServletResponse();
            filter.doFilter(post("/api/v1/plans/model", "10.0.0.1"), response,
                    (request, servletResponse) -> passed.incrementAndGet());
            assertThat(response.getStatus()).isEqualTo(200);
        }

        MockHttpServletResponse limited = new MockHttpServletResponse();
        filter.doFilter(post("/api/v1/plans/model", "10.0.0.1"), limited,
                (request, servletResponse) -> passed.incrementAndGet());

        assertThat(passed).hasValue(2);
        assertThat(limited.getStatus()).isEqualTo(429);
        assertThat(limited.getContentType()).startsWith("application/problem+json");
        assertThat(limited.getHeader("Retry-After")).isNotNull();
        assertThat(Long.parseLong(limited.getHeader("Retry-After"))).isGreaterThanOrEqualTo(1);
        assertThat(limited.getContentAsString()).contains("\"code\":\"rate_limited\"");
    }

    @Test
    void onlyExpensiveEndpointsAreLimited() throws Exception {
        RateLimitFilter filter = new RateLimitFilter(properties(false, 1));

        MockHttpServletResponse meta = new MockHttpServletResponse();
        filter.doFilter(new MockHttpServletRequest("GET", "/api/v1/meta"), meta,
                (request, servletResponse) -> {
                });
        assertThat(meta.getStatus()).isEqualTo(200);

        MockHttpServletResponse prices = new MockHttpServletResponse();
        filter.doFilter(new MockHttpServletRequest("GET", "/api/v1/prices"), prices,
                (request, servletResponse) -> {
                });
        assertThat(prices.getStatus()).isEqualTo(200);

        MockHttpServletResponse optIns = new MockHttpServletResponse();
        filter.doFilter(new MockHttpServletRequest("OPTIONS", "/api/v1/plans/model"), optIns,
                (request, servletResponse) -> {
                });
        assertThat(optIns.getStatus()).isEqualTo(200);
    }

    @Test
    void forwardedHeaderIsIgnoredUnlessTrusted() throws Exception {
        RateLimitFilter filter = new RateLimitFilter(properties(false, 1));

        MockHttpServletResponse first = new MockHttpServletResponse();
        MockHttpServletRequest firstRequest = post("/api/v1/plans/model", "10.0.0.1");
        firstRequest.addHeader("X-Forwarded-For", "203.0.113.10");
        filter.doFilter(firstRequest, first, (request, servletResponse) -> {
        });
        assertThat(first.getStatus()).isEqualTo(200);

        MockHttpServletResponse second = new MockHttpServletResponse();
        MockHttpServletRequest secondRequest = post("/api/v1/plans/model", "10.0.0.1");
        secondRequest.addHeader("X-Forwarded-For", "203.0.113.99");
        filter.doFilter(secondRequest, second, (request, servletResponse) -> {
        });
        assertThat(second.getStatus()).isEqualTo(429);
    }

    @Test
    void trustedProxyUsesFirstValidForwardedAddress() {
        MockHttpServletRequest request = post("/api/v1/plans/model", "127.0.0.1");
        request.addHeader("X-Forwarded-For", "not-an-ip, 198.51.100.7, 10.0.0.5");

        assertThat(RateLimitFilter.clientIp(request, true)).isEqualTo("198.51.100.7");
        assertThat(RateLimitFilter.clientIp(request, false)).isEqualTo("127.0.0.1");
    }

    @Test
    void trustedProxyBucketsPerForwardedAddress() throws Exception {
        RateLimitFilter filter = new RateLimitFilter(properties(true, 1));

        MockHttpServletResponse first = new MockHttpServletResponse();
        MockHttpServletRequest firstRequest = post("/api/v1/plans/model", "127.0.0.1");
        firstRequest.addHeader("X-Forwarded-For", "198.51.100.7");
        filter.doFilter(firstRequest, first, (request, servletResponse) -> {
        });
        assertThat(first.getStatus()).isEqualTo(200);

        MockHttpServletResponse same = new MockHttpServletResponse();
        MockHttpServletRequest sameRequest = post("/api/v1/plans/model", "127.0.0.1");
        sameRequest.addHeader("X-Forwarded-For", "198.51.100.7");
        filter.doFilter(sameRequest, same, (request, servletResponse) -> {
        });
        assertThat(same.getStatus()).isEqualTo(429);

        MockHttpServletResponse other = new MockHttpServletResponse();
        MockHttpServletRequest otherRequest = post("/api/v1/plans/model", "127.0.0.1");
        otherRequest.addHeader("X-Forwarded-For", "198.51.100.8");
        filter.doFilter(otherRequest, other, (request, servletResponse) -> {
        });
        assertThat(other.getStatus()).isEqualTo(200);
    }

    private static MockHttpServletRequest post(String path, String remoteAddr) {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", path);
        request.setRemoteAddr(remoteAddr);
        return request;
    }
}
