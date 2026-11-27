package com.daredevil.ffxivmarket.plan;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Applies the craft strategy to the reachable recipe graph.
 *
 * <p>{@code AUTO} never reports {@code items_unavailable}: the MILP decides what to buy and
 * what to craft, so an unreachable leaf in an optional branch must not fail the request.
 * {@code TARGET_ONLY} only reports unavailable items when <em>every</em> recipe variant of a
 * target is blocked, while {@code FULL_TREE} keeps the strict check over the whole tree.
 */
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
                .collect(Collectors.toCollection(LinkedHashSet::new));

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

        // AUTO: the solver is free to buy or craft anything in the graph. No leaf is
        // "required", so availability is not checked here at all (contract v2, item 1).
        if (strategy == CraftStrategy.AUTO) {
            return new Result(Set.copyOf(allowed), Set.copyOf(craftOnly), List.of(), false);
        }

        if (strategy == CraftStrategy.TARGET_ONLY && allowFallback) {
            boolean changed = true;
            while (changed) {
                changed = false;
                List<UnavailableItem> missing = findMissing(
                        strategy, demand, allowed, recipes, recipesByResult,
                        purchasable, ingredientQuality, itemNames);
                for (UnavailableItem item : missing) {
                    List<PlanModels.RecipeDef> candidates = recipesByResult.get(item.itemId());
                    if (candidates == null || buyOnly.contains(item.itemId())) {
                        continue;
                    }
                    for (PlanModels.RecipeDef candidate : candidates) {
                        changed |= allowed.add(candidate.id());
                    }
                }
            }
        }

        List<UnavailableItem> missing = findMissing(
                strategy, demand, allowed, recipes, recipesByResult,
                purchasable, ingredientQuality, itemNames);
        boolean canFallback = missing.stream()
                .anyMatch(item -> !buyOnly.contains(item.itemId())
                        && recipesByResult.getOrDefault(item.itemId(), List.of()).stream()
                                .anyMatch(recipe -> !item.hq() || recipe.canHq()));

        return new Result(
                Set.copyOf(allowed),
                Set.copyOf(craftOnly),
                List.copyOf(missing),
                canFallback);
    }

    /**
     * Item ids that belong to the active graph: demand SKUs plus results and ingredients of
     * every allowed recipe. Used to prune {@code lots}/{@code vendors}/{@code items} so that
     * TARGET_ONLY responses contain no dead SKUs.
     */
    public static Set<Integer> activeItems(PlanModels.RecipeGraph graph, Map<Sku, Integer> demand) {
        Set<Integer> active = new LinkedHashSet<>();
        for (Sku sku : demand.keySet()) {
            active.add(sku.itemId());
        }
        for (PlanModels.RecipeDef recipe : graph.recipes()) {
            active.add(recipe.resultItemId());
            for (PlanModels.IngredientDef ingredient : recipe.ingredients()) {
                active.add(ingredient.itemId());
            }
        }
        if (active.isEmpty()) {
            return Set.of();
        }
        return Set.copyOf(active);
    }

    private static List<UnavailableItem> findMissing(
            CraftStrategy strategy,
            Map<Sku, Integer> demand,
            Set<Integer> allowed,
            List<PlanModels.RecipeDef> recipes,
            Map<Integer, List<PlanModels.RecipeDef>> recipesByResult,
            Set<Sku> purchasable,
            Map<Integer, Boolean> ingredientQuality,
            Map<Integer, String> itemNames) {

        if (strategy == CraftStrategy.FULL_TREE) {
            return findMissingStrict(
                    demand, allowed, recipes, purchasable, ingredientQuality, itemNames);
        }
        return findMissingForTargets(
                demand, allowed, recipesByResult, purchasable, ingredientQuality, itemNames);
    }

    /**
     * Strict check used by {@code FULL_TREE}: every ingredient of every allowed recipe is
     * required, because the whole tree is crafted.
     */
    private static List<UnavailableItem> findMissingStrict(
            Map<Sku, Integer> demand,
            Set<Integer> allowed,
            List<PlanModels.RecipeDef> recipes,
            Set<Sku> purchasable,
            Map<Integer, Boolean> ingredientQuality,
            Map<Integer, String> itemNames) {

        Set<Sku> crafted = craftedSkus(allowed, recipes);
        Set<Sku> required = new LinkedHashSet<>(demand.keySet());
        for (PlanModels.RecipeDef recipe : recipes) {
            if (!allowed.contains(recipe.id())) {
                continue;
            }
            for (PlanModels.IngredientDef ingredient : recipe.ingredients()) {
                required.add(neededSku(ingredient.itemId(), ingredientQuality));
            }
        }

        Map<Sku, UnavailableItem> missing = new LinkedHashMap<>();
        for (Sku sku : required) {
            if (!purchasable.contains(sku) && !crafted.contains(sku)) {
                missing.putIfAbsent(sku, unavailable(sku, purchasable, itemNames));
            }
        }
        return new ArrayList<>(missing.values());
    }

    /**
     * Per-target reachability: a target is fine when at least one allowed recipe can be
     * satisfied recursively. Only fully blocked targets contribute unavailable items.
     */
    private static List<UnavailableItem> findMissingForTargets(
            Map<Sku, Integer> demand,
            Set<Integer> allowed,
            Map<Integer, List<PlanModels.RecipeDef>> recipesByResult,
            Set<Sku> purchasable,
            Map<Integer, Boolean> ingredientQuality,
            Map<Integer, String> itemNames) {

        Map<Sku, Boolean> memo = new HashMap<>();
        List<UnavailableItem> missing = new ArrayList<>();
        Set<Sku> seen = new HashSet<>();
        for (Sku target : demand.keySet()) {
            if (isSatisfiable(target, allowed, recipesByResult, purchasable,
                    ingredientQuality, memo, new HashSet<>())) {
                continue;
            }
            for (Sku blocker : blockers(target, allowed, recipesByResult, purchasable,
                    ingredientQuality, memo, new HashSet<>())) {
                if (seen.add(blocker)) {
                    missing.add(unavailable(blocker, purchasable, itemNames));
                }
            }
        }
        return missing;
    }

    private static boolean isSatisfiable(
            Sku sku,
            Set<Integer> allowed,
            Map<Integer, List<PlanModels.RecipeDef>> recipesByResult,
            Set<Sku> purchasable,
            Map<Integer, Boolean> ingredientQuality,
            Map<Sku, Boolean> memo,
            Set<Sku> visiting) {

        if (purchasable.contains(sku)) {
            return true;
        }
        Boolean cached = memo.get(sku);
        if (cached != null) {
            return cached;
        }
        if (!visiting.add(sku)) {
            return false;
        }
        boolean satisfiable = false;
        for (PlanModels.RecipeDef recipe : recipesByResult.getOrDefault(sku.itemId(), List.of())) {
            if (!allowed.contains(recipe.id())) {
                continue;
            }
            if (sku.hq() && !recipe.canHq()) {
                continue;
            }
            boolean recipeSatisfiable = true;
            for (PlanModels.IngredientDef ingredient : recipe.ingredients()) {
                Sku needed = neededSku(ingredient.itemId(), ingredientQuality);
                if (!isSatisfiable(needed, allowed, recipesByResult, purchasable,
                        ingredientQuality, memo, visiting)) {
                    recipeSatisfiable = false;
                    break;
                }
            }
            if (recipeSatisfiable) {
                satisfiable = true;
                break;
            }
        }
        visiting.remove(sku);
        memo.put(sku, satisfiable);
        return satisfiable;
    }

    private static List<Sku> blockers(
            Sku sku,
            Set<Integer> allowed,
            Map<Integer, List<PlanModels.RecipeDef>> recipesByResult,
            Set<Sku> purchasable,
            Map<Integer, Boolean> ingredientQuality,
            Map<Sku, Boolean> memo,
            Set<Sku> visiting) {

        if (purchasable.contains(sku)) {
            return List.of();
        }
        if (!visiting.add(sku)) {
            return List.of(sku);
        }
        List<PlanModels.RecipeDef> candidates = recipesByResult.getOrDefault(sku.itemId(), List.of())
                .stream()
                .filter(recipe -> allowed.contains(recipe.id()))
                .filter(recipe -> !sku.hq() || recipe.canHq())
                .toList();
        if (candidates.isEmpty()) {
            visiting.remove(sku);
            return List.of(sku);
        }

        List<Sku> best = null;
        for (PlanModels.RecipeDef recipe : candidates) {
            List<Sku> recipeBlockers = new ArrayList<>();
            for (PlanModels.IngredientDef ingredient : recipe.ingredients()) {
                Sku needed = neededSku(ingredient.itemId(), ingredientQuality);
                if (!isSatisfiable(needed, allowed, recipesByResult, purchasable,
                        ingredientQuality, memo, new HashSet<>())) {
                    recipeBlockers.addAll(blockers(needed, allowed, recipesByResult, purchasable,
                            ingredientQuality, memo, visiting));
                }
            }
            if (best == null || recipeBlockers.size() < best.size()) {
                best = recipeBlockers;
            }
        }
        visiting.remove(sku);
        if (best == null || best.isEmpty()) {
            return List.of(sku);
        }
        return best;
    }

    private static Set<Sku> craftedSkus(Set<Integer> allowed, List<PlanModels.RecipeDef> recipes) {
        Set<Sku> crafted = new HashSet<>();
        for (PlanModels.RecipeDef recipe : recipes) {
            if (!allowed.contains(recipe.id())) {
                continue;
            }
            crafted.add(Sku.nq(recipe.resultItemId()));
            if (recipe.canHq()) {
                crafted.add(Sku.of(recipe.resultItemId(), true));
            }
        }
        return crafted;
    }

    private static Sku neededSku(int itemId, Map<Integer, Boolean> ingredientQuality) {
        return Sku.of(itemId, ingredientQuality.getOrDefault(itemId, false));
    }

    private static UnavailableItem unavailable(Sku sku, Set<Sku> purchasable,
                                               Map<Integer, String> itemNames) {
        String reason = sku.hq() && purchasable.contains(Sku.nq(sku.itemId()))
                ? "NO_HQ_LISTINGS"
                : "NO_MARKET_OR_VENDOR";
        return new UnavailableItem(
                sku.itemId(),
                itemNames.getOrDefault(sku.itemId(), "Item " + sku.itemId()),
                reason,
                sku.hq());
    }
}
