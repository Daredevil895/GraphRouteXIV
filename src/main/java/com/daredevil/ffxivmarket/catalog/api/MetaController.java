package com.daredevil.ffxivmarket.catalog.api;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.daredevil.ffxivmarket.catalog.api.dto.Dtos;
import com.daredevil.ffxivmarket.catalog.model.Rows;
import com.daredevil.ffxivmarket.catalog.repo.CatalogRepository;

@RestController
@RequestMapping("/api/v1/meta")
public class MetaController {

    private final CatalogRepository catalog;

    public MetaController(CatalogRepository catalog) {
        this.catalog = catalog;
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

        return new Dtos.MetaResponse(
                importRun == null ? null : importRun.patch(),
                importRun == null ? null : importRun.finishedAt(),
                dataCenters);
    }
}
