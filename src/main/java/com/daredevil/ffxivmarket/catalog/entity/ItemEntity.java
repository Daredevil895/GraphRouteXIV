package com.daredevil.ffxivmarket.catalog.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

@Entity
@Table(name = "item")
public class ItemEntity {

    @Id
    private Integer id;

    @Column(columnDefinition = "text")
    private String name;

    @Column(name = "icon_id")
    private Integer iconId;

    @Column(name = "ui_category_id")
    private Integer uiCategoryId;

    @Column(name = "ui_category_name", columnDefinition = "text")
    private String uiCategoryName;

    private boolean marketable;

    @Column(name = "can_be_hq")
    private boolean canBeHq;

    private boolean untradable;

    @Column(name = "stack_size")
    private Integer stackSize;

    protected ItemEntity() {
    }

    public Integer getId() {
        return id;
    }

    public String getName() {
        return name;
    }

    public Integer getIconId() {
        return iconId;
    }

    public Integer getUiCategoryId() {
        return uiCategoryId;
    }

    public String getUiCategoryName() {
        return uiCategoryName;
    }

    public boolean isMarketable() {
        return marketable;
    }

    public boolean isCanBeHq() {
        return canBeHq;
    }

    public boolean isUntradable() {
        return untradable;
    }

    public Integer getStackSize() {
        return stackSize;
    }
}
