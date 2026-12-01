package com.daredevil.ffxivmarket.market;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.util.UriUtils;

import com.daredevil.ffxivmarket.common.ApiMetrics;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@Component
public class UniversalisClient implements MarketDataProvider {

    private final RestClient restClient;
    private final ObjectMapper mapper;
    private final ApiMetrics metrics;

    public UniversalisClient(@Qualifier("universalisRestClient") RestClient restClient,
                             ObjectMapper mapper,
                             ApiMetrics metrics) {
        this.restClient = restClient;
        this.mapper = mapper;
        this.metrics = metrics;
    }

    @Override
    public Map<Integer, MarketModels.ItemListings> fetchRegion(String region,
                                                               List<Integer> itemIds,
                                                               int listingsLimit) {
        if (itemIds.isEmpty()) {
            return Map.of();
        }
        String ids = itemIds.stream().map(String::valueOf).collect(Collectors.joining(","));
        String regionSegment = UriUtils.encodePathSegment(region, StandardCharsets.UTF_8);
        String path = "/api/v2/" + regionSegment + "/" + ids + "?listings=" + listingsLimit;
        String body = get(path, region);
        if (body == null || body.isBlank()) {
            return Map.of();
        }
        try {
            return parse(mapper.readTree(body));
        } catch (Exception exception) {
            metrics.universalisError(region, "parse");
            throw new MarketDataException("Failed to parse Universalis response for " + region, exception);
        }
    }

    private String get(String path, String region) {
        RuntimeException last = null;
        for (int attempt = 1; attempt <= 2; attempt++) {
            try {
                return restClient.get().uri(path).retrieve().body(String.class);
            } catch (RuntimeException exception) {
                last = exception;
                if (attempt == 1) {
                    try {
                        Thread.sleep(200);
                    } catch (InterruptedException interrupted) {
                        Thread.currentThread().interrupt();
                        break;
                    }
                }
            }
        }
        metrics.universalisError(region, "request");
        throw new MarketDataException("Universalis request failed for " + region, last);
    }

    static Map<Integer, MarketModels.ItemListings> parse(JsonNode root) {
        Map<Integer, MarketModels.ItemListings> result = new LinkedHashMap<>();
        JsonNode items = root.get("items");
        if (items != null && items.isObject()) {
            for (Map.Entry<String, JsonNode> entry : items.properties()) {
                MarketModels.ItemListings parsed = parseItem(entry.getValue());
                if (parsed != null) {
                    result.put(parsed.itemId(), parsed);
                }
            }
        } else if (root.has("itemID")) {
            MarketModels.ItemListings parsed = parseItem(root);
            if (parsed != null) {
                result.put(parsed.itemId(), parsed);
            }
        }
        return result;
    }

    private static MarketModels.ItemListings parseItem(JsonNode node) {
        int itemId = node.path("itemID").asInt(0);
        if (itemId <= 0) {
            return null;
        }
        List<MarketModels.Listing> listings = new ArrayList<>();
        JsonNode array = node.get("listings");
        if (array != null && array.isArray()) {
            for (JsonNode listing : array) {
                int worldId = listing.path("worldID").asInt(0);
                int pricePerUnit = listing.path("pricePerUnit").asInt(0);
                int quantity = listing.path("quantity").asInt(0);
                if (worldId <= 0 || pricePerUnit <= 0 || quantity <= 0) {
                    continue;
                }
                long reviewTime = listing.path("lastReviewTime").asLong(0);
                listings.add(new MarketModels.Listing(
                        worldId,
                        listing.path("worldName").asString(null),
                        pricePerUnit,
                        quantity,
                        listing.path("hq").asBoolean(false),
                        reviewTime > 0 ? Instant.ofEpochSecond(reviewTime) : null));
            }
        }
        long uploadTime = node.path("lastUploadTime").asLong(0);
        return new MarketModels.ItemListings(
                itemId,
                uploadTime > 0 ? Instant.ofEpochMilli(uploadTime) : null,
                List.copyOf(listings));
    }
}
