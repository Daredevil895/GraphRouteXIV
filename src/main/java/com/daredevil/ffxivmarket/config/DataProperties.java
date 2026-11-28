package com.daredevil.ffxivmarket.config;

import java.nio.file.Path;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "app.data")
public record DataProperties(
        Path rawDir,
        Path iconDir,
        String patch,
        String universalisBaseUrl,
        String dataminingBaseUrl,
        String iconBaseUrl,
        int iconConcurrency,
        int iconLimit
) {
    /**
     * Defaults for optional icon import settings, so tests and partial local configs do not
     * need to spell out every field.
     */
    public DataProperties {
        if (iconBaseUrl == null || iconBaseUrl.isBlank()) {
            iconBaseUrl = "https://xivapi.com";
        }
        if (iconConcurrency <= 0) {
            iconConcurrency = 8;
        }
        if (iconLimit < 0) {
            iconLimit = 0;
        }
    }
}
