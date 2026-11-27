package com.daredevil.ffxivmarket.catalog.ingest;

import java.sql.Timestamp;
import java.sql.Types;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

@Component
public class CatalogWriter {

    private static final Logger log = LoggerFactory.getLogger(CatalogWriter.class);
    private static final int BATCH_SIZE = 1000;

    private final JdbcTemplate jdbc;

    public CatalogWriter(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @Transactional
    public void replaceCatalog(List<Parsed.Item> items,
                               List<Parsed.Recipe> recipes,
                               List<Parsed.Book> books,
                               List<Parsed.Npc> npcs,
                               List<Parsed.VendorOffer> vendors,
                               Set<Integer> itemIds,
                               Instant startedAt,
                               String patch) {
        log.info("clearing catalog");
        jdbc.update("delete from recipe_ingredient");
        jdbc.update("delete from recipe");
        jdbc.update("delete from vendor_offer");
        jdbc.update("delete from vendor_npc");
        jdbc.update("delete from recipe_book");
        jdbc.update("delete from item");

        log.info("inserting {} items", items.size());
        batch("""
                        insert into item (id, name, icon_id, ui_category_id, ui_category_name,
                                          marketable, can_be_hq, untradable, stack_size)
                        values (?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                items.stream()
                        .map(item -> new Object[]{
                                item.id(), item.name(), item.iconId(), item.uiCategoryId(), item.uiCategoryName(),
                                item.marketable(), item.canBeHq(), item.untradable(), item.stackSize()})
                        .toList());

        log.info("inserting {} recipe books", books.size());
        batch("insert into recipe_book (id, name, item_id) values (?, ?, ?)",
                books.stream()
                        .map(book -> new Object[]{
                                book.id(), book.name(),
                                book.itemId() != null && itemIds.contains(book.itemId()) ? book.itemId() : null})
                        .toList());

        log.info("inserting {} recipes", recipes.size());
        batch("""
                        insert into recipe (id, result_item_id, yield, craft_type_id, craft_type_name,
                                            job_level, stars, required_quality, can_hq, can_quick_synth,
                                            is_expert, specialization_required, secret_recipe_book_id,
                                            status_required, item_required, patch_number)
                        values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                recipes.stream()
                        .map(recipe -> new Object[]{
                                recipe.id(), recipe.resultItemId(), recipe.yield(), recipe.craftTypeId(),
                                recipe.craftTypeName(), recipe.jobLevel(), recipe.stars(), recipe.requiredQuality(),
                                recipe.canHq(), recipe.canQuickSynth(), recipe.expert(), recipe.specializationRequired(),
                                recipe.bookId(), recipe.statusRequired(), recipe.itemRequired(), recipe.patchNumber()})
                        .toList());

        List<Object[]> ingredientRows = new ArrayList<>();
        for (Parsed.Recipe recipe : recipes) {
            for (Parsed.Ingredient ingredient : recipe.ingredients()) {
                ingredientRows.add(new Object[]{
                        recipe.id(), ingredient.slot(), ingredient.itemId(), ingredient.amount()});
            }
        }
        log.info("inserting {} recipe ingredients", ingredientRows.size());
        batch("insert into recipe_ingredient (recipe_id, slot, item_id, amount) values (?, ?, ?, ?)",
                ingredientRows);

        log.info("inserting {} vendor npcs", npcs.size());
        batch("""
                        insert into vendor_npc (id, name, title, zone_id, zone_name, map_id, x, y)
                        values (?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                npcs.stream()
                        .map(npc -> new Object[]{
                                npc.id(), npc.name(), npc.title(), npc.zoneId(),
                                npc.zoneName(), npc.mapId(), npc.x(), npc.y()})
                        .toList());

        List<Object[]> vendorRows = vendors.stream()
                .filter(vendor -> itemIds.contains(vendor.itemId()))
                .map(vendor -> new Object[]{
                        vendor.itemId(), vendor.npcId(), vendor.zoneId(), vendor.priceGil()})
                .toList();
        log.info("inserting {} vendor offers", vendorRows.size());
        batch("""
                        insert into vendor_offer (item_id, npc_id, zone_id, price_gil)
                        values (?, ?, ?, ?)
                        """,
                vendorRows);

        jdbc.update("""
                        insert into import_run (started_at, finished_at, patch, items, recipes,
                                                ingredients, books, vendor_offers, status)
                        values (?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                Timestamp.from(startedAt),
                Timestamp.from(Instant.now()),
                patch,
                items.size(),
                recipes.size(),
                ingredientRows.size(),
                books.size(),
                vendorRows.size(),
                "OK");

        log.info("catalog replaced: items={}, recipes={}, ingredients={}, books={}, npcs={}, vendors={}",
                items.size(), recipes.size(), ingredientRows.size(), books.size(), npcs.size(), vendorRows.size());
    }

    private void batch(String sql, List<Object[]> rows) {
        for (int from = 0; from < rows.size(); from += BATCH_SIZE) {
            List<Object[]> chunk = rows.subList(from, Math.min(from + BATCH_SIZE, rows.size()));
            jdbc.batchUpdate(sql, chunk, chunk.size(), (statement, arguments) -> {
                for (int index = 0; index < arguments.length; index++) {
                    Object value = arguments[index];
                    int parameter = index + 1;
                    if (value == null) {
                        statement.setNull(parameter, Types.OTHER);
                    } else if (value instanceof Integer integer) {
                        statement.setInt(parameter, integer);
                    } else if (value instanceof Long longValue) {
                        statement.setLong(parameter, longValue);
                    } else if (value instanceof Boolean booleanValue) {
                        statement.setBoolean(parameter, booleanValue);
                    } else if (value instanceof Timestamp timestamp) {
                        statement.setTimestamp(parameter, timestamp);
                    } else {
                        statement.setObject(parameter, value);
                    }
                }
            });
        }
    }
}
