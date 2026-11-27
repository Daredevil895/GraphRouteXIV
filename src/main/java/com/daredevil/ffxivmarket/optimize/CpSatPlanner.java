package com.daredevil.ffxivmarket.optimize;

import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.springframework.stereotype.Component;

import com.daredevil.ffxivmarket.plan.PlanModels;
import com.daredevil.ffxivmarket.plan.Sku;
import com.google.ortools.Loader;
import com.google.ortools.sat.BoolVar;
import com.google.ortools.sat.CpModel;
import com.google.ortools.sat.CpSolver;
import com.google.ortools.sat.CpSolverStatus;
import com.google.ortools.sat.IntVar;
import com.google.ortools.sat.LinearExpr;
import com.google.ortools.sat.LinearExprBuilder;
import com.google.ortools.sat.Literal;

@Component
public class CpSatPlanner {

    static {
        Loader.loadNativeLibraries();
    }

    private static final int MAX_ROUTE = 64;

    public List<PlanModels.PlannerOption> solve(PlanModels.PlannerInput input) {
        List<PlanModels.PlannerOption> options = new ArrayList<>();
        long bestCost = Long.MAX_VALUE;
        for (int limit = 0; limit <= input.maxMoves(); limit++) {
            PlanModels.PlannerOption option = solveFor(input, limit);
            if (option != null && option.totalCost() < bestCost) {
                options.add(option);
                bestCost = option.totalCost();
            }
        }
        return options;
    }

