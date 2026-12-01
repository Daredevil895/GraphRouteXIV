package com.daredevil.ffxivmarket.catalog.api;

import java.time.temporal.ChronoUnit;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.daredevil.ffxivmarket.catalog.CatalogService;
import com.daredevil.ffxivmarket.catalog.api.dto.Dtos;
import com.daredevil.ffxivmarket.catalog.model.Rows;
import com.daredevil.ffxivmarket.config.MarketProperties;
import com.daredevil.ffxivmarket.config.PlannerProperties;
import com.daredevil.ffxivmarket.market.MarketTax;
import com.daredevil.ffxivmarket.optimize.PlanLimits;
import com.daredevil.ffxivmarket.optimize.RouteCost;
import com.daredevil.ffxivmarket.optimize.TravelMatrix;

@RestController
@RequestMapping("/api/v1/meta")
public class MetaController {

    private final CatalogService catalog;
    private final PlannerProperties plannerProperties;
    private final MarketProperties marketProperties;

    public MetaController(CatalogService catalog,
                          PlannerProperties plannerProperties,
                          MarketProperties marketProperties) {
        this.catalog = catalog;
        this.plannerProperties = plannerProperties;
        this.marketProperties = marketProperties;
    }

    @GetMapping
    public Dtos.MetaResponse meta() {
        var importRun = catalog.latestImport().orElse(null);

        Map<String, List<Rows.World>> byDataCenter = catalog.findWorlds().stream()
                .collect(Collectors.groupingBy(
                        Rows.World::dataCenterId,
                        LinkedHashMap::new,
                        Collectors.toList()));

        List<Dtos.DataCenterView> dataCenters = byDataCenter.values().stream()
                .map(worlds -> {
                    Rows.World first = worlds.getFirst();
                    return new Dtos.DataCenterView(
                            first.dataCenterId(),
                            first.dataCenterName(),
                            first.physicalDc(),
                            first.region(),
                            worlds.stream()
                                    .map(world -> new Dtos.WorldView(world.id(), world.name()))
                                    .toList());
                })
                .toList();

        Map<String, Map<String, String>> reachability = new LinkedHashMap<>();
        for (TravelMatrix.PhysicalDc home : TravelMatrix.physicalDataCenters()) {
            Map<String, String> row = new LinkedHashMap<>();
            for (TravelMatrix.PhysicalDc destination : TravelMatrix.physicalDataCenters()) {
                row.put(destination.id(), TravelMatrix.reachability(home.id(), destination.id()));
            }
            reachability.put(home.id(), row);
        }
        Dtos.TravelView travel = new Dtos.TravelView(
                TravelMatrix.revision(),
                TravelMatrix.physicalDataCenters().stream()
                        .map(physical -> new Dtos.PhysicalDcView(
                                physical.id(), physical.name(), physical.logicalDataCenters()))
                        .toList(),
                reachability,
                new Dtos.TravelCosts(
                        TravelMatrix.WORLD_COST,
                        TravelMatrix.baseCosts(),
                        TravelMatrix.MULTI_PHYSICAL_DISCOUNT));

        return new Dtos.MetaResponse(
                importRun == null ? null : importRun.patch(),
                importRun == null || importRun.finishedAt() == null
                        ? null
                        : importRun.finishedAt().truncatedTo(ChronoUnit.MILLIS),
                new Dtos.Limits(
                        plannerProperties.maxTargets(),
                        plannerProperties.maxRecipeItems(),
                        plannerProperties.maxMovesLimit(),
                        marketProperties.maxLotsPerItem(),
                        PlanLimits.MAX_RUNS_PER_RECIPE,
                        PlanLimits.MAX_VENDOR_QUANTITY),
                new Dtos.RouteCostView(
                        RouteCost.EU_WORLD,
                        RouteCost.MATERIA_WORLD,
                        RouteCost.EU_BASE,
                        RouteCost.MATERIA_BASE,
                        RouteCost.BOTH_DISCOUNT),
                travel,
                dataCenters,
                MarketTax.PERCENT);
    }
}
