package com.daredevil.ffxivmarket.catalog.api;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class IconUrlsTest {

    @Test
    void buildsLocalApiIconPath() {
        assertThat(IconUrls.of(21003)).isEqualTo("/api/v1/icons/21003.png");
        assertThat(IconUrls.of(1)).isEqualTo("/api/v1/icons/1.png");
    }

    @Test
    void returnsNullForMissingIcon() {
        assertThat(IconUrls.of(null)).isNull();
        assertThat(IconUrls.of(0)).isNull();
        assertThat(IconUrls.of(-5)).isNull();
    }
}
