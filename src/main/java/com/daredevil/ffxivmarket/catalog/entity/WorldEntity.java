package com.daredevil.ffxivmarket.catalog.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

@Entity
@Table(name = "world")
public class WorldEntity {

    @Id
    private Integer id;

    private String name;

    @Column(name = "data_center_id")
    private String dataCenterId;

    protected WorldEntity() {
    }

    public Integer getId() {
        return id;
    }

    public String getName() {
        return name;
    }

    public String getDataCenterId() {
        return dataCenterId;
    }
}
