package com.daredevil.ffxivmarket.catalog.entity;

import java.math.BigDecimal;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

@Entity
@Table(name = "vendor_npc")
public class VendorNpcEntity {

    @Id
    private Integer id;

    private String name;

    private String title;

    @Column(name = "zone_id")
    private Integer zoneId;

    @Column(name = "zone_name")
    private String zoneName;

    @Column(name = "map_id")
    private Integer mapId;

    private BigDecimal x;

    private BigDecimal y;

    protected VendorNpcEntity() {
    }

    public Integer getId() {
        return id;
    }

    public String getName() {
        return name;
    }

    public String getTitle() {
        return title;
    }

    public Integer getZoneId() {
        return zoneId;
    }

    public String getZoneName() {
        return zoneName;
    }

    public Integer getMapId() {
        return mapId;
    }

    public BigDecimal getX() {
        return x;
    }

    public BigDecimal getY() {
        return y;
    }
}
