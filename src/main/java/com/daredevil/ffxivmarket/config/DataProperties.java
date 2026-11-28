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
        String iconFallbackBaseUrl,
        int iconConcurrency,
        int iconLimit
) {
}
