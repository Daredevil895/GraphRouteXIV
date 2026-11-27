package com.daredevil.ffxivmarket.catalog.ingest;

import java.io.IOException;
import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.Map;

import org.springframework.stereotype.Component;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@Component
public class NpcPositionParser {

    private final ObjectMapper mapper;

    public NpcPositionParser(ObjectMapper mapper) {
        this.mapper = mapper;
    }

    public Map<Integer, NpcPosition> parse(Path file) throws IOException {
        JsonNode root = mapper.readTree(file.toFile());
        Map<Integer, NpcPosition> result = new LinkedHashMap<>();
        if (!root.isObject()) {
            return result;
        }
        for (Map.Entry<String, JsonNode> entry : root.properties()) {
            int npcId;
            try {
                npcId = Integer.parseInt(entry.getKey());
            } catch (NumberFormatException exception) {
                continue;
            }
            JsonNode position = entry.getValue().get("position");
            if (position == null) {
                continue;
            }
            int zoneId = position.path("zoneid").asInt(0);
            Integer mapId = position.has("map") ? position.get("map").asInt() : null;
            result.put(npcId, new NpcPosition(
                    zoneId,
                    mapId,
                    position.path("x").asDouble(0),
                    position.path("y").asDouble(0)));
        }
        return result;
    }
}
