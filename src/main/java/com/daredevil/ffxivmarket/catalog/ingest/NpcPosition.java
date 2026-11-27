package com.daredevil.ffxivmarket.catalog.ingest;

public record NpcPosition(
        int zoneId,
        Integer mapId,
        double x,
        double y
) {
}
