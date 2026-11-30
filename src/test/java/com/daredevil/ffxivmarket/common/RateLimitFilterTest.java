package com.daredevil.ffxivmarket.common;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import com.daredevil.ffxivmarket.config.RateLimitProperties;

import io.micrometer.core.instrument.simple.SimpleMeterRegistry;

class RateLimitFilterTest {

    private static RateLimitProperties properties(boolean trustForwarded, int burst) {
        return properties(trustForwarded, burst, List.of());
    }

    private static RateLimitProperties properties(boolean trustForwarded, int burst, List<String> trustedProxies) {
        return new RateLimitProperties(true, 6, burst, 10, trustForwarded, trustedProxies);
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
    void rateLimitedResponseIncrementsTheErrorMetric() throws Exception {
        SimpleMeterRegistry registry = new SimpleMeterRegistry();
        RateLimitFilter filter = new RateLimitFilter(properties(false, 1), new ApiMetrics(registry));

        filter.doFilter(post("/api/v1/plans/model", "10.0.0.1"), new MockHttpServletResponse(),
                (request, servletResponse) -> {
                });
        MockHttpServletResponse limited = new MockHttpServletResponse();
        filter.doFilter(post("/api/v1/plans/model", "10.0.0.1"), limited,
                (request, servletResponse) -> {
                });

        assertThat(limited.getStatus()).isEqualTo(429);
        assertThat(registry.get("api.errors").tag("type", "rate_limited").counter().count())
                .isEqualTo(1.0);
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
    void itemEndpointsAreLimited() throws Exception {
        RateLimitFilter filter = new RateLimitFilter(properties(false, 1));

        MockHttpServletResponse search = new MockHttpServletResponse();
        filter.doFilter(get("/api/v1/items", "10.0.0.1"), search, (request, servletResponse) -> {
        });
        assertThat(search.getStatus()).isEqualTo(200);

        MockHttpServletResponse details = new MockHttpServletResponse();
        filter.doFilter(get("/api/v1/items/5371", "10.0.0.1"), details, (request, servletResponse) -> {
        });
        assertThat(details.getStatus()).isEqualTo(429);
        assertThat(details.getContentAsString()).contains("\"code\":\"rate_limited\"");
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

        assertThat(RateLimitFilter.clientIp(request, true, List.of("127.0.0.1"))).isEqualTo("198.51.100.7");
        assertThat(RateLimitFilter.clientIp(request, false, List.of("127.0.0.1"))).isEqualTo("127.0.0.1");
    }

    @Test
    void forwardedAddressIsIgnoredWhenRemoteIsNotATrustedProxy() {
        MockHttpServletRequest request = post("/api/v1/plans/model", "10.0.0.1");
        request.addHeader("X-Forwarded-For", "198.51.100.7");

        assertThat(RateLimitFilter.clientIp(request, true, List.of("127.0.0.1"))).isEqualTo("10.0.0.1");
    }

    @Test
    void forwardedAddressIsIgnoredWhenTrustedListIsEmpty() {
        MockHttpServletRequest request = post("/api/v1/plans/model", "127.0.0.1");
        request.addHeader("X-Forwarded-For", "198.51.100.7");

        assertThat(RateLimitFilter.clientIp(request, true, List.of())).isEqualTo("127.0.0.1");
    }

    @Test
    void cidrTrustedProxyMatchesRemoteAddress() {
        MockHttpServletRequest ipv4 = post("/api/v1/plans/model", "10.1.2.3");
        ipv4.addHeader("X-Forwarded-For", "198.51.100.7");
        assertThat(RateLimitFilter.clientIp(ipv4, true, List.of("10.0.0.0/8"))).isEqualTo("198.51.100.7");
        assertThat(RateLimitFilter.clientIp(ipv4, true, List.of("10.1.2.0/24"))).isEqualTo("198.51.100.7");
        assertThat(RateLimitFilter.clientIp(ipv4, true, List.of("10.1.3.0/24"))).isEqualTo("10.1.2.3");

        MockHttpServletRequest ipv6 = post("/api/v1/plans/model", "2001:db8::1");
        ipv6.addHeader("X-Forwarded-For", "198.51.100.7");
        assertThat(RateLimitFilter.clientIp(ipv6, true, List.of("2001:db8::/32"))).isEqualTo("198.51.100.7");
    }

    @Test
    void invalidTrustedEntriesNeverMatch() {
        assertThat(RateLimitFilter.isTrustedProxy("garbage", List.of("garbage"))).isFalse();
        assertThat(RateLimitFilter.isTrustedProxy("garbage", List.of("not-an-ip"))).isFalse();
        assertThat(RateLimitFilter.isTrustedProxy("10.0.0.1", List.of("10.0.0.0/not-bits"))).isFalse();
        assertThat(RateLimitFilter.isTrustedProxy("10.0.0.1", List.of("10.0.0.0/33"))).isFalse();
    }

    @Test
    void trustedProxyBucketsPerForwardedAddress() throws Exception {
        RateLimitFilter filter = new RateLimitFilter(properties(true, 1, List.of("127.0.0.1")));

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

    private static MockHttpServletRequest get(String path, String remoteAddr) {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", path);
        request.setRemoteAddr(remoteAddr);
        return request;
    }
}
