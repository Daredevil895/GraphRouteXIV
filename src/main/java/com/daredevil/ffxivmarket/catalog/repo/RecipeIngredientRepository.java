package com.daredevil.ffxivmarket.catalog.repo;

import java.util.List;

import org.springframework.data.jpa.repository.JpaRepository;

import com.daredevil.ffxivmarket.catalog.entity.RecipeIngredientEntity;

public interface RecipeIngredientRepository
        extends JpaRepository<RecipeIngredientEntity, RecipeIngredientEntity.RecipeIngredientId> {

    List<RecipeIngredientEntity> findByRecipeIdOrderBySlot(Integer recipeId);
}
