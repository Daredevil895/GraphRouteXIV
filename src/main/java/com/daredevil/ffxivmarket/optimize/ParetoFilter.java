package com.daredevil.ffxivmarket.optimize;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

import com.daredevil.ffxivmarket.plan.PlanModels;

/**
 * Drops dominated Pareto points.
 *
 * <p>A point is dominated when another point has {@code moves <=} and {@code totalCost <=}
 * and is strictly better in at least one of them. The result keeps the cheapest point for
 * every distinct move count and is ordered by ascending {@code moves}.
 */
public final class ParetoFilter {

    private ParetoFilter() {
    }

    public static List<PlanModels.PlannerOption> nonDominated(List<PlanModels.PlannerOption> options) {
        List<PlanModels.PlannerOption> sorted = options.stream()
                .sorted(Comparator.comparingInt(PlanModels.PlannerOption::moves)
                        .thenComparingLong(PlanModels.PlannerOption::totalCost))
                .toList();
        List<PlanModels.PlannerOption> result = new ArrayList<>();
        long bestCost = Long.MAX_VALUE;
        for (PlanModels.PlannerOption option : sorted) {
            if (option.totalCost() >= bestCost) {
                continue;
            }
            result.add(option);
            bestCost = option.totalCost();
        }
        return List.copyOf(result);
    }
}
