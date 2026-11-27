package com.daredevil.ffxivmarket.catalog;

import static java.util.stream.Collectors.toMap;
import static java.util.stream.Collectors.toSet;

import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.daredevil.ffxivmarket.catalog.entity.DataCenterEntity;
import com.daredevil.ffxivmarket.catalog.entity.ItemEntity;
import com.daredevil.ffxivmarket.catalog.entity.RecipeBookEntity;
import com.daredevil.ffxivmarket.catalog.entity.RecipeEntity;
import com.daredevil.ffxivmarket.catalog.entity.RecipeIngredientEntity;
import com.daredevil.ffxivmarket.catalog.model.Rows;
import com.daredevil.ffxivmarket.catalog.repo.DataCenterRepository;
import com.daredevil.ffxivmarket.catalog.repo.ImportRunRepository;
import com.daredevil.ffxivmarket.catalog.repo.ItemRepository;
import com.daredevil.ffxivmarket.catalog.repo.RecipeBookRepository;
import com.daredevil.ffxivmarket.catalog.repo.RecipeIngredientRepository;
import com.daredevil.ffxivmarket.catalog.repo.RecipeRepository;
import com.daredevil.ffxivmarket.catalog.repo.WorldRepository;

@Service
@Transactional(readOnly = true)
public class CatalogService {

    private final ItemRepository items;
    private final RecipeRepository recipes;
    private final RecipeIngredientRepository ingredients;
    private final RecipeBookRepository books;
    private final WorldRepository worlds;
    private final DataCenterRepository dataCenters;
    private final ImportRunRepository importRuns;

    public CatalogService(ItemRepository items,
                          RecipeRepository recipes,
                          RecipeIngredientRepository ingredients,
                          RecipeBookRepository books,
                          WorldRepository worlds,
                          DataCenterRepository dataCenters,
                          ImportRunRepository importRuns) {
        this.items = items;
        this.recipes = recipes;
        this.ingredients = ingredients;
        this.books = books;
        this.worlds = worlds;
        this.dataCenters = dataCenters;
        this.importRuns = importRuns;
    }

    public List<Rows.Item> searchItems(String query, int limit) {
        String escaped = escapeLike(query);
        return items.search("%" + escaped + "%", escaped + "%", query, limit).stream()
                .map(CatalogService::toItem)
                .toList();
    }

    /**
     * SEC-14: {@code %}, {@code _} and {@code \} from the user must be literal characters,
     * not ILIKE wildcards. The repository adds {@code ESCAPE '\'} to every ILIKE.
     */
    static String escapeLike(String value) {
        return value.replace("\\", "\\\\")
                .replace("%", "\\%")
                .replace("_", "\\_");
    }

    public Optional<Rows.Item> findItem(int id) {
        return items.findById(id).map(CatalogService::toItem);
    }

    public List<Rows.Recipe> findRecipes(int resultItemId) {
        List<RecipeEntity> found = recipes.findByResultItemIdOrderByJobLevelAscIdAsc(resultItemId);
        Set<Integer> bookIds = found.stream()
                .map(RecipeEntity::getSecretRecipeBookId)
                .filter(Objects::nonNull)
                .collect(toSet());
        Map<Integer, String> bookNames = bookIds.isEmpty()
                ? Map.of()
                : books.findAllById(bookIds).stream()
                .collect(toMap(RecipeBookEntity::getId, RecipeBookEntity::getName));

        return found.stream()
                .map(recipe -> new Rows.Recipe(
                        recipe.getId(),
                        recipe.getResultItemId(),
                        recipe.getYieldAmount(),
                        recipe.getCraftTypeName(),
                        recipe.getJobLevel(),
                        recipe.getStars(),
                        recipe.isCanHq(),
                        recipe.isExpert(),
                        recipe.isSpecializationRequired(),
                        recipe.getSecretRecipeBookId(),
                        recipe.getSecretRecipeBookId() == null ? null : bookNames.get(recipe.getSecretRecipeBookId()),
                        recipe.getStatusRequired(),
                        recipe.getItemRequired()))
                .toList();
    }

    public List<Rows.Ingredient> findIngredients(int recipeId) {
        List<RecipeIngredientEntity> found = ingredients.findByRecipeIdOrderBySlot(recipeId);
        Set<Integer> itemIds = found.stream()
                .map(RecipeIngredientEntity::getItemId)
                .filter(Objects::nonNull)
                .collect(toSet());
        Map<Integer, String> names = itemIds.isEmpty()
                ? Map.of()
                : items.findAllById(itemIds).stream()
                .collect(toMap(ItemEntity::getId, ItemEntity::getName));

        return found.stream()
                .map(ingredient -> new Rows.Ingredient(
                        ingredient.getItemId(),
                        names.get(ingredient.getItemId()),
                        ingredient.getAmount(),
                        ingredient.getSlot()))
                .toList();
    }

    public List<Rows.World> findWorlds() {
        Map<String, DataCenterEntity> dataCenterById = dataCenters.findAll().stream()
                .collect(toMap(DataCenterEntity::getId, dataCenter -> dataCenter));

        return worlds.findAll().stream()
                .map(world -> {
                    DataCenterEntity dataCenter = dataCenterById.get(world.getDataCenterId());
                    return new Rows.World(
                            world.getId(),
                            world.getName(),
                            world.getDataCenterId(),
                            dataCenter == null ? null : dataCenter.getName(),
                            dataCenter == null ? null : dataCenter.getPhysicalDc(),
                            dataCenter == null ? null : dataCenter.getRegion());
                })
                .sorted(Comparator
                        .comparing(Rows.World::region, Comparator.nullsLast(Comparator.naturalOrder()))
                        .thenComparing(Rows.World::dataCenterName, Comparator.nullsLast(Comparator.naturalOrder()))
                        .thenComparing(Rows.World::name))
                .toList();
    }

    public Optional<Rows.ImportRun> latestImport() {
        return importRuns.findFirstByStatusOrderByIdDesc("OK")
                .map(run -> new Rows.ImportRun(
                        run.getPatch(),
                        run.getFinishedAt(),
                        run.getItems(),
                        run.getRecipes(),
                        run.getStatus()));
    }

    private static Rows.Item toItem(ItemEntity item) {
        return new Rows.Item(
                item.getId(),
                item.getName(),
                item.getIconId(),
                item.getUiCategoryId(),
                item.getUiCategoryName(),
                item.isMarketable(),
                item.isCanBeHq(),
                item.isUntradable(),
                item.getStackSize());
    }
}
