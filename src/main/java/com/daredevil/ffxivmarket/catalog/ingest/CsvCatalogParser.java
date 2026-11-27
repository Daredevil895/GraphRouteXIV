package com.daredevil.ffxivmarket.catalog.ingest;

import java.io.IOException;
import java.io.Reader;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.apache.commons.csv.CSVFormat;
import org.apache.commons.csv.CSVParser;
import org.apache.commons.csv.CSVRecord;
import org.springframework.stereotype.Component;

@Component
public class CsvCatalogParser {

    private static final CSVFormat FORMAT = CSVFormat.DEFAULT.builder()
            .setHeader()
            .setSkipHeaderRecord(true)
            .get();

    private static final int INGREDIENT_SLOTS = 8;

    public Map<Integer, String> parseIdName(Reader reader) throws IOException {
        Map<Integer, String> result = new LinkedHashMap<>();
        try (CSVParser parser = FORMAT.parse(reader)) {
            for (CSVRecord record : parser) {
                Integer id = intOrNull(record.get("#"));
                String name = record.get("Name");
                if (id != null && name != null && !name.isBlank()) {
                    result.put(id, name.trim());
                }
            }
        }
        return result;
    }

    public Map<Integer, Parsed.NpcName> parseNpcNames(Reader reader) throws IOException {
        Map<Integer, Parsed.NpcName> result = new LinkedHashMap<>();
        try (CSVParser parser = FORMAT.parse(reader)) {
            for (CSVRecord record : parser) {
                Integer id = intOrNull(record.get("#"));
                String name = record.get("Singular");
                if (id == null || name == null || name.isBlank()) {
                    continue;
                }
                result.put(id, new Parsed.NpcName(name.trim(), blankToNull(record.get("Title"))));
            }
        }
        return result;
    }

    public Map<Integer, Integer> parseTerritoryPlaces(Reader reader) throws IOException {
        Map<Integer, Integer> result = new LinkedHashMap<>();
        try (CSVParser parser = FORMAT.parse(reader)) {
            for (CSVRecord record : parser) {
                Integer territoryId = intOrNull(record.get("#"));
                Integer placeId = intOrNull(record.get("PlaceName"));
                if (territoryId != null && placeId != null && placeId > 0) {
                    result.put(territoryId, placeId);
                }
            }
        }
        return result;
    }

    public Map<Integer, Parsed.LevelInfo> parseLevels(Reader reader) throws IOException {
        Map<Integer, Parsed.LevelInfo> result = new LinkedHashMap<>();
        try (CSVParser parser = FORMAT.parse(reader)) {
            for (CSVRecord record : parser) {
                Integer npcId = intOrNull(record.get("Object"));
                if (npcId == null || npcId <= 0) {
                    continue;
                }
                result.putIfAbsent(npcId, new Parsed.LevelInfo(
                        intOrNull(record.get("Map")),
                        intOrNull(record.get("Territory"))));
            }
        }
        return result;
    }

    public Map<Integer, Parsed.RecipeLevel> parseRecipeLevels(Reader reader) throws IOException {
        Map<Integer, Parsed.RecipeLevel> result = new LinkedHashMap<>();
        try (CSVParser parser = FORMAT.parse(reader)) {
            for (CSVRecord record : parser) {
                Integer id = intOrNull(record.get("#"));
                if (id == null) {
                    continue;
                }
                Integer jobLevel = intOrNull(record.get("ClassJobLevel"));
                int stars = intOrZero(record.get("Stars"));
                result.put(id, new Parsed.RecipeLevel(jobLevel, stars));
            }
        }
        return result;
    }

    public List<Parsed.Book> parseBooks(Reader reader) throws IOException {
        List<Parsed.Book> result = new ArrayList<>();
        try (CSVParser parser = FORMAT.parse(reader)) {
            for (CSVRecord record : parser) {
                Integer id = intOrNull(record.get("#"));
                String name = record.get("Name");
                if (id == null || name == null || name.isBlank()) {
                    continue;
                }
                result.add(new Parsed.Book(id, name.trim(), positiveOrNull(record.get("Item"))));
            }
        }
        return result;
    }

