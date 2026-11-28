package com.daredevil.ffxivmarket.common;

import java.io.IOException;
import java.util.List;

import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

/**
 * B18 + SEC-08: catalog/price responses and operational endpoints must never be cached by a
 * browser or an intermediary. Market data has a short server-side TTL; actuator and OpenAPI
 * responses can leak topology and must not be stored either.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 10)
public class NoStoreFilter extends OncePerRequestFilter {

    private static final List<String> NO_STORE_PREFIXES = List.of(
            "/api/v1/",
            "/actuator",
            "/v3/api-docs",
            "/swagger-ui");

    /**
     * Round 5: local item icons are immutable and opt into a long-lived public cache. They
     * must not inherit the blanket {@code no-store} rule for API responses.
     */
    private static final List<String> IMMUTABLE_PREFIXES = List.of("/api/v1/icons/");

    @Override
    protected void doFilterInternal(HttpServletRequest request,
                                    HttpServletResponse response,
                                    FilterChain filterChain) throws ServletException, IOException {
        String path = request.getRequestURI();
        boolean noStore = NO_STORE_PREFIXES.stream().anyMatch(path::startsWith)
                && IMMUTABLE_PREFIXES.stream().noneMatch(path::startsWith);
        if (noStore) {
            response.setHeader("Cache-Control", "no-store");
        }
        filterChain.doFilter(request, response);
    }
}
