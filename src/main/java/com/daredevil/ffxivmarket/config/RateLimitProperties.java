package com.daredevil.ffxivmarket.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "app.rate-limit")
public record RateLimitProperties(
        boolean enabled,
        int requestsPerMinute,
        int burst,
        int cleanupMinutes,
        boolean trustForwarded
) {
}
