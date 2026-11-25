package com.daredevil.ffxivmarket.catalog.repo;

import java.util.List;

import org.springframework.data.jpa.repository.JpaRepository;

import com.daredevil.ffxivmarket.catalog.entity.RecipeEntity;

public interface RecipeRepository extends JpaRepository<RecipeEntity, Integer> {

    List<RecipeEntity> findByResultItemIdOrderByJobLevelAscIdAsc(Integer resultItemId);
}
