package com.daredevil.ffxivmarket.catalog.api;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class IconUrlsTest {

    @Test
    void buildsXivapiIconPath() {
        assertThat(IconUrls.of(21003)).isEqualTo("https://xivapi.com/i/021000/021003.png");
        assertThat(IconUrls.of(1)).isEqualTo("https://xivapi.com/i/000000/000001.png");
    }

    @Test
    void returnsNullForMissingIcon() {
        assertThat(IconUrls.of(null)).isNull();
        assertThat(IconUrls.of(0)).isNull();
    }
}
