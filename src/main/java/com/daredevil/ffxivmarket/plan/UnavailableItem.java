package com.daredevil.ffxivmarket.plan;

public record UnavailableItem(
        int itemId,
        String name,
        String reason,
        boolean hq
) {
}
