package com.daredevil.ffxivmarket.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "app.http")
public record HttpProperties(
        long maxBodyBytes
) {
}
