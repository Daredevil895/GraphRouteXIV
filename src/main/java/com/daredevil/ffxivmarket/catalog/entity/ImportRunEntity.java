package com.daredevil.ffxivmarket.catalog.entity;

import java.time.Instant;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

@Entity
@Table(name = "import_run")
public class ImportRunEntity {

    @Id
    private Long id;

    @Column(name = "started_at")
    private Instant startedAt;

    @Column(name = "finished_at")
    private Instant finishedAt;

    private String patch;

    private int items;

    private int recipes;

    private int ingredients;

    private int books;

    @Column(name = "vendor_offers")
    private int vendorOffers;

    private String status;

    protected ImportRunEntity() {
    }

    public Long getId() {
        return id;
    }

    public Instant getStartedAt() {
        return startedAt;
    }

    public Instant getFinishedAt() {
        return finishedAt;
    }

    public String getPatch() {
        return patch;
    }

    public int getItems() {
        return items;
    }

    public int getRecipes() {
        return recipes;
    }

    public int getIngredients() {
        return ingredients;
    }

    public int getBooks() {
        return books;
    }

    public int getVendorOffers() {
        return vendorOffers;
    }

    public String getStatus() {
        return status;
    }
}
