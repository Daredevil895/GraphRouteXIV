package com.daredevil.ffxivmarket.catalog.icon;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.jdbc.core.JdbcTemplate;

import com.daredevil.ffxivmarket.config.DataProperties;

class IconImportServiceTest {

    @TempDir
    Path iconDir;

    @Test
    void downloadsMissingIconsAndSkipsExistingNonEmptyOnes() throws Exception {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        when(jdbc.queryForList(anyString(), eq(Integer.class))).thenReturn(List.of(1, 2, 3));
        IconDownloader downloader = mock(IconDownloader.class);
        when(downloader.fetch(1)).thenReturn(new byte[]{1, 2, 3});
        when(downloader.fetch(3)).thenReturn(new byte[]{4, 5, 6});
        Files.write(iconDir.resolve("2.png"), new byte[]{9});
        IconImportService service = service(jdbc, downloader, 0);

        IconImportService.Summary summary = service.run();

        assertThat(summary.total()).isEqualTo(3);
        assertThat(summary.downloaded()).isEqualTo(2);
        assertThat(summary.skipped()).isEqualTo(1);
        assertThat(summary.failed()).isZero();
        assertThat(summary.ok()).isTrue();
        assertThat(Files.readAllBytes(iconDir.resolve("1.png"))).containsExactly(1, 2, 3);
        assertThat(Files.readAllBytes(iconDir.resolve("3.png"))).containsExactly(4, 5, 6);
        assertThat(Files.readAllBytes(iconDir.resolve("2.png"))).containsExactly(9);
        verify(downloader, never()).fetch(2);
        // No temp files are left behind.
        try (var files = Files.list(iconDir)) {
            assertThat(files.map(path -> path.getFileName().toString()))
                    .noneMatch(name -> name.endsWith(".tmp"));
        }
    }

    @Test
    void limitCapsTheNumberOfIcons() throws Exception {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        when(jdbc.queryForList(anyString(), eq(Integer.class))).thenReturn(List.of(10, 20, 30));
        IconDownloader downloader = mock(IconDownloader.class);
        when(downloader.fetch(10)).thenReturn(new byte[]{1});
        when(downloader.fetch(20)).thenReturn(new byte[]{1});
        IconImportService service = service(jdbc, downloader, 2);

        IconImportService.Summary summary = service.run();

        assertThat(summary.total()).isEqualTo(2);
        assertThat(summary.downloaded()).isEqualTo(2);
        verify(downloader, never()).fetch(30);
    }

    @Test
    void failuresAreCountedAndMakeTheRunFail() throws Exception {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        when(jdbc.queryForList(anyString(), eq(Integer.class))).thenReturn(List.of(1, 2));
        IconDownloader downloader = mock(IconDownloader.class);
        when(downloader.fetch(1)).thenThrow(new IOException("boom"));
        when(downloader.fetch(2)).thenReturn(new byte[]{7});
        IconImportService service = service(jdbc, downloader, 0);

        IconImportService.Summary summary = service.run();

        assertThat(summary.downloaded()).isEqualTo(1);
        assertThat(summary.failed()).isEqualTo(1);
        assertThat(summary.ok()).isFalse();
        assertThat(iconDir.resolve("1.png")).doesNotExist();
        assertThat(iconDir.resolve("2.png")).exists();
    }

    @Test
    void missingUpstreamIconsAreNotFailures() throws Exception {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        when(jdbc.queryForList(anyString(), eq(Integer.class))).thenReturn(List.of(1, 2));
        IconDownloader downloader = mock(IconDownloader.class);
        when(downloader.fetch(1)).thenThrow(new IconNotFoundException("HTTP 404"));
        when(downloader.fetch(2)).thenReturn(new byte[]{7});
        IconImportService service = service(jdbc, downloader, 0);

        IconImportService.Summary summary = service.run();

        assertThat(summary.total()).isEqualTo(2);
        assertThat(summary.downloaded()).isEqualTo(1);
        assertThat(summary.missing()).isEqualTo(1);
        assertThat(summary.failed()).isZero();
        assertThat(summary.ok()).isTrue();
        assertThat(iconDir.resolve("1.png")).doesNotExist();
        assertThat(iconDir.resolve("2.png")).exists();
    }

    private IconImportService service(JdbcTemplate jdbc, IconDownloader downloader, int limit) {
        return new IconImportService(jdbc, properties(limit), downloader);
    }

    private DataProperties properties(int limit) {
        return new DataProperties(
                Path.of("data/raw"), iconDir, "7.58",
                "https://universalis.app", "https://example.test/csv",
                "https://xivapi.com", "https://v2.xivapi.com/api/asset", 4, limit);
    }
}