    private PlanModels.PlannerOption solveFor(PlanModels.PlannerInput input, int moveLimit) {
        CpModel model = new CpModel();
        List<PlanModels.RecipeDef> recipes = input.graph().recipes();
        Map<Integer, PlanModels.RecipeDef> recipeById = new HashMap<>();
        Map<Integer, IntVar> runsNq = new LinkedHashMap<>();
        Map<Integer, IntVar> runsHq = new LinkedHashMap<>();
        for (PlanModels.RecipeDef recipe : recipes) {
            recipeById.put(recipe.id(), recipe);
            runsNq.put(recipe.id(), model.newIntVar(0, PlanLimits.MAX_RUNS_PER_RECIPE, "un" + recipe.id()));
            runsHq.put(recipe.id(), model.newIntVar(
                    0, recipe.canHq() ? PlanLimits.MAX_RUNS_PER_RECIPE : 0, "uh" + recipe.id()));
        }

        List<PlanModels.Lot> lots = input.lots();
        List<BoolVar> lotVars = new ArrayList<>(Collections.nCopies(lots.size(), null));
        Map<Integer, BoolVar> worldUsed = new LinkedHashMap<>();
        for (int index = 0; index < lots.size(); index++) {
            PlanModels.Lot lot = lots.get(index);
            if (input.craftOnly().contains(lot.itemId())) {
                continue;
            }
            BoolVar take = model.newBoolVar("x" + index);
            lotVars.set(index, take);
            if (lot.worldId() != input.homeWorldId()) {
                BoolVar used = worldUsed.computeIfAbsent(lot.worldId(), world -> model.newBoolVar("w" + world));
                model.addImplication(take, used);
            }
        }

        Map<Integer, IntVar> vendors = new LinkedHashMap<>();
        for (Map.Entry<Integer, Long> entry : input.vendorPrices().entrySet()) {
            if (!input.craftOnly().contains(entry.getKey())) {
                vendors.put(entry.getKey(), model.newIntVar(0, PlanLimits.MAX_VENDOR_QUANTITY, "v" + entry.getKey()));
            }
        }

        for (int itemId : input.graph().itemIds()) {
            for (boolean hq : new boolean[]{false, true}) {
                Sku sku = new Sku(itemId, hq);

                LinearExprBuilder produced = LinearExpr.newBuilder();
                Map<Integer, IntVar> runs = hq ? runsHq : runsNq;
                for (PlanModels.RecipeDef recipe : input.graph().recipesByResult().getOrDefault(itemId, List.of())) {
                    IntVar run = runs.get(recipe.id());
                    if (run != null) {
                        produced.addTerm(run, recipe.yield());
                    }
                }

                LinearExprBuilder bought = LinearExpr.newBuilder();
                for (int index = 0; index < lots.size(); index++) {
                    BoolVar take = lotVars.get(index);
                    if (take != null && lots.get(index).sku().equals(sku)) {
                        bought.addTerm(take, lots.get(index).quantity());
                    }
                }
                if (!hq) {
                    IntVar vendor = vendors.get(itemId);
                    if (vendor != null) {
                        bought.addTerm(vendor, 1);
                    }
                }

                LinearExprBuilder consumed = LinearExpr.newBuilder();
                boolean ingredientHq = input.ingredientQuality().getOrDefault(itemId, false);
                if (ingredientHq == hq) {
                    for (PlanModels.RecipeDef recipe : recipes) {
                        for (PlanModels.IngredientDef ingredient : recipe.ingredients()) {
                            if (ingredient.itemId() == itemId) {
                                consumed.addTerm(runsNq.get(recipe.id()), ingredient.amount());
                                consumed.addTerm(runsHq.get(recipe.id()), ingredient.amount());
                            }
                        }
                    }
                }

                int demand = input.demand().getOrDefault(sku, 0);
                LinearExpr supply = LinearExpr.newBuilder().add(produced.build()).add(bought.build()).build();
                LinearExpr need = LinearExpr.newBuilder().add(consumed.build()).add(demand).build();
                model.addGreaterOrEqual(supply, need);
            }
        }

        LinearExprBuilder euVisits = LinearExpr.newBuilder();
        LinearExprBuilder materiaVisits = LinearExpr.newBuilder();
        for (Map.Entry<Integer, BoolVar> entry : worldUsed.entrySet()) {
            if (input.materiaWorldIds().contains(entry.getKey())) {
                materiaVisits.addTerm(entry.getValue(), 1);
            } else {
                euVisits.addTerm(entry.getValue(), 1);
            }
        }
        LinearExpr eu = euVisits.build();
        LinearExpr materia = materiaVisits.build();

        BoolVar anyEu = model.newBoolVar("anyEu");
        BoolVar anyMateria = model.newBoolVar("anyMateria");
        model.addGreaterOrEqual(eu, 1).onlyEnforceIf(anyEu);
        model.addEquality(eu, 0).onlyEnforceIf(anyEu.not());
        model.addGreaterOrEqual(materia, 1).onlyEnforceIf(anyMateria);
        model.addEquality(materia, 0).onlyEnforceIf(anyMateria.not());

        IntVar route = model.newIntVar(0, MAX_ROUTE, "route");
        model.addEquality(route, 0)
                .onlyEnforceIf(new Literal[]{anyEu.not(), anyMateria.not()});
        model.addEquality(LinearExpr.newBuilder()
                        .add(route)
                        .addTerm(eu, -RouteCost.EU_WORLD)
                        .add(-RouteCost.EU_BASE)
                        .build(), 0)
                .onlyEnforceIf(new Literal[]{anyEu, anyMateria.not()});
        model.addEquality(LinearExpr.newBuilder()
                        .add(route)
                        .addTerm(materia, -RouteCost.MATERIA_WORLD)
                        .add(-RouteCost.MATERIA_BASE)
                        .build(), 0)
                .onlyEnforceIf(new Literal[]{anyEu.not(), anyMateria});
        model.addEquality(LinearExpr.newBuilder()
                        .add(route)
                        .addTerm(eu, -RouteCost.EU_WORLD)
                        .addTerm(materia, -RouteCost.MATERIA_WORLD)
                        .add(-(RouteCost.EU_BASE + RouteCost.MATERIA_BASE - RouteCost.BOTH_DISCOUNT))
                        .build(), 0)
                .onlyEnforceIf(new Literal[]{anyEu, anyMateria});
        model.addLessOrEqual(route, moveLimit);

        LinearExprBuilder objective = LinearExpr.newBuilder();
        for (int index = 0; index < lots.size(); index++) {
            BoolVar take = lotVars.get(index);
            if (take != null) {
                PlanModels.Lot lot = lots.get(index);
                objective.addTerm(take, (long) lot.pricePerUnit() * lot.quantity());
            }
        }
        for (Map.Entry<Integer, IntVar> entry : vendors.entrySet()) {
            objective.addTerm(entry.getValue(), input.vendorPrices().get(entry.getKey()));
        }
        model.minimize(objective.build());

        CpSolver solver = new CpSolver();
        solver.getParameters().setMaxTimeInSeconds(0.5);
        solver.getParameters().setNumSearchWorkers(2);
        CpSolverStatus status = solver.solve(model);
        if (status != CpSolverStatus.OPTIMAL && status != CpSolverStatus.FEASIBLE) {
            return null;
        }

        long totalCost = Math.round(solver.objectiveValue());
        boolean provenOptimal = status == CpSolverStatus.OPTIMAL;

        List<PlanModels.SelectedLot> selected = new ArrayList<>();
        Map<Sku, Integer> bought = new HashMap<>();
        Set<Integer> visitedWorlds = new LinkedHashSet<>();
        visitedWorlds.add(input.homeWorldId());
        for (int index = 0; index < lots.size(); index++) {
            BoolVar take = lotVars.get(index);
            if (take != null && solver.booleanValue(take)) {
                PlanModels.Lot lot = lots.get(index);
                selected.add(new PlanModels.SelectedLot(lot, lot.quantity()));
                bought.merge(lot.sku(), lot.quantity(), Integer::sum);
                visitedWorlds.add(lot.worldId());
            }
        }

        Map<Integer, Integer> vendorQuantities = new LinkedHashMap<>();
        for (Map.Entry<Integer, IntVar> entry : vendors.entrySet()) {
            int quantity = (int) Math.round(solver.value(entry.getValue()));
            if (quantity > 0) {
                vendorQuantities.put(entry.getKey(), quantity);
                bought.merge(Sku.nq(entry.getKey()), quantity, Integer::sum);
            }
        }

        List<PlanModels.RecipeRun> recipeRuns = new ArrayList<>();
        Map<Sku, Integer> produced = new HashMap<>();
        Map<Sku, Integer> consumed = new HashMap<>();
        for (PlanModels.RecipeDef recipe : recipes) {
            int nq = (int) Math.round(solver.value(runsNq.get(recipe.id())));
            int hq = (int) Math.round(solver.value(runsHq.get(recipe.id())));
            addRun(recipe, false, nq, input, recipeRuns, produced, consumed);
            addRun(recipe, true, hq, input, recipeRuns, produced, consumed);
        }

        Map<Sku, Integer> leftovers = new LinkedHashMap<>();
        for (int itemId : input.graph().itemIds()) {
            for (boolean hq : new boolean[]{false, true}) {
                Sku sku = new Sku(itemId, hq);
                int left = bought.getOrDefault(sku, 0)
                        + produced.getOrDefault(sku, 0)
                        - consumed.getOrDefault(sku, 0)
                        - input.demand().getOrDefault(sku, 0);
                if (left > 0) {
                    leftovers.put(sku, left);
                }
            }
        }

        List<Integer> worlds = visitedWorlds.stream()
                .sorted(Comparator.comparingInt((Integer world) -> world == input.homeWorldId() ? 0 : 1)
                        .thenComparingInt(world -> world))
                .toList();
        int moves = movesFromRoute(selected, input);

        return new PlanModels.PlannerOption(
                moves,
                totalCost,
                provenOptimal,
                List.copyOf(selected),
                Map.copyOf(vendorQuantities),
                List.copyOf(recipeRuns),
                Map.copyOf(leftovers),
                worlds);
    }

