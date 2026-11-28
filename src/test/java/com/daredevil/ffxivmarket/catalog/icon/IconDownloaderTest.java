package com.daredevil.ffxivmarket.catalog.icon;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.concurrent.atomic.AtomicInteger;

import org.junit.jupiter.api.Test;

import com.daredevil.ffxivmarket.config.DataProperties;
import com.sun.net.httpserver.HttpServer;

class IconDownloaderTest {

    @Test
    void buildsXivapiFolderPath() {
        IconDownloader downloader = new IconDownloader(properties("https://xivapi.com"));

        assertThat(downloader.url(21003)).isEqualTo("https://xivapi.com/i/021000/021003.png");
        assertThat(downloader.url(1)).isEqualTo("https://xivapi.com/i/000000/000001.png");
    }

    @Test
    void retriesOnServerErrors() throws Exception {
        AtomicInteger calls = new AtomicInteger();
        byte[] body = "png".getBytes(StandardCharsets.US_ASCII);
        HttpServer server = server(exchange -> {
            int call = calls.incrementAndGet();
            exchange.sendResponseHeaders(call < 3 ? 500 : 200, body.length);
            exchange.getResponseBody().write(body);
            exchange.close();
        });
        try {
            IconDownloader downloader = new IconDownloader(
                    properties("http://127.0.0.1:" + server.getAddress().getPort()));

            assertThat(downloader.fetch(21003)).containsExactly(body);
            assertThat(calls).hasValue(3);
        } finally {
            server.stop(0);
        }
    }

    @Test
    void doesNotRetryClientErrors() throws Exception {
        AtomicInteger calls = new AtomicInteger();
        HttpServer server = server(exchange -> {
            calls.incrementAndGet();
            exchange.sendResponseHeaders(404, -1);
            exchange.close();
        });
        try {
            IconDownloader downloader = new IconDownloader(
                    properties("http://127.0.0.1:" + server.getAddress().getPort()));

            assertThatThrownBy(() -> downloader.fetch(21003))
                    .isInstanceOf(IconNotFoundException.class)
                    .hasMessageContaining("404");
            assertThat(calls).hasValue(1);
        } finally {
            server.stop(0);
        }
    }

    @Test
    void fallsBackToSecondarySourceWhenPrimaryReturns404() throws Exception {
        byte[] body = "fallback".getBytes(StandardCharsets.US_ASCII);
        HttpServer primary = server(exchange -> {
            exchange.sendResponseHeaders(404, -1);
            exchange.close();
        });
        HttpServer fallback = rootServer(exchange -> {
            exchange.sendResponseHeaders(200, body.length);
            exchange.getResponseBody().write(body);
            exchange.close();
        });
        try {
            IconDownloader downloader = new IconDownloader(properties(
                    "http://127.0.0.1:" + primary.getAddress().getPort(),
                    "http://127.0.0.1:" + fallback.getAddress().getPort()));

            assertThat(downloader.fetch(21003)).containsExactly(body);
            assertThat(downloader.fallbackUrl(21003))
                    .endsWith("?path=ui/icon/021000/021003.tex&format=png");
        } finally {
            primary.stop(0);
            fallback.stop(0);
        }
    }

    @Test
    void reportsMissingWhenBothSourcesReturn404() throws Exception {
        HttpServer primary = server(exchange -> {
            exchange.sendResponseHeaders(404, -1);
            exchange.close();
        });
        HttpServer fallback = rootServer(exchange -> {
            exchange.sendResponseHeaders(404, -1);
            exchange.close();
        });
        try {
            IconDownloader downloader = new IconDownloader(properties(
                    "http://127.0.0.1:" + primary.getAddress().getPort(),
                    "http://127.0.0.1:" + fallback.getAddress().getPort()));

            assertThatThrownBy(() -> downloader.fetch(21003))
                    .isInstanceOf(IconNotFoundException.class);
        } finally {
            primary.stop(0);
            fallback.stop(0);
        }
    }

    private static HttpServer server(com.sun.net.httpserver.HttpHandler handler) throws IOException {
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/i/021000/021003.png", handler);
        server.start();
        return server;
    }

    private static HttpServer rootServer(com.sun.net.httpserver.HttpHandler handler) throws IOException {
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", handler);
        server.start();
        return server;
    }

    private static DataProperties properties(String iconBaseUrl) {
        return properties(iconBaseUrl, "");
    }

    private static DataProperties properties(String iconBaseUrl, String fallbackBaseUrl) {
        return new DataProperties(
                Path.of("data/raw"), Path.of("data/icons"), "7.58",
                "https://universalis.app", "https://example.test/csv",
                iconBaseUrl, fallbackBaseUrl, 2, 0);
    }
}
