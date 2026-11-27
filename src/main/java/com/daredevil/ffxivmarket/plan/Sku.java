package com.daredevil.ffxivmarket.plan;

public record Sku(int itemId, boolean hq) {

    public static Sku nq(int itemId) {
        return new Sku(itemId, false);
    }

    public static Sku of(int itemId, boolean hq) {
        return new Sku(itemId, hq);
    }
}