    /**
     * B9: {@code moves} comes from the lots actually selected, not from the free
     * {@code route} variable. The route constraint is still enforced by the solver, and
     * since every selected lot implies its world is used, the actual cost never exceeds it.
     */
    private static int movesFromRoute(List<PlanModels.SelectedLot> selected,
                                      PlanModels.PlannerInput input) {
        Set<Integer> euWorlds = new HashSet<>();
        Set<Integer> materiaWorlds = new HashSet<>();
        for (PlanModels.SelectedLot chosen : selected) {
            int worldId = chosen.lot().worldId();
            if (worldId == input.homeWorldId()) {
                continue;
            }
            if (input.materiaWorldIds().contains(worldId)) {
                materiaWorlds.add(worldId);
            } else {
                euWorlds.add(worldId);
            }
        }
        return RouteCost.of(euWorlds.size(), materiaWorlds.size());
    }

    private static void addRun(PlanModels.RecipeDef recipe,
                               boolean hq,
                               int times,
                               PlanModels.PlannerInput input,
                               List<PlanModels.RecipeRun> recipeRuns,
                               Map<Sku, Integer> produced,
                               Map<Sku, Integer> consumed) {
        if (times <= 0) {
            return;
        }
        recipeRuns.add(new PlanModels.RecipeRun(recipe.id(), hq, times));
        produced.merge(Sku.of(recipe.resultItemId(), hq), times * recipe.yield(), Integer::sum);
        for (PlanModels.IngredientDef ingredient : recipe.ingredients()) {
            boolean ingredientHq = input.ingredientQuality().getOrDefault(ingredient.itemId(), false);
            consumed.merge(Sku.of(ingredient.itemId(), ingredientHq), times * ingredient.amount(), Integer::sum);
        }
    }
}
