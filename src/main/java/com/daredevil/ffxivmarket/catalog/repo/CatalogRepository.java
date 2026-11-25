package com.daredevil.ffxivmarket.catalog.repo;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.List;
import java.util.Optional;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

import com.daredevil.ffxivmarket.catalog.model.Rows;

@Repository
public class CatalogRepository {

    private final JdbcClient jdbc;

    public CatalogRepository(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    public List<Rows.Item> searchItems(String query, int limit) {
        return jdbc.sql("""
                        select id, name, icon_id, ui_category_id, ui_category_name,
                               marketable, can_be_hq, untradable, stack_size
                        from item
                        where name ilike '%' || :q || '%'
                        order by (name ilike :prefix) desc, similarity(name, :q) desc, length(name), name
                        limit :limit
                        """)
                .param("q", query)
                .param("prefix", query + "%")
                .param("limit", limit)
                .query(CatalogRepository::mapItem)
                .list();
    }

    public Optional<Rows.Item> findItem(int id) {
        return jdbc.sql("""
                        select id, name, icon_id, ui_category_id, ui_category_name,
                               marketable, can_be_hq, untradable, stack_size
                        from item
                        where id = :id
                        """)
                .param("id", id)
                .query(CatalogRepository::mapItem)
                .optional();
    }

    public List<Rows.Recipe> findRecipes(int resultItemId) {
        return jdbc.sql("""
                        select r.id, r.result_item_id, r.yield, r.craft_type_name, r.job_level, r.stars,
                               r.can_hq, r.is_expert, r.specialization_required,
                               r.secret_recipe_book_id, b.name as book_name,
                               r.status_required, r.item_required
                        from recipe r
                        left join recipe_book b on b.id = r.secret_recipe_book_id
                        where r.result_item_id = :itemId
                        order by r.job_level nulls last, r.id
                        """)
                .param("itemId", resultItemId)
                .query((rs, rowNum) -> new Rows.Recipe(
                        rs.getInt("id"),
                        rs.getInt("result_item_id"),
                        rs.getInt("yield"),
                        rs.getString("craft_type_name"),
                        (Integer) rs.getObject("job_level"),
                        rs.getInt("stars"),
                        rs.getBoolean("can_hq"),
                        rs.getBoolean("is_expert"),
                        rs.getBoolean("specialization_required"),
                        (Integer) rs.getObject("secret_recipe_book_id"),
                        rs.getString("book_name"),
                        (Integer) rs.getObject("status_required"),
                        (Integer) rs.getObject("item_required")))
                .list();
    }

    public List<Rows.Ingredient> findIngredients(int recipeId) {
        return jdbc.sql("""
                        select i.item_id, it.name, i.amount, i.slot
                        from recipe_ingredient i
                        join item it on it.id = i.item_id
                        where i.recipe_id = :recipeId
                        order by i.slot
                        """)
                .param("recipeId", recipeId)
                .query((rs, rowNum) -> new Rows.Ingredient(
                        rs.getInt("item_id"),
                        rs.getString("name"),
                        rs.getInt("amount"),
                        rs.getInt("slot")))
                .list();
    }

    public List<Rows.World> findWorlds() {
        return jdbc.sql("""
                        select w.id, w.name, d.id as dc_id, d.name as dc_name, d.physical_dc, d.region
                        from world w
                        join data_center d on d.id = w.data_center_id
                        order by d.region, d.name, w.name
                        """)
                .query((rs, rowNum) -> new Rows.World(
                        rs.getInt("id"),
                        rs.getString("name"),
                        rs.getString("dc_id"),
                        rs.getString("dc_name"),
                        rs.getString("physical_dc"),
                        rs.getString("region")))
                .list();
    }

    public Optional<Rows.ImportRun> latestImport() {
        return jdbc.sql("""
                        select patch, finished_at, items, recipes, status
                        from import_run
                        where status = 'OK'
                        order by id desc
                        limit 1
                        """)
                .query((rs, rowNum) -> new Rows.ImportRun(
                        rs.getString("patch"),
                        rs.getTimestamp("finished_at") == null ? null : rs.getTimestamp("finished_at").toInstant(),
                        rs.getInt("items"),
                        rs.getInt("recipes"),
                        rs.getString("status")))
                .optional();
    }

    public long countItems() {
        return jdbc.sql("select count(*) from item").query(Long.class).single();
    }

    private static Rows.Item mapItem(ResultSet rs, int rowNum) throws SQLException {
        return new Rows.Item(
                rs.getInt("id"),
                rs.getString("name"),
                (Integer) rs.getObject("icon_id"),
                (Integer) rs.getObject("ui_category_id"),
                rs.getString("ui_category_name"),
                rs.getBoolean("marketable"),
                rs.getBoolean("can_be_hq"),
                rs.getBoolean("untradable"),
                (Integer) rs.getObject("stack_size"));
    }
}
