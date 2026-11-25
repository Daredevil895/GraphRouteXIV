package com.daredevil.ffxivmarket.catalog.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

@Entity
@Table(name = "data_center")
public class DataCenterEntity {

    @Id
    private String id;

    private String name;

    @Column(name = "physical_dc")
    private String physicalDc;

    private String region;

    protected DataCenterEntity() {
    }

    public String getId() {
        return id;
    }

    public String getName() {
        return name;
    }

    public String getPhysicalDc() {
        return physicalDc;
    }

    public String getRegion() {
        return region;
    }
}
