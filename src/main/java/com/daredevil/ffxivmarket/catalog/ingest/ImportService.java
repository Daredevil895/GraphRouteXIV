package com.daredevil.ffxivmarket.catalog.ingest;

import java.io.BufferedReader;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import com.daredevil.ffxivmarket.config.DataProperties;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@Service
public class ImportService {

    private static final Logger log = LoggerFactory.getLogger(ImportService.class);

    private final DataProperties properties;
    private final RawDataDownloader downloader;
    private final CsvCatalogParser csv;
    private final ShopParser shopParser;
    private final CatalogWriter writer;
    private final ObjectMapper mapper;

    public ImportService(DataProperties properties,
                         RawDataDownloader downloader,
                         CsvCatalogParser csv,
                         ShopParser shopParser,
                         CatalogWriter writer,
                         ObjectMapper mapper) {
        this.properties = properties;
        this.downloader = downloader;
        this.csv = csv;
        this.shopParser = shopParser;
        this.writer = writer;
        this.mapper = mapper;
    }

    public ImportSummary run() throws Exception {
        Instant startedAt = Instant.now();
        downloader.ensureAll();

        log.info("parsing reference data");
        Set<Integer> marketable = readMarketable(downloader.path("marketable.json"));
        Map<Integer, String> uiCategories = csv.parseIdName(reader("ItemUICategory.csv"));
        Map<Integer, String> craftTypes = csv.parseIdName(reader("CraftType.csv"));
        Map<Integer, Parsed.RecipeLevel> levels = csv.parseRecipeLevels(reader("RecipeLevelTable.csv"));
        List<Parsed.Book> books = csv.parseBooks(reader("SecretRecipeBook.csv"));
        List<Parsed.Item> items = csv.parseItems(reader("Item.csv"), uiCategories, marketable);
        Set<Integer> itemIds = items.stream().map(Parsed.Item::id).collect(Collectors.toSet());
        List<Parsed.Recipe> recipes = csv.parseRecipes(reader("Recipe.csv"), levels, craftTypes, itemIds);

        log.info("parsed items={}, recipes={}, marketable={}", items.size(), recipes.size(), marketable.size());

        JsonNode shops = mapper.readTree(downloader.path("shops.json").toFile());
        Map<Integer, Long> vendors = shopParser.cheapestGilOffers(shops);
        vendors.keySet().retainAll(itemIds);

        int ingredientCount = recipes.stream().mapToInt(recipe -> recipe.ingredients().size()).sum();
        writer.replaceCatalog(items, recipes, books, vendors, itemIds, startedAt, properties.patch());

        long durationMillis = Duration.between(startedAt, Instant.now()).toMillis();
        ImportSummary summary = new ImportSummary(
                items.size(),
                recipes.size(),
                ingredientCount,
                books.size(),
                vendors.size(),
                durationMillis);
        log.info("import summary: {}", summary);
        return summary;
    }

    private BufferedReader reader(String name) throws IOException {
        return Files.newBufferedReader(downloader.path(name), StandardCharsets.UTF_8);
    }

    private Set<Integer> readMarketable(Path path) throws IOException {
        JsonNode root = mapper.readTree(path.toFile());
        if (!root.isArray()) {
            throw new IOException("marketable.json is not a JSON array");
        }
        Set<Integer> ids = new HashSet<>(root.size());
        for (JsonNode node : root) {
            ids.add(node.asInt());
        }
        return ids;
    }

    public record ImportSummary(
            int items,
            int recipes,
            int ingredients,
            int books,
            int vendors,
            long durationMillis
    ) {
    }
}
