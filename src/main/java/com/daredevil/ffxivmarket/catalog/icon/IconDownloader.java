package com.daredevil.ffxivmarket.catalog.icon;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import com.daredevil.ffxivmarket.config.DataProperties;

/**
 * Downloads one item icon. The primary source is XIVAPI v1
 * ({@code https://xivapi.com/i/021000/021003.png}); newer icons that v1 does not
 * host yet are fetched from the optional fallback source (XIVAPI v2 asset API).
 *
 * <p>Retries up to three times per source on {@code 429}/{@code 5xx} (and transient
 * network errors) with a short linear backoff. Writes are the caller's job so they
 * can go through a temp file + atomic move.
 */
@Component
public class IconDownloader {

    private static final Logger log = LoggerFactory.getLogger(IconDownloader.class);
    private static final int MAX_ATTEMPTS = 3;
    private static final Duration TIMEOUT = Duration.ofSeconds(10);
    private static final String USER_AGENT = "ffxiv-market/0.1 (icon import)";

    private final HttpClient http;
    private final String baseUrl;
    private final String fallbackBaseUrl;

    public IconDownloader(DataProperties properties) {
        this.baseUrl = trimSlash(properties.iconBaseUrl());
        this.fallbackBaseUrl = trimSlash(properties.iconFallbackBaseUrl());
        this.http = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(10))
                .followRedirects(HttpClient.Redirect.NORMAL)
                .build();
    }

    public byte[] fetch(int iconId) throws IOException, InterruptedException {
        IOException last = null;
        boolean canBeMissing = true;
        for (URI uri : uris(iconId)) {
            try {
                return fetchUri(uri);
            } catch (IconNotFoundException exception) {
                last = exception;
            } catch (IOException exception) {
                // A transport/server error means "try again later", not "no such icon".
                canBeMissing = false;
                last = exception;
            }
        }
        if (last == null) {
            throw new IOException("No icon source configured");
        }
        if (canBeMissing) {
            throw new IconNotFoundException("HTTP 404 for icon " + iconId);
        }
        throw last instanceof IconNotFoundException
                ? new IOException(last.getMessage(), last)
                : last;
    }

    private List<URI> uris(int iconId) {
        List<URI> uris = new ArrayList<>(2);
        if (!baseUrl.isBlank()) {
            uris.add(URI.create(url(iconId)));
        }
        if (!fallbackBaseUrl.isBlank()) {
            uris.add(URI.create(fallbackUrl(iconId)));
        }
        return uris;
    }

    private byte[] fetchUri(URI uri) throws IOException, InterruptedException {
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
            if (status == 404 || status == 410) {
                throw new IconNotFoundException("HTTP " + status + " for " + uri);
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

    String fallbackUrl(int iconId) {
        int folder = (iconId / 1000) * 1000;
        return "%s?path=ui/icon/%06d/%06d.tex&format=png"
                .formatted(fallbackBaseUrl, folder, iconId);
    }

    private static String trimSlash(String value) {
        if (value == null) {
            return "";
        }
        String trimmed = value.trim();
        return trimmed.endsWith("/") ? trimmed.substring(0, trimmed.length() - 1) : trimmed;
    }

    private static void backoff(int attempt, Integer status) throws InterruptedException {
        long millis = 200L * attempt;
        log.debug("retrying icon download after {} ms (HTTP {})", millis, status);
        Thread.sleep(millis);
    }
}
