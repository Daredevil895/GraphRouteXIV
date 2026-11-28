package com.daredevil.ffxivmarket.security;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Best-effort, side-effect free parser for PostgreSQL JDBC URLs used to decide
 * whether a connection to a non-loopback host misses TLS verification.
 *
 * <p>Supported shapes: {@code jdbc:postgresql://host:port/db?params},
 * {@code jdbc:postgresql://[::1]:5432/db}, comma separated host lists,
 * and URLs without query parameters. Never throws on malformed input.
 */
public final class DbTlsUrlAnalyzer {

    private static final String PREFIX = "jdbc:postgresql://";
    private static final List<String> VERIFYING_SSLMODES = List.of("verify-full", "verify-ca", "require");

    public enum Status {
        /** Not a PostgreSQL JDBC URL (or no URL at all). */
        NOT_POSTGRES,
        /** PostgreSQL URL, but the host part could not be understood. */
        UNPARSEABLE,
        /** Every configured host is loopback, TLS is not relevant. */
        LOOPBACK_ONLY,
        /** At least one external host and TLS verification is enforced. */
        EXTERNAL_TLS,
        /** At least one external host and TLS verification is not enforced. */
        EXTERNAL_WITHOUT_TLS
    }

    public record Result(Status status, List<String> externalHosts, boolean tlsEnforced) {

        public Result {
            externalHosts = List.copyOf(externalHosts);
        }

        public boolean shouldWarn() {
            return status == Status.EXTERNAL_WITHOUT_TLS;
        }
    }

    private DbTlsUrlAnalyzer() {
    }

    public static Result analyze(String jdbcUrl) {
        if (jdbcUrl == null) {
            return new Result(Status.NOT_POSTGRES, List.of(), false);
        }
        String url = jdbcUrl.trim();
        if (!url.regionMatches(true, 0, PREFIX, 0, PREFIX.length())) {
            return new Result(Status.NOT_POSTGRES, List.of(), false);
        }
        try {
            String remainder = url.substring(PREFIX.length());
            int queryIndex = remainder.indexOf('?');
            String query = queryIndex >= 0 ? remainder.substring(queryIndex + 1) : "";
            String location = queryIndex >= 0 ? remainder.substring(0, queryIndex) : remainder;
            int slash = location.indexOf('/');
            String hostsPart = slash >= 0 ? location.substring(0, slash) : location;
            if (hostsPart.isBlank()) {
                return new Result(Status.UNPARSEABLE, List.of(), false);
            }

            List<String> externalHosts = new ArrayList<>();
            boolean anyHost = false;
            for (String rawHost : hostsPart.split(",")) {
                String host = extractHost(rawHost);
                if (host == null || host.isBlank()) {
                    continue;
                }
                anyHost = true;
                if (!isLoopback(host)) {
                    externalHosts.add(host);
                }
            }
            if (!anyHost) {
                return new Result(Status.UNPARSEABLE, List.of(), false);
            }

            boolean tlsEnforced = isTlsEnforced(query);
            if (externalHosts.isEmpty()) {
                return new Result(Status.LOOPBACK_ONLY, List.of(), tlsEnforced);
            }
            Status status = tlsEnforced ? Status.EXTERNAL_TLS : Status.EXTERNAL_WITHOUT_TLS;
            return new Result(status, externalHosts, tlsEnforced);
        } catch (RuntimeException ex) {
            return new Result(Status.UNPARSEABLE, List.of(), false);
        }
    }

    static String extractHost(String rawSegment) {
        String segment = rawSegment.trim();
        int at = segment.lastIndexOf('@');
        if (at >= 0) {
            segment = segment.substring(at + 1);
        }
        if (segment.isEmpty()) {
            return null;
        }
        if (segment.charAt(0) == '[') {
            int close = segment.indexOf(']');
            if (close < 0) {
                return null;
            }
            return segment.substring(1, close).trim();
        }
        int firstColon = segment.indexOf(':');
        int lastColon = segment.lastIndexOf(':');
        if (firstColon < 0) {
            return segment;
        }
        if (firstColon == lastColon) {
            return segment.substring(0, firstColon).trim();
        }
        // More than one colon and no brackets: assume an unbracketed IPv6 literal.
        return segment;
    }

    static boolean isLoopback(String host) {
        String normalized = host.toLowerCase(Locale.ROOT);
        return normalized.equals("localhost")
                || normalized.equals("127.0.0.1")
                || normalized.equals("::1");
    }

    static boolean isTlsEnforced(String query) {
        if (query == null || query.isBlank()) {
            return false;
        }
        for (String pair : query.split("[&;]")) {
            int equals = pair.indexOf('=');
            if (equals < 0) {
                continue;
            }
            String key = pair.substring(0, equals).trim();
            if (!key.equalsIgnoreCase("sslmode")) {
                continue;
            }
            String value = pair.substring(equals + 1).trim().toLowerCase(Locale.ROOT);
            if (VERIFYING_SSLMODES.contains(value)) {
                return true;
            }
        }
        return false;
    }
}
