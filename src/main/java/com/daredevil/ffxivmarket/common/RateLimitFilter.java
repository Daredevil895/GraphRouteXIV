package com.daredevil.ffxivmarket.common;

import java.io.IOException;
import java.net.InetAddress;
import java.net.UnknownHostException;
import java.time.Duration;
import java.util.Arrays;
import java.util.List;
import java.util.concurrent.TimeUnit;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import com.daredevil.ffxivmarket.config.RateLimitProperties;
import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;

import io.micrometer.core.instrument.Metrics;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

/**
 * SEC-01: per-IP token bucket for the expensive endpoints. The default client IP is
 * {@code remoteAddr}; {@code X-Forwarded-For} is only consulted when it is enabled and the
 * direct peer is a configured trusted proxy, and even then only the first syntactically valid
 * address is used.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 5)
public class RateLimitFilter extends OncePerRequestFilter {

    private static final String PLANS_MODEL_PATH = "/api/v1/plans/model";
    private static final String PRICES_PATH = "/api/v1/prices";
    private static final String ITEMS_PATH = "/api/v1/items";
    private static final long MAX_BUCKETS = 10_000;

    private final RateLimitProperties properties;
    private final ApiMetrics metrics;
    private final Cache<String, TokenBucket> buckets;
    private final double refillPerSecond;
    private final int capacity;

    public RateLimitFilter(RateLimitProperties properties) {
        this(properties, new ApiMetrics(Metrics.globalRegistry));
    }

    @Autowired
    public RateLimitFilter(RateLimitProperties properties, ApiMetrics metrics) {
        this.properties = properties;
        this.metrics = metrics;
        this.capacity = Math.max(1, properties.burst());
        this.refillPerSecond = Math.max(0.001, properties.requestsPerMinute() / 60.0);
        this.buckets = Caffeine.newBuilder()
                .expireAfterAccess(Duration.ofMinutes(Math.max(1, properties.cleanupMinutes())))
                .maximumSize(MAX_BUCKETS)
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
        String clientIp = clientIp(request, properties.trustForwarded(), properties.trustedProxies());
        TokenBucket bucket = buckets.get(clientIp, key -> new TokenBucket(capacity, refillPerSecond));
        long retryAfterSeconds = bucket.tryConsume();
        if (retryAfterSeconds > 0) {
            metrics.rateLimited();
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
            return PLANS_MODEL_PATH.equals(path);
        }
        if (!"GET".equals(method)) {
            return false;
        }
        return PRICES_PATH.equals(path)
                || ITEMS_PATH.equals(path)
                || path.startsWith(ITEMS_PATH + "/");
    }

    static String clientIp(HttpServletRequest request, boolean trustForwarded, List<String> trustedProxies) {
        String remote = request.getRemoteAddr();
        String remoteAddr = remote == null || remote.isBlank() ? "unknown" : remote.trim();
        if (trustForwarded && isTrustedProxy(remoteAddr, trustedProxies)) {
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
        return remoteAddr;
    }

    /**
     * SEC-01: XFF is only trusted when the direct peer matches an exact address or CIDR in the
     * configured list. An empty list trusts no one.
     */
    static boolean isTrustedProxy(String remoteAddr, List<String> trustedProxies) {
        if (remoteAddr == null || remoteAddr.isBlank() || trustedProxies == null) {
            return false;
        }
        String remote = normalizeHost(remoteAddr);
        for (String entry : trustedProxies) {
            if (entry == null || entry.isBlank()) {
                continue;
            }
            String rule = entry.trim();
            int slash = rule.indexOf('/');
            if (slash < 0) {
                byte[] remoteBytes = parseAddress(remote);
                if (remoteBytes != null && Arrays.equals(remoteBytes, parseAddress(rule))) {
                    return true;
                }
                continue;
            }
            int prefixBits;
            try {
                prefixBits = Integer.parseInt(rule.substring(slash + 1));
            } catch (NumberFormatException exception) {
                continue;
            }
            if (cidrMatches(remote, rule.substring(0, slash), prefixBits)) {
                return true;
            }
        }
        return false;
    }

    private static boolean cidrMatches(String remote, String network, int prefixBits) {
        byte[] remoteBytes = parseAddress(remote);
        byte[] networkBytes = parseAddress(network);
        if (remoteBytes == null || networkBytes == null || remoteBytes.length != networkBytes.length) {
            return false;
        }
        if (prefixBits < 0 || prefixBits > remoteBytes.length * 8) {
            return false;
        }
        int fullBytes = prefixBits / 8;
        for (int index = 0; index < fullBytes; index++) {
            if (remoteBytes[index] != networkBytes[index]) {
                return false;
            }
        }
        int remainderBits = prefixBits % 8;
        if (remainderBits == 0) {
            return true;
        }
        int mask = (0xFF << (8 - remainderBits)) & 0xFF;
        return (remoteBytes[fullBytes] & mask) == (networkBytes[fullBytes] & mask);
    }

    private static String normalizeHost(String value) {
        String host = value.trim();
        if (host.startsWith("[") && host.endsWith("]")) {
            host = host.substring(1, host.length() - 1);
        }
        return host;
    }

    /** Parses a numeric IPv4/IPv6 literal to bytes without a DNS lookup; null when invalid. */
    private static byte[] parseAddress(String value) {
        String host = normalizeHost(value);
        if (host.indexOf(':') >= 0) {
            if (!host.matches("[0-9a-fA-F:.]+")) {
                return null;
            }
            try {
                return InetAddress.getByName(host).getAddress();
            } catch (UnknownHostException exception) {
                return null;
            }
        }
        String[] parts = host.split("\\.", -1);
        if (parts.length != 4) {
            return null;
        }
        byte[] bytes = new byte[4];
        for (int index = 0; index < 4; index++) {
            String part = parts[index];
            if (part.isEmpty() || part.length() > 3 || !part.chars().allMatch(Character::isDigit)) {
                return null;
            }
            int octet = Integer.parseInt(part);
            if (octet > 255) {
                return null;
            }
            bytes[index] = (byte) octet;
        }
        return bytes;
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
