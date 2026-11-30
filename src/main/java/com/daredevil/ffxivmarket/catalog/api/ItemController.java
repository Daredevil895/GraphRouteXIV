package com.daredevil.ffxivmarket.catalog.api;

import java.util.List;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.daredevil.ffxivmarket.catalog.CatalogService;
import com.daredevil.ffxivmarket.catalog.api.dto.Dtos;
import com.daredevil.ffxivmarket.common.BadRequestException;
import com.daredevil.ffxivmarket.common.NotFoundException;

@RestController
@RequestMapping("/api/v1/items")
public class ItemController {

    private final CatalogService catalog;

    public ItemController(CatalogService catalog) {
        this.catalog = catalog;
    }

    @GetMapping
    public List<Dtos.ItemSummary> search(
            @RequestParam(defaultValue = "") String q,
            @RequestParam(defaultValue = "20") int limit) {
        String query = q == null ? "" : q.trim();
        if (query.length() < 2) {
            throw new BadRequestException("Query parameter 'q' must contain at least 2 characters");
        }
        if (query.length() > 128) {
            throw new BadRequestException("Query parameter 'q' must contain at most 128 characters");
        }
        if (limit < 1 || limit > 100) {
            throw new BadRequestException("limit must be between 1 and 100");
        }
        return catalog.searchItems(query, limit).stream()
                .map(item -> new Dtos.ItemSummary(
                        item.id(),
                        item.name(),
                        item.iconId(),
                        IconUrls.of(item.iconId()),
                        item.marketable(),
                        item.canBeHq()))
                .toList();
    }

    @GetMapping("/{id}")
    public Dtos.ItemDetails details(@PathVariable int id) {
        var item = catalog.findItem(id)
                .orElseThrow(() -> new NotFoundException("Item " + id + " not found"));

        List<Dtos.RecipeView> recipes = catalog.findRecipes(id).stream()
                .map(recipe -> new Dtos.RecipeView(
                        recipe.id(),
                        recipe.craftType(),
                        recipe.jobLevel(),
                        recipe.stars(),
                        recipe.yield(),
                        recipe.canHq(),
                        recipe.expert(),
                        recipe.specializationRequired(),
                        recipe.bookId(),
                        recipe.bookName(),
                        recipe.statusRequired(),
                        recipe.itemRequired(),
                        catalog.findIngredients(recipe.id()).stream()
                                .map(ingredient -> new Dtos.IngredientView(
                                        ingredient.itemId(),
                                        ingredient.name(),
                                        ingredient.amount()))
                                .toList()))
                .toList();

        return new Dtos.ItemDetails(
                item.id(),
                item.name(),
                item.iconId(),
                IconUrls.of(item.iconId()),
                item.marketable(),
                item.canBeHq(),
                item.untradable(),
                recipes);
    }
}
