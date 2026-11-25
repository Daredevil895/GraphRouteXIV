package com.daredevil.ffxivmarket.catalog.repo;

import org.springframework.data.jpa.repository.JpaRepository;

import com.daredevil.ffxivmarket.catalog.entity.VendorOfferEntity;

public interface VendorOfferRepository extends JpaRepository<VendorOfferEntity, Integer> {
}
