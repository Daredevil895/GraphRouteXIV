package com.daredevil.ffxivmarket.plan;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.daredevil.ffxivmarket.catalog.repo.RecipeIngredientRepository;
import com.daredevil.ffxivmarket.catalog.repo.RecipeRepository;
import com.daredevil.ffxivmarket.common.BadRequestException;
import com.daredevil.ffxivmarket.config.PlannerProperties;

@Service
public class RecipeGraphService {

    private final RecipeRepository recipes;
    private final RecipeIngredientRepository ingredients;
    private final int maxRecipeItems;

    public RecipeGraphService(RecipeRepository recipes,
                              RecipeIngredientRepository ingredients,
                              PlannerProperties plannerProperties) {
        this.recipes = recipes;
        this.ingredients = ingredients;
        this.maxRecipeItems = plannerProperties.maxRecipeItems();
    }

    @Transactional(readOnly = true)
    public PlanModels.RecipeGraph build(Map<Integer, Integer> targets, Set<Integer> buyOnly) {
        Set<Integer> visited = new HashSet<>();
        Deque<Integer> queue = new ArrayDeque<>(targets.keySet());
        Map<Integer, List<PlanModels.RecipeDef>> byResult = new HashMap<>();
        List<PlanModels.RecipeDef> allRecipes = new ArrayList<>();

        while (!queue.isEmpty()) {
            int itemId = queue.poll();
            if (!visited.add(itemId)) {
                continue;
            }
            if (visited.size() > maxRecipeItems) {
                throw new BadRequestException("Recipe tree is too large (more than " + maxRecipeItems + " items)");
            }
            if (buyOnly.contains(itemId)) {
                continue;
            }

            for (var recipe : recipes.findByResultItemIdOrderByJobLevelAscIdAsc(itemId)) {
                List<PlanModels.IngredientDef> recipeIngredients =
                        ingredients.findByRecipeIdOrderBySlot(recipe.getId()).stream()
                                .map(ingredient -> new PlanModels.IngredientDef(
                                        ingredient.getItemId(),
                                        ingredient.getAmount()))
                                .toList();
                PlanModels.RecipeDef definition = new PlanModels.RecipeDef(
                        recipe.getId(),
                        recipe.getResultItemId(),
                        recipe.getYieldAmount(),
                        recipe.isCanHq(),
                        recipeIngredients);
                byResult.computeIfAbsent(itemId, key -> new ArrayList<>()).add(definition);
                allRecipes.add(definition);
                for (PlanModels.IngredientDef ingredient : recipeIngredients) {
                    if (!visited.contains(ingredient.itemId())) {
                        queue.add(ingredient.itemId());
                    }
                }
            }
        }

        return new PlanModels.RecipeGraph(
                Set.copyOf(visited),
                Map.copyOf(byResult),
                List.copyOf(allRecipes),
                Map.copyOf(targets));
    }
}
