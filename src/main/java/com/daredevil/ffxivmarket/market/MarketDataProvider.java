package com.daredevil.ffxivmarket.market;

import java.util.List;
import java.util.Map;

public interface MarketDataProvider {

    Map<Integer, MarketModels.ItemListings> fetchRegion(String region, List<Integer> itemIds, int listingsLimit);
}
