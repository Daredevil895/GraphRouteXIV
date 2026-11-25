package com.daredevil.ffxivmarket.catalog.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

@Entity
@Table(name = "recipe_book")
public class RecipeBookEntity {

    @Id
    private Integer id;

    @Column(columnDefinition = "text")
    private String name;

    @Column(name = "item_id")
    private Integer itemId;

    protected RecipeBookEntity() {
    }

    public Integer getId() {
        return id;
    }

    public String getName() {
        return name;
    }

    public Integer getItemId() {
        return itemId;
    }
}
