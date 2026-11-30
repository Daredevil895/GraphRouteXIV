package com.daredevil.ffxivmarket.common;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

import io.micrometer.core.instrument.simple.SimpleMeterRegistry;

class ApiMetricsTest {

    private final SimpleMeterRegistry registry = new SimpleMeterRegistry();
    private final ApiMetrics metrics = new ApiMetrics(registry);

    @Test
    void errorCountersCarryTheirTypeTag() {
        metrics.rateLimited();
        metrics.rateLimited();
        metrics.plannerBusy();
        metrics.marketDataUnavailable();

        assertThat(count("rate_limited")).isEqualTo(2.0);
        assertThat(count("planner_busy")).isEqualTo(1.0);
        assertThat(count("market_data_unavailable")).isEqualTo(1.0);
    }

    @Test
    void universalisErrorsAreTaggedByRegionAndOperation() {
        metrics.universalisError("Europe", "request");
        metrics.universalisError("Europe", "request");
        metrics.universalisError("Oceania", "parse");

        assertThat(registry.get("universalis.errors")
                .tag("region", "Europe").tag("operation", "request")
                .counter().count()).isEqualTo(2.0);
        assertThat(registry.get("universalis.errors")
                .tag("region", "Oceania").tag("operation", "parse")
                .counter().count()).isEqualTo(1.0);
    }

    private double count(String type) {
        return registry.get("api.errors").tag("type", type).counter().count();
    }
}
