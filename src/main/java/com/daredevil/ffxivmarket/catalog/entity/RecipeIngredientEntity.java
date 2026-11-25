package com.daredevil.ffxivmarket.catalog.entity;

import java.util.Objects;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.IdClass;
import jakarta.persistence.Table;

@Entity
@Table(name = "recipe_ingredient")
@IdClass(RecipeIngredientEntity.RecipeIngredientId.class)
public class RecipeIngredientEntity {

    @Id
    @Column(name = "recipe_id")
    private Integer recipeId;

    @Id
    private Integer slot;

    @Column(name = "item_id")
    private Integer itemId;

    private int amount;

    protected RecipeIngredientEntity() {
    }

    public Integer getRecipeId() {
        return recipeId;
    }

    public Integer getSlot() {
        return slot;
    }

    public Integer getItemId() {
        return itemId;
    }

    public int getAmount() {
        return amount;
    }

    public static final class RecipeIngredientId implements java.io.Serializable {

        private Integer recipeId;
        private Integer slot;

        public RecipeIngredientId() {
        }

        public RecipeIngredientId(Integer recipeId, Integer slot) {
            this.recipeId = recipeId;
            this.slot = slot;
        }

        public Integer getRecipeId() {
            return recipeId;
        }

        public void setRecipeId(Integer recipeId) {
            this.recipeId = recipeId;
        }

        public Integer getSlot() {
            return slot;
        }

        public void setSlot(Integer slot) {
            this.slot = slot;
        }

        @Override
        public boolean equals(Object other) {
            if (this == other) {
                return true;
            }
            if (!(other instanceof RecipeIngredientId id)) {
                return false;
            }
            return Objects.equals(recipeId, id.recipeId) && Objects.equals(slot, id.slot);
        }

        @Override
        public int hashCode() {
            return Objects.hash(recipeId, slot);
        }
    }
}
