package com.daredevil.ffxivmarket.market;

/**
 * Market tax applied to market lots only (not NPC vendor sales).
 * The client applies it when computing totals; the API only exposes the rate.
 */
public final class MarketTax {

    private MarketTax() {
    }

    public static final int PERCENT = 5;
}