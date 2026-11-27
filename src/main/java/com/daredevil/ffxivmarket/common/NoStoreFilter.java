package com.daredevil.ffxivmarket.common;

import java.io.IOException;

import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

/**
 * B18: catalog and price responses must never be cached by a browser or an
 * intermediary. Market data has a short server-side TTL, so a stale client cache
 * would be misleading. Runs for every API response, including CORS preflight and
 * error bodies.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 10)
public class NoStoreFilter extends OncePerRequestFilter {

    private static final String API_PREFIX = "/api/v1/";

    @Override
    protected void doFilterInternal(HttpServletRequest request,
                                    HttpServletResponse response,
                                    FilterChain filterChain) throws ServletException, IOException {
        if (request.getRequestURI().startsWith(API_PREFIX)) {
            response.setHeader("Cache-Control", "no-store");
        }
        filterChain.doFilter(request, response);
    }
}
