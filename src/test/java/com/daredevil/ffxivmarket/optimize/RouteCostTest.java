package com.daredevil.ffxivmarket.optimize;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class RouteCostTest {

    @Test
    void noTripIsFree() {
        assertThat(RouteCost.of(0, 0)).isZero();
    }

    @Test
    void euOnlyCountsReturn() {
        assertThat(RouteCost.of(1, 0)).isEqualTo(2);
        assertThat(RouteCost.of(2, 0)).isEqualTo(3);
        assertThat(RouteCost.of(3, 0)).isEqualTo(4);
    }

    @Test
    void materiaAddsFourEachWay() {
        assertThat(RouteCost.of(0, 1)).isEqualTo(8);
        assertThat(RouteCost.of(0, 2)).isEqualTo(9);
        assertThat(RouteCost.of(1, 1)).isEqualTo(9);
        assertThat(RouteCost.of(2, 1)).isEqualTo(10);
    }
}
