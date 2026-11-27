package com.daredevil.ffxivmarket.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "app.market")
public record MarketProperties(
        int cacheTtlSeconds,
        long maxUnitPrice,
        long maxLotTotal,
        int maxLotsPerItem,
        int maxLotsPerWorldItem,
        long cacheMaxWeight,
        int maxConcurrentFetches,
        long fetchQueueTimeoutMillis
) {
}
