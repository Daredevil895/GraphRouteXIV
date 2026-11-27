package com.daredevil.ffxivmarket.catalog.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

@Entity
@Table(name = "vendor_offer")
public class VendorOfferEntity {

    @Id
    private Long id;

    @Column(name = "item_id")
    private Integer itemId;

    @Column(name = "npc_id")
    private Integer npcId;

    @Column(name = "zone_id")
    private Integer zoneId;

    @Column(name = "price_gil")
    private Long priceGil;

    protected VendorOfferEntity() {
    }

    public Long getId() {
        return id;
    }

    public Integer getItemId() {
        return itemId;
    }

    public Integer getNpcId() {
        return npcId;
    }

    public Integer getZoneId() {
        return zoneId;
    }

    public Long getPriceGil() {
        return priceGil;
    }
}
