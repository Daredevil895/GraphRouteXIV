package com.daredevil.ffxivmarket.catalog.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

@Entity
@Table(name = "vendor_offer")
public class VendorOfferEntity {

    @Id
    @Column(name = "item_id")
    private Integer itemId;

    @Column(name = "price_gil")
    private Long priceGil;

    @Column(name = "npc_name")
    private String npcName;

    private String zone;

    protected VendorOfferEntity() {
    }

    public Integer getItemId() {
        return itemId;
    }

    public Long getPriceGil() {
        return priceGil;
    }

    public String getNpcName() {
        return npcName;
    }

    public String getZone() {
        return zone;
    }
}
