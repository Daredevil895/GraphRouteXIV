package com.daredevil.ffxivmarket.catalog.repo;

import org.springframework.data.jpa.repository.JpaRepository;

import com.daredevil.ffxivmarket.catalog.entity.RecipeBookEntity;

public interface RecipeBookRepository extends JpaRepository<RecipeBookEntity, Integer> {
}
