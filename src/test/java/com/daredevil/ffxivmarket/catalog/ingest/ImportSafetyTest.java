package com.daredevil.ffxivmarket.catalog.ingest;

import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.junit.jupiter.api.Test;

class ImportSafetyTest {

    @Test
    void acceptsRealisticCounts() {
        assertThatCode(() -> ImportService.validateCounts(50_000, 10_000, 20_000))
                .doesNotThrowAnyException();
    }

    @Test
    void rejectsTooFewItems() {
        assertThatThrownBy(() -> ImportService.validateCounts(9_999, 10_000, 20_000))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("items=9999");
    }

    @Test
    void rejectsTooFewRecipes() {
        assertThatThrownBy(() -> ImportService.validateCounts(50_000, 999, 20_000))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("recipes=999");
    }

    @Test
    void rejectsTooFewMarketable() {
        assertThatThrownBy(() -> ImportService.validateCounts(50_000, 10_000, 999))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("marketable=999");
    }
}
