package com.daredevil.ffxivmarket.market;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;

import org.junit.jupiter.api.Test;

import tools.jackson.databind.json.JsonMapper;

class UniversalisClientTest {

    @Test
    void parsesMultiItemResponse() throws Exception {
        String json = """
                {
                  "itemIDs": [5371, 5388],
                  "items": {
                    "5371": {
                      "itemID": 5371,
                      "lastUploadTime": 1795628963916,
                      "listings": [
                        {"worldID": 39, "worldName": "Omega", "pricePerUnit": 450, "quantity": 9,
                         "hq": false, "lastReviewTime": 1795628964},
                        {"worldID": 400, "worldName": "Sagittarius", "pricePerUnit": 570, "quantity": 10,
                         "hq": true, "lastReviewTime": 1795628000}
                      ]
                    },
                    "5388": {
                      "itemID": 5388,
                      "lastUploadTime": 1795628000000,
                      "listings": []
                    }
                  }
                }
                """;

        Map<Integer, MarketModels.ItemListings> parsed =
                UniversalisClient.parse(JsonMapper.builder().build().readTree(json));

        assertThat(parsed).containsKeys(5371, 5388);
        MarketModels.ItemListings lumber = parsed.get(5371);
        assertThat(lumber.listings()).hasSize(2);
        assertThat(lumber.listings().getFirst().worldName()).isEqualTo("Omega");
        assertThat(lumber.listings().getFirst().pricePerUnit()).isEqualTo(450);
        assertThat(lumber.listings().get(1).hq()).isTrue();
        assertThat(lumber.lastUploadTime()).isNotNull();
        assertThat(parsed.get(5388).listings()).isEmpty();
    }

    @Test
    void parsesSingleItemResponse() throws Exception {
        String json = """
                {
                  "itemID": 44132,
                  "lastUploadTime": 1795628963916,
                  "listings": [
                    {"worldID": 42, "worldName": "Zodiark", "pricePerUnit": 300, "quantity": 1,
                     "hq": false, "lastReviewTime": 1795556094}
                  ]
                }
                """;

        Map<Integer, MarketModels.ItemListings> parsed =
                UniversalisClient.parse(JsonMapper.builder().build().readTree(json));

        assertThat(parsed).containsOnlyKeys(44132);
        assertThat(parsed.get(44132).listings()).hasSize(1);
        assertThat(parsed.get(44132).listings().getFirst().worldId()).isEqualTo(42);
    }
}
