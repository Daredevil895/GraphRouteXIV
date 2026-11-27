package com.daredevil.ffxivmarket.plan;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

public final class CraftStrategyResolver {

    private CraftStrategyResolver() {
    }

    public record Result(
            Set<Integer> allowedRecipeIds,
            Set<Integer> craftOnly,
            List<UnavailableItem> unavailable,
            boolean canCraftFallback
    ) {
    }

    public static Result resolve(
            CraftStrategy strategy,
            Set<Integer> targets,
            List<PlanModels.RecipeDef> recipes,
            Map<Integer, List<PlanModels.RecipeDef>> recipesByResult,
            Set<Integer> buyOnly,
            Set<Integer> craftOnlyLocks,
            Set<Integer> purchasableItems,
            Map<Integer, String> itemNames,
            boolean allowFallback) {

        Set<Integer> craftOnly = new HashSet<>(craftOnlyLocks);
        Set<Integer> purchasable = new HashSet<>(purchasableItems);
        purchasable.removeAll(craftOnly);

        Set<Integer> allowed = new HashSet<>();
        for (PlanModels.RecipeDef recipe : recipes) {
            if (!buyOnly.contains(recipe.resultItemId())) {
                allowed.add(recipe.id());
            }
        }

        if (strategy == CraftStrategy.TARGET_ONLY) {
            Set<Integer> targetRecipeIds = recipes.stream()
                    .filter(recipe -> targets.contains(recipe.resultItemId()))
                    .map(PlanModels.RecipeDef::id)
                    .collect(Collectors.toSet());
            allowed.retainAll(targetRecipeIds);
            for (Integer target : targets) {
                if (recipesByResult.containsKey(target) && !buyOnly.contains(target)) {
                    craftOnly.add(target);
                }
            }
            purchasable.removeAll(craftOnly);
        }

        if (strategy == CraftStrategy.FULL_TREE) {
            craftOnly.addAll(recipesByResult.keySet());
            craftOnly.removeAll(buyOnly);
            purchasable.removeAll(craftOnly);
        }

        if (strategy == CraftStrategy.TARGET_ONLY && allowFallback) {
            boolean changed = true;
            while (changed) {
                changed = false;
                Set<Integer> crafted = craftedResults(allowed, recipes);
                for (UnavailableItem missing : findMissing(
                        targets, allowed, recipes, purchasable, crafted, itemNames)) {
                    List<PlanModels.RecipeDef> candidates = recipesByResult.get(missing.itemId());
                    if (candidates == null || buyOnly.contains(missing.itemId())) {
                        continue;
                    }
                    for (PlanModels.RecipeDef candidate : candidates) {
                        changed |= allowed.add(candidate.id());
                    }
                }
            }
        }

        if (strategy == CraftStrategy.AUTO) {
            return new Result(Set.copyOf(allowed), Set.copyOf(craftOnly), List.of(), false);
        }

        Set<Integer> crafted = strategy == CraftStrategy.FULL_TREE
                ? recipesByResult.keySet().stream()
                        .filter(itemId -> !buyOnly.contains(itemId))
                        .collect(Collectors.toSet())
                : craftedResults(allowed, recipes);

        List<UnavailableItem> missing = findMissing(
                targets, allowed, recipes, purchasable, crafted, itemNames);
        boolean canFallback = missing.stream()
                .anyMatch(item -> !buyOnly.contains(item.itemId())
                        && recipesByResult.containsKey(item.itemId()));

        return new Result(
                Set.copyOf(allowed),
                Set.copyOf(craftOnly),
                List.copyOf(missing),
                canFallback);
    }

    private static Set<Integer> craftedResults(Set<Integer> allowed, List<PlanModels.RecipeDef> recipes) {
        return recipes.stream()
                .filter(recipe -> allowed.contains(recipe.id()))
                .map(PlanModels.RecipeDef::resultItemId)
                .collect(Collectors.toSet());
    }

    private static List<UnavailableItem> findMissing(
            Set<Integer> targets,
            Set<Integer> allowed,
            List<PlanModels.RecipeDef> recipes,
            Set<Integer> purchasable,
            Set<Integer> crafted,
            Map<Integer, String> itemNames) {

        Set<Integer> required = new LinkedHashSet<>(targets);
        for (PlanModels.RecipeDef recipe : recipes) {
            if (!allowed.contains(recipe.id())) {
                continue;
            }
            for (PlanModels.IngredientDef ingredient : recipe.ingredients()) {
                required.add(ingredient.itemId());
            }
        }

        Map<Integer, UnavailableItem> missing = new LinkedHashMap<>();
        for (Integer itemId : required) {
            if (!purchasable.contains(itemId) && !crafted.contains(itemId)) {
                missing.putIfAbsent(itemId, new UnavailableItem(
                        itemId,
                        itemNames.getOrDefault(itemId, "Item " + itemId),
                        "NO_MARKET_OR_VENDOR"));
            }
        }
        return new ArrayList<>(missing.values());
    }
}
