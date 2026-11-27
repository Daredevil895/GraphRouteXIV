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
            Map<Sku, Integer> demand,
            List<PlanModels.RecipeDef> recipes,
            Map<Integer, List<PlanModels.RecipeDef>> recipesByResult,
            Set<Integer> buyOnly,
            Set<Integer> craftOnlyLocks,
            Set<Sku> purchasableSkus,
            Map<Integer, Boolean> ingredientQuality,
            Map<Integer, String> itemNames,
            boolean allowFallback) {

        Set<Integer> targetItems = demand.keySet().stream()
                .map(Sku::itemId)
                .collect(Collectors.toSet());
        Set<Integer> craftOnly = new HashSet<>(craftOnlyLocks);
        Set<Sku> purchasable = new HashSet<>(purchasableSkus);
        purchasable.removeIf(sku -> craftOnly.contains(sku.itemId()));

        Set<Integer> allowed = recipes.stream()
                .filter(recipe -> !buyOnly.contains(recipe.resultItemId()))
                .map(PlanModels.RecipeDef::id)
                .collect(Collectors.toSet());

        if (strategy == CraftStrategy.TARGET_ONLY) {
            Set<Integer> targetRecipeIds = recipes.stream()
                    .filter(recipe -> targetItems.contains(recipe.resultItemId()))
                    .map(PlanModels.RecipeDef::id)
                    .collect(Collectors.toSet());
            allowed.retainAll(targetRecipeIds);
            for (Integer target : targetItems) {
                if (recipesByResult.containsKey(target) && !buyOnly.contains(target)) {
                    craftOnly.add(target);
                }
            }
            purchasable.removeIf(sku -> craftOnly.contains(sku.itemId()));
        }

        if (strategy == CraftStrategy.FULL_TREE) {
            craftOnly.addAll(recipesByResult.keySet());
            craftOnly.removeAll(buyOnly);
            purchasable.removeIf(sku -> craftOnly.contains(sku.itemId()));
        }

        if (strategy == CraftStrategy.TARGET_ONLY && allowFallback) {
            boolean changed = true;
            while (changed) {
                changed = false;
                Set<Sku> crafted = craftedSkus(allowed, recipes, Set.of());
                for (UnavailableItem missing : findMissing(
                        demand, allowed, recipes, purchasable, crafted, ingredientQuality, itemNames)) {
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
            Set<Sku> crafted = craftedSkus(allowed, recipes, Set.of());
            List<UnavailableItem> missing = findMissing(
                    demand, allowed, recipes, purchasable, crafted, ingredientQuality, itemNames);
            return new Result(Set.copyOf(allowed), Set.copyOf(craftOnly), List.copyOf(missing), false);
        }

        Set<Sku> crafted = strategy == CraftStrategy.FULL_TREE
                ? craftedSkus(Set.copyOf(recipes.stream().map(PlanModels.RecipeDef::id).toList()),
                        recipes, buyOnly)
                : craftedSkus(allowed, recipes, Set.of());

        List<UnavailableItem> missing = findMissing(
                demand, allowed, recipes, purchasable, crafted, ingredientQuality, itemNames);
        boolean canFallback = missing.stream()
                .anyMatch(item -> !buyOnly.contains(item.itemId())
                        && recipesByResult.containsKey(item.itemId()));

        return new Result(
                Set.copyOf(allowed),
                Set.copyOf(craftOnly),
                List.copyOf(missing),
                canFallback);
    }

    private static Set<Sku> craftedSkus(Set<Integer> allowed,
                                        List<PlanModels.RecipeDef> recipes,
                                        Set<Integer> excludedResults) {
        Set<Sku> crafted = new HashSet<>();
        for (PlanModels.RecipeDef recipe : recipes) {
            if (!allowed.contains(recipe.id()) || excludedResults.contains(recipe.resultItemId())) {
                continue;
            }
            crafted.add(Sku.nq(recipe.resultItemId()));
            crafted.add(Sku.of(recipe.resultItemId(), true));
        }
        return crafted;
    }

    private static List<UnavailableItem> findMissing(
            Map<Sku, Integer> demand,
            Set<Integer> allowed,
            List<PlanModels.RecipeDef> recipes,
            Set<Sku> purchasable,
            Set<Sku> crafted,
            Map<Integer, Boolean> ingredientQuality,
            Map<Integer, String> itemNames) {

        Set<Sku> required = new LinkedHashSet<>(demand.keySet());
        for (PlanModels.RecipeDef recipe : recipes) {
            if (!allowed.contains(recipe.id())) {
                continue;
            }
            for (PlanModels.IngredientDef ingredient : recipe.ingredients()) {
                boolean hq = ingredientQuality.getOrDefault(ingredient.itemId(), false);
                required.add(Sku.of(ingredient.itemId(), hq));
            }
        }

        Map<Sku, UnavailableItem> missing = new LinkedHashMap<>();
        for (Sku sku : required) {
            if (!purchasable.contains(sku) && !crafted.contains(sku)) {
                missing.putIfAbsent(sku, new UnavailableItem(
                        sku.itemId(),
                        itemNames.getOrDefault(sku.itemId(), "Item " + sku.itemId()),
                        "NO_MARKET_OR_VENDOR",
                        sku.hq()));
            }
        }
        return new ArrayList<>(missing.values());
    }
}
