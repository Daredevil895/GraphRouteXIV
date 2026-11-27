package com.daredevil.ffxivmarket.catalog.repo;

import java.util.List;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import com.daredevil.ffxivmarket.catalog.entity.ItemEntity;

public interface ItemRepository extends JpaRepository<ItemEntity, Integer> {

    @Query(value = """
            select * from item
            where name ilike :pattern escape '\\'
            order by (name ilike :prefix escape '\\') desc, similarity(name, :q) desc, length(name), name
            limit :limit
            """, nativeQuery = true)
    List<ItemEntity> search(@Param("pattern") String pattern,
                            @Param("prefix") String prefix,
                            @Param("q") String query,
                            @Param("limit") int limit);
}
