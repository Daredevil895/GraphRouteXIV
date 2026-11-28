package com.daredevil.ffxivmarket.catalog.icon;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import com.daredevil.ffxivmarket.config.DataProperties;

/**
 * Downloads one item icon from XIVAPI. Retries up to three times on {@code 429}/{@code 5xx}
 * (and transient network errors) with a short linear backoff. Writes are the caller's job
 * so they can go through a temp file + atomic move.
 */
@Component
public class IconDownloader {

    private static final Logger log = LoggerFactory.getLogger(IconDownloader.class);
    private static final int MAX_ATTEMPTS = 3;
    private static final Duration TIMEOUT = Duration.ofSeconds(10);
    private static final String USER_AGENT = "ffxiv-market/0.1 (icon import)";

    private final HttpClient http;
    private final String baseUrl;

    public IconDownloader(DataProperties properties) {
        String base = properties.iconBaseUrl();
        this.baseUrl = base.endsWith("/") ? base.substring(0, base.length() - 1) : base;
        this.http = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(10))
                .followRedirects(HttpClient.Redirect.NORMAL)
                .build();
    }

    public byte[] fetch(int iconId) throws IOException, InterruptedException {
        URI uri = URI.create(url(iconId));
        IOException last = null;
        for (int attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
            HttpResponse<byte[]> response;
            try {
                HttpRequest request = HttpRequest.newBuilder(uri)
                        .timeout(TIMEOUT)
                        .header("User-Agent", USER_AGENT)
                        .GET()
                        .build();
                response = http.send(request, HttpResponse.BodyHandlers.ofByteArray());
            } catch (IOException exception) {
                last = exception;
                if (attempt < MAX_ATTEMPTS) {
                    backoff(attempt, null);
                    continue;
                }
                throw exception;
            }
            int status = response.statusCode();
            if (status == 200) {
                return response.body();
            }
            last = new IOException("HTTP " + status + " for " + uri);
            if (status == 429 || status >= 500) {
                if (attempt < MAX_ATTEMPTS) {
                    backoff(attempt, status);
                    continue;
                }
            }
            throw last;
        }
        throw last == null ? new IOException("Failed to download " + uri) : last;
    }

    String url(int iconId) {
        int folder = (iconId / 1000) * 1000;
        return "%s/i/%06d/%06d.png".formatted(baseUrl, folder, iconId);
    }

    private static void backoff(int attempt, Integer status) throws InterruptedException {
        long millis = 200L * attempt;
        log.debug("retrying icon download after {} ms (HTTP {})", millis, status);
        Thread.sleep(millis);
    }
}
