package com.daredevil.ffxivmarket.catalog.ingest;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import com.daredevil.ffxivmarket.config.DataProperties;

@Component
public class RawDataDownloader {

    private static final Logger log = LoggerFactory.getLogger(RawDataDownloader.class);
    private static final String TEAMCRAFT_SHOPS =
            "https://raw.githubusercontent.com/ffxiv-teamcraft/ffxiv-teamcraft/master/libs/data/src/lib/json/shops.json";

    private final DataProperties properties;
    private final HttpClient http;

    public RawDataDownloader(DataProperties properties) {
        this.properties = properties;
        this.http = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(10))
                .followRedirects(HttpClient.Redirect.NORMAL)
                .build();
    }

    public void ensureAll() throws IOException, InterruptedException {
        ensureAll(false);
    }

    public void ensureAll(boolean refresh) throws IOException, InterruptedException {
        Map<String, String> files = new LinkedHashMap<>();
        files.put("Item.csv", properties.dataminingBaseUrl() + "/Item.csv");
        files.put("Recipe.csv", properties.dataminingBaseUrl() + "/Recipe.csv");
        files.put("RecipeLevelTable.csv", properties.dataminingBaseUrl() + "/RecipeLevelTable.csv");
        files.put("SecretRecipeBook.csv", properties.dataminingBaseUrl() + "/SecretRecipeBook.csv");
        files.put("CraftType.csv", properties.dataminingBaseUrl() + "/CraftType.csv");
        files.put("ItemUICategory.csv", properties.dataminingBaseUrl() + "/ItemUICategory.csv");
        files.put("ENpcResident.csv", properties.dataminingBaseUrl() + "/ENpcResident.csv");
        files.put("PlaceName.csv", properties.dataminingBaseUrl() + "/PlaceName.csv");
        files.put("npcs.json",
                "https://raw.githubusercontent.com/ffxiv-teamcraft/ffxiv-teamcraft/master/libs/data/src/lib/json/npcs.json");
        files.put("shops.json", TEAMCRAFT_SHOPS);
        files.put("marketable.json", properties.universalisBaseUrl() + "/api/v2/marketable");

        Files.createDirectories(properties.rawDir());
        for (Map.Entry<String, String> entry : files.entrySet()) {
            ensure(entry.getKey(), entry.getValue(), refresh);
        }
    }

    public Path path(String name) {
        return properties.rawDir().resolve(name);
    }

    private void ensure(String name, String url, boolean refresh) throws IOException, InterruptedException {
        Path target = path(name);
        if (!refresh && Files.exists(target) && Files.size(target) > 1024) {
            log.info("using cached {}", target);
            return;
        }

        log.info("downloading {} from {}", name, url);
        Path temp = target.resolveSibling(name + ".tmp");
        HttpRequest request = HttpRequest.newBuilder(URI.create(url))
                .timeout(Duration.ofMinutes(5))
                .header("User-Agent", "ffxiv-market/0.1 (local development)")
                .GET()
                .build();
        try {
            HttpResponse<Path> response = http.send(request, HttpResponse.BodyHandlers.ofFile(temp));
            if (response.statusCode() != 200) {
                throw new IOException("HTTP " + response.statusCode() + " for " + url);
            }
            Files.move(temp, target, StandardCopyOption.REPLACE_EXISTING);
            log.info("saved {} ({} bytes)", target, Files.size(target));
        } finally {
            Files.deleteIfExists(temp);
        }
    }
}
