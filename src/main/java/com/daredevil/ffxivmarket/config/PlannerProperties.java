package com.daredevil.ffxivmarket.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "app.planner")
public record PlannerProperties(
        int maxTargets,
        int maxRecipeItems,
        int maxMovesLimit,
        int maxConcurrentModels,
        long modelQueueTimeoutMillis
) {
}
