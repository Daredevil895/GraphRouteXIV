package com.daredevil.ffxivmarket.catalog.api;

import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.nio.file.Files;
import java.nio.file.Path;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import com.daredevil.ffxivmarket.common.ApiExceptionHandler;
import com.daredevil.ffxivmarket.common.BadRequestException;
import com.daredevil.ffxivmarket.config.DataProperties;

class IconControllerTest {

    @TempDir
    Path iconDir;

    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        DataProperties properties = new DataProperties(
                Path.of("data/raw"), iconDir, "7.58",
                "https://universalis.app", "https://example.test/csv",
                "https://xivapi.com", "https://v2.xivapi.com/api/asset", 8, 0);
        mockMvc = MockMvcBuilders.standaloneSetup(new IconController(properties))
                .setControllerAdvice(new ApiExceptionHandler())
                .build();
    }

    @Test
    void servesExistingIconWithImmutableCaching() throws Exception {
        Files.write(iconDir.resolve("21003.png"), png());

        mockMvc.perform(get("/api/v1/icons/21003.png"))
                .andExpect(status().isOk())
                .andExpect(content().contentType("image/png"))
                .andExpect(header().string("Cache-Control", "public, max-age=31536000, immutable"))
                .andExpect(header().exists("ETag"))
                .andExpect(content().bytes(png()));
    }

    @Test
    void acceptsPathWithoutPngSuffix() throws Exception {
        Files.write(iconDir.resolve("21003.png"), png());

        mockMvc.perform(get("/api/v1/icons/21003"))
                .andExpect(status().isOk())
                .andExpect(content().contentType("image/png"));
    }

    @Test
    void returns304WhenEtagMatches() throws Exception {
        Files.write(iconDir.resolve("21003.png"), png());

        String etag = mockMvc.perform(get("/api/v1/icons/21003.png"))
                .andReturn().getResponse().getHeader("ETag");

        mockMvc.perform(get("/api/v1/icons/21003.png").header("If-None-Match", etag))
                .andExpect(status().isNotModified())
                .andExpect(header().string("ETag", etag))
                .andExpect(header().string("Cache-Control", "public, max-age=31536000, immutable"));
    }

    @Test
    void missingIconIsProblemJson404() throws Exception {
        mockMvc.perform(get("/api/v1/icons/424242.png"))
                .andExpect(status().isNotFound())
                .andExpect(content().contentTypeCompatibleWith("application/problem+json"))
                .andExpect(jsonPath("$.code").value("not_found"));
    }

    @Test
    void emptyFileIsTreatedAsMissing() throws Exception {
        Files.write(iconDir.resolve("21003.png"), new byte[0]);

        mockMvc.perform(get("/api/v1/icons/21003.png"))
                .andExpect(status().isNotFound());
    }

    @Test
    void outOfRangeIdsAreBadRequest() throws Exception {
        mockMvc.perform(get("/api/v1/icons/0.png"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("bad_request"));

        mockMvc.perform(get("/api/v1/icons/2000001.png"))
                .andExpect(status().isBadRequest());
    }

    @Test
    void nonNumericIdIsBadRequest() {
        assertThatThrownBy(() -> IconController.parseIconId("oops"))
                .isInstanceOf(BadRequestException.class);
    }

    private static byte[] png() {
        return new byte[]{(byte) 0x89, 'P', 'N', 'G', 1, 2, 3, 4};
    }
}
