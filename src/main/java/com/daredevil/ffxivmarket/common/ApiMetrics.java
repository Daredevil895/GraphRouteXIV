package com.daredevil.ffxivmarket.common;

import org.springframework.stereotype.Component;

import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;

/** Error counter for the API surface; the alerting side lives in deploy/prometheus-alerts.yml. */
@Component
public class ApiMetrics {

    private final MeterRegistry registry;

    public ApiMetrics(MeterRegistry registry) {
        this.registry = registry;
    }

    public void rateLimited() {
        count("rate_limited");
    }

    public void plannerBusy() {
        count("planner_busy");
    }

    public void marketDataUnavailable() {
        count("market_data_unavailable");
    }

    public void universalisError(String region, String operation) {
        Counter.builder("universalis.errors")
                .tag("region", region)
                .tag("operation", operation)
                .register(registry)
                .increment();
    }

    private void count(String type) {
        Counter.builder("api.errors").tag("type", type).register(registry).increment();
    }
}
