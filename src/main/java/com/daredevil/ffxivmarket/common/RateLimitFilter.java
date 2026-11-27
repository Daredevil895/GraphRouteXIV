package com.daredevil.ffxivmarket.common;

import java.io.IOException;
import java.time.Duration;
import java.util.concurrent.TimeUnit;

import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import com.daredevil.ffxivmarket.config.RateLimitProperties;
import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

/**
 * SEC-01: per-IP token bucket for the expensive endpoints. The default client IP is
 * {@code remoteAddr}; {@code X-Forwarded-For} is only consulted when a trusted reverse proxy
 * is explicitly enabled, and even then only the first syntactically valid address is used.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 5)
public class RateLimitFilter extends OncePerRequestFilter {

    private static final String PLANS_PATH = "/api/v1/plans";
    private static final String PLANS_MODEL_PATH = "/api/v1/plans/model";
    private static final String PRICES_PATH = "/api/v1/prices";

    private final RateLimitProperties properties;
    private final Cache<String, TokenBucket> buckets;
    private final double refillPerSecond;
    private final int capacity;

    public RateLimitFilter(RateLimitProperties properties) {
        this.properties = properties;
        this.capacity = Math.max(1, properties.burst());
        this.refillPerSecond = Math.max(0.001, properties.requestsPerMinute() / 60.0);
        this.buckets = Caffeine.newBuilder()
                .expireAfterAccess(Duration.ofMinutes(Math.max(1, properties.cleanupMinutes())))
                .build();
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request,
                                    HttpServletResponse response,
                                    FilterChain filterChain) throws ServletException, IOException {
        if (!properties.enabled() || !isLimited(request)) {
            filterChain.doFilter(request, response);
            return;
        }
        String clientIp = clientIp(request, properties.trustForwarded());
        TokenBucket bucket = buckets.get(clientIp, key -> new TokenBucket(capacity, refillPerSecond));
        long retryAfterSeconds = bucket.tryConsume();
        if (retryAfterSeconds > 0) {
            response.setStatus(429);
            response.setContentType("application/problem+json");
            response.setCharacterEncoding("UTF-8");
            response.setHeader("Retry-After", Long.toString(retryAfterSeconds));
            response.getWriter().write("""
                    {"type":"about:blank","title":"Too many requests","status":429,\
                    "detail":"Rate limit exceeded for this client; retry later","code":"rate_limited"}""");
            return;
        }
        filterChain.doFilter(request, response);
    }

    private static boolean isLimited(HttpServletRequest request) {
        String path = request.getRequestURI();
        String method = request.getMethod();
        if ("POST".equals(method)) {
            return PLANS_PATH.equals(path) || PLANS_MODEL_PATH.equals(path);
        }
        return "GET".equals(method) && PRICES_PATH.equals(path);
    }

    static String clientIp(HttpServletRequest request, boolean trustForwarded) {
        if (trustForwarded) {
            String forwarded = request.getHeader("X-Forwarded-For");
            if (forwarded != null) {
                for (String part : forwarded.split(",")) {
                    String candidate = part.trim();
                    if (isIpLiteral(candidate)) {
                        return candidate;
                    }
                }
            }
        }
        String remote = request.getRemoteAddr();
        return remote == null || remote.isBlank() ? "unknown" : remote.trim();
    }

    static boolean isIpLiteral(String value) {
        if (value == null || value.isBlank()) {
            return false;
        }
        String candidate = value;
        if (candidate.startsWith("[") && candidate.endsWith("]")) {
            candidate = candidate.substring(1, candidate.length() - 1);
        }
        if (candidate.indexOf(':') >= 0) {
            // Only hex digits, dots and colons: java.net must not perform a DNS lookup.
            if (!candidate.matches("[0-9a-fA-F:.]+")) {
                return false;
            }
            try {
                return java.net.InetAddress.getByName(candidate) instanceof java.net.Inet6Address;
            } catch (java.net.UnknownHostException exception) {
                return false;
            }
        }
        String[] parts = candidate.split("\\.", -1);
        if (parts.length != 4) {
            return false;
        }
        for (String part : parts) {
            if (part.isEmpty() || part.length() > 3 || !part.chars().allMatch(Character::isDigit)) {
                return false;
            }
            if (Integer.parseInt(part) > 255) {
                return false;
            }
        }
        return true;
    }

    private static final class TokenBucket {

        private final int capacity;
        private final double refillPerSecond;
        private double tokens;
        private long lastRefillNanos;

        private TokenBucket(int capacity, double refillPerSecond) {
            this.capacity = capacity;
            this.refillPerSecond = refillPerSecond;
            this.tokens = capacity;
            this.lastRefillNanos = System.nanoTime();
        }

        /**
         * @return 0 when a token was consumed, otherwise the seconds to wait before retrying.
         */
        synchronized long tryConsume() {
            long now = System.nanoTime();
            double elapsedSeconds = (now - lastRefillNanos) / (double) TimeUnit.SECONDS.toNanos(1);
            if (elapsedSeconds > 0) {
                tokens = Math.min(capacity, tokens + elapsedSeconds * refillPerSecond);
                lastRefillNanos = now;
            }
            if (tokens >= 1.0) {
                tokens -= 1.0;
                return 0;
            }
            return Math.max(1, (long) Math.ceil((1.0 - tokens) / refillPerSecond));
        }
    }
}
