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

    static final int MIN_ITEMS = 10_000;
    static final int MIN_RECIPES = 1_000;
    static final int MIN_MARKETABLE = 1_000;

    private final DataProperties properties;
    private final RawDataDownloader downloader;
    private final CsvCatalogParser csv;
    private final ShopParser shopParser;
    private final NpcPositionParser npcPositions;
    private final CatalogWriter writer;
    private final ObjectMapper mapper;

    public ImportService(DataProperties properties,
                         RawDataDownloader downloader,
                         CsvCatalogParser csv,
                         ShopParser shopParser,
                         NpcPositionParser npcPositions,
                         CatalogWriter writer,
                         ObjectMapper mapper) {
        this.properties = properties;
        this.downloader = downloader;
        this.csv = csv;
        this.shopParser = shopParser;
        this.npcPositions = npcPositions;
        this.writer = writer;
        this.mapper = mapper;
    }

    public ImportSummary run() throws Exception {
        Instant startedAt = Instant.now();
        downloader.ensureAll(true);

        log.info("parsing reference data");
        Set<Integer> marketable = readMarketable(downloader.path("marketable.json"));
        Map<Integer, String> uiCategories = csv.parseIdName(reader("ItemUICategory.csv"));
        Map<Integer, String> craftTypes = csv.parseIdName(reader("CraftType.csv"));
        Map<Integer, String> placeNames = csv.parseIdName(reader("PlaceName.csv"));
        Map<Integer, Parsed.NpcName> npcNames = csv.parseNpcNames(reader("ENpcResident.csv"));
        Map<Integer, NpcPosition> positions = npcPositions.parse(downloader.path("npcs.json"));
        Map<Integer, Parsed.Npc> npcs = buildNpcs(npcNames, positions, placeNames);
        Map<Integer, Parsed.RecipeLevel> levelsTable = csv.parseRecipeLevels(reader("RecipeLevelTable.csv"));
        List<Parsed.Book> books = csv.parseBooks(reader("SecretRecipeBook.csv"));
        List<Parsed.Item> items = csv.parseItems(reader("Item.csv"), uiCategories, marketable);
        Set<Integer> itemIds = items.stream().map(Parsed.Item::id).collect(Collectors.toSet());
        List<Parsed.Recipe> recipes = csv.parseRecipes(reader("Recipe.csv"), levelsTable, craftTypes, itemIds);

        log.info("parsed items={}, recipes={}, marketable={}", items.size(), recipes.size(), marketable.size());
        validateCounts(items.size(), recipes.size(), marketable.size());

        JsonNode shops = mapper.readTree(downloader.path("shops.json").toFile());
        List<Parsed.VendorOffer> vendorOffers = shopParser.gilOffers(shops, npcs).stream()
                .filter(offer -> itemIds.contains(offer.itemId()))
                .toList();
        Set<Integer> usedNpcIds = vendorOffers.stream()
                .map(Parsed.VendorOffer::npcId)
                .collect(Collectors.toSet());
        List<Parsed.Npc> usedNpcs = npcs.values().stream()
                .filter(npc -> usedNpcIds.contains(npc.id()))
                .toList();

        int ingredientCount = recipes.stream().mapToInt(recipe -> recipe.ingredients().size()).sum();
        writer.replaceCatalog(
                items,
                recipes,
                books,
                usedNpcs,
                vendorOffers,
                itemIds,
                startedAt,
                properties.patch());

        long durationMillis = Duration.between(startedAt, Instant.now()).toMillis();
        ImportSummary summary = new ImportSummary(
                items.size(),
                recipes.size(),
                ingredientCount,
                books.size(),
                usedNpcs.size(),
                vendorOffers.size(),
                durationMillis);
        log.info("import summary: {}", summary);
        return summary;
    }

    static void validateCounts(int items, int recipes, int marketable) {
        if (items < MIN_ITEMS || recipes < MIN_RECIPES || marketable < MIN_MARKETABLE) {
            throw new IllegalStateException(
                    "refusing to replace catalogue with suspiciously small parsed data: items=" + items
                            + " (min " + MIN_ITEMS + "), recipes=" + recipes + " (min " + MIN_RECIPES
                            + "), marketable=" + marketable + " (min " + MIN_MARKETABLE + ")");
        }
    }

    private static Map<Integer, Parsed.Npc> buildNpcs(
            Map<Integer, Parsed.NpcName> names,
            Map<Integer, NpcPosition> positions,
            Map<Integer, String> placeNames) {
        Map<Integer, Parsed.Npc> result = new java.util.HashMap<>();
        for (Map.Entry<Integer, Parsed.NpcName> entry : names.entrySet()) {
            int npcId = entry.getKey();
            NpcPosition position = positions.get(npcId);
            int zoneId = position == null ? 0 : position.zoneId();
            String zoneName = zoneId == 0 ? null : placeNames.get(zoneId);
            result.put(npcId, new Parsed.Npc(
                    npcId,
                    entry.getValue().name(),
                    entry.getValue().title(),
                    zoneId,
                    zoneName,
                    position == null ? null : position.mapId(),
                    position == null ? null : position.x(),
                    position == null ? null : position.y()));
        }
        return result;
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
            int npcs,
            int vendors,
            long durationMillis
    ) {
    }
}