    public List<Parsed.Item> parseItems(Reader reader,
                                        Map<Integer, String> uiCategories,
                                        Set<Integer> marketableIds) throws IOException {
        List<Parsed.Item> result = new ArrayList<>();
        try (CSVParser parser = FORMAT.parse(reader)) {
            for (CSVRecord record : parser) {
                Integer id = intOrNull(record.get("#"));
                String name = record.get("Name");
                if (id == null || name == null || name.isBlank()) {
                    continue;
                }
                Integer uiCategoryId = intOrNull(record.get("ItemUICategory"));
                result.add(new Parsed.Item(
                        id,
                        name.trim(),
                        intOrNull(record.get("Icon")),
                        uiCategoryId,
                        uiCategoryId == null ? null : uiCategories.get(uiCategoryId),
                        marketableIds.contains(id),
                        isTrue(record.get("CanBeHq")),
                        isTrue(record.get("IsUntradable")),
                        intOrNull(record.get("StackSize"))));
            }
        }
        return result;
    }

    public List<Parsed.Recipe> parseRecipes(Reader reader,
                                            Map<Integer, Parsed.RecipeLevel> levels,
                                            Map<Integer, String> craftTypes,
                                            Set<Integer> itemIds) throws IOException {
        List<Parsed.Recipe> result = new ArrayList<>();
        try (CSVParser parser = FORMAT.parse(reader)) {
            for (CSVRecord record : parser) {
                Integer id = intOrNull(record.get("#"));
                Integer resultItemId = intOrNull(record.get("ItemResult"));
                if (id == null || resultItemId == null || !itemIds.contains(resultItemId)) {
                    continue;
                }
                Integer craftTypeId = intOrNull(record.get("CraftType"));
                Integer recipeLevelId = intOrNull(record.get("RecipeLevelTable"));
                Parsed.RecipeLevel level = recipeLevelId == null ? null : levels.get(recipeLevelId);

                List<Parsed.Ingredient> ingredients = new ArrayList<>(INGREDIENT_SLOTS);
                for (int slot = 0; slot < INGREDIENT_SLOTS; slot++) {
                    int ingredientId = intOrZero(record.get("Ingredient[" + slot + "]"));
                    int amount = intOrZero(record.get("AmountIngredient[" + slot + "]"));
                    if (ingredientId > 0 && amount > 0 && itemIds.contains(ingredientId)) {
                        ingredients.add(new Parsed.Ingredient(slot, ingredientId, amount));
                    }
                }

                result.add(new Parsed.Recipe(
                        id,
                        resultItemId,
                        Math.max(1, intOrZero(record.get("AmountResult"))),
                        craftTypeId,
                        craftTypeId == null ? null : craftTypes.get(craftTypeId),
                        level == null ? null : level.jobLevel(),
                        level == null ? 0 : level.stars(),
                        intOrZero(record.get("RequiredQuality")),
                        isTrue(record.get("CanHq")),
                        isTrue(record.get("CanQuickSynth")),
                        isTrue(record.get("IsExpert")),
                        isTrue(record.get("IsSpecializationRequired")),
                        positiveOrNull(record.get("SecretRecipeBook")),
                        positiveOrNull(record.get("StatusRequired")),
                        positiveOrNull(record.get("ItemRequired")),
                        positiveOrNull(record.get("PatchNumber")),
                        List.copyOf(ingredients)));
            }
        }
        return result;
    }

    private static Integer intOrNull(String value) {
        if (value == null || value.isBlank()) {
            return null;
        }
        try {
            return Integer.parseInt(value.trim());
        } catch (NumberFormatException exception) {
            return null;
        }
    }

    private static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }

    private static int intOrZero(String value) {
        Integer parsed = intOrNull(value);
        return parsed == null ? 0 : parsed;
    }

    private static Integer positiveOrNull(String value) {
        Integer parsed = intOrNull(value);
        return parsed == null || parsed <= 0 ? null : parsed;
    }

    private static boolean isTrue(String value) {
        return value != null && ("true".equalsIgnoreCase(value.trim()) || "1".equals(value.trim()));
    }
}
