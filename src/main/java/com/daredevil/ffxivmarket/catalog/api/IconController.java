package com.daredevil.ffxivmarket.catalog.api;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;

import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.daredevil.ffxivmarket.common.BadRequestException;
import com.daredevil.ffxivmarket.common.NotFoundException;
import com.daredevil.ffxivmarket.config.DataProperties;

/**
 * Round 5: item icons are fetched ahead of time into {@code data/icons} and served from
 * the application itself. This keeps the API origin-independent (no XIVAPI in the browser)
 * and lets the response be cached forever, because icon ids are immutable.
 *
 * <p>Both {@code /api/v1/icons/21003.png} and {@code /api/v1/icons/21003} are accepted.
 * A missing file is a {@code 404 application/problem+json} (the standard API error shape).
 */
@RestController
@RequestMapping("/api/v1/icons")
public class IconController {

    static final int MAX_ICON_ID = 2_000_000;
    static final String IMMUTABLE_CACHE =
            "public, max-age=31536000, immutable";

    private final Path iconDir;

    public IconController(DataProperties properties) {
        this.iconDir = (properties.iconDir() == null
                ? Path.of("data", "icons")
                : properties.iconDir()).toAbsolutePath().normalize();
    }

    @GetMapping({"/{iconId}.png", "/{iconId}"})
    public ResponseEntity<Resource> icon(
            @PathVariable String iconId,
            @RequestHeader(value = HttpHeaders.IF_NONE_MATCH, required = false) String ifNoneMatch)
            throws IOException {
        int id = parseIconId(iconId);

        Path base = iconDir;
        Path file = base.resolve(id + ".png").normalize();
        // Defence in depth: the id is an int, but the resolved path must stay inside the
        // configured icon directory before it is served.
        if (!file.startsWith(base)) {
            throw new BadRequestException("Invalid icon ID: " + iconId);
        }
        if (!Files.isRegularFile(file) || Files.size(file) == 0) {
            throw new NotFoundException("Icon " + id + " not found");
        }

        long size = Files.size(file);
        String etag = "\"" + Long.toHexString(Files.getLastModifiedTime(file).toMillis())
                + "-" + Long.toHexString(size) + "\"";

        if (matches(ifNoneMatch, etag)) {
            return ResponseEntity.status(HttpStatus.NOT_MODIFIED)
                    .header(HttpHeaders.ETAG, etag)
                    .header(HttpHeaders.CACHE_CONTROL, IMMUTABLE_CACHE)
                    .build();
        }

        return ResponseEntity.ok()
                .contentType(MediaType.IMAGE_PNG)
                .contentLength(size)
                .header(HttpHeaders.CACHE_CONTROL, IMMUTABLE_CACHE)
                .header(HttpHeaders.ETAG, etag)
                .body(new FileSystemResource(file));
    }

    static int parseIconId(String raw) {
        String value = raw == null ? "" : raw.trim();
        if (value.endsWith(".png")) {
            value = value.substring(0, value.length() - ".png".length());
        }
        int id;
        try {
            id = Integer.parseInt(value);
        } catch (NumberFormatException exception) {
            throw new BadRequestException("Invalid icon ID: " + raw);
        }
        if (id <= 0 || id > MAX_ICON_ID) {
            throw new BadRequestException(
                    "Invalid icon ID: " + id + " (must be between 1 and " + MAX_ICON_ID + ")");
        }
        return id;
    }

    private static boolean matches(String ifNoneMatch, String etag) {
        if (ifNoneMatch == null || ifNoneMatch.isBlank()) {
            return false;
        }
        for (String candidate : ifNoneMatch.split(",")) {
            String trimmed = candidate.trim();
            if ("*".equals(trimmed) || etag.equals(trimmed) || ("W/" + etag).equals(trimmed)) {
                return true;
            }
        }
        return false;
    }
}
