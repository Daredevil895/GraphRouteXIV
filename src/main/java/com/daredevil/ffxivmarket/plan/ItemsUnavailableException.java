package com.daredevil.ffxivmarket.plan;

import java.util.List;

public class ItemsUnavailableException extends RuntimeException {

    private final List<UnavailableItem> items;
    private final boolean canCraftFallback;

    public ItemsUnavailableException(List<UnavailableItem> items, boolean canCraftFallback) {
        super("Some required items are not available on the market or from vendors");
        this.items = List.copyOf(items);
        this.canCraftFallback = canCraftFallback;
    }

    public List<UnavailableItem> getItems() {
        return items;
    }

    public boolean isCanCraftFallback() {
        return canCraftFallback;
    }
}
