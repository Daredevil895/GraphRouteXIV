package com.daredevil.ffxivmarket.catalog.repo;

import java.util.Collection;
import java.util.List;

import org.springframework.data.jpa.repository.JpaRepository;

import com.daredevil.ffxivmarket.catalog.entity.VendorOfferEntity;

public interface VendorOfferRepository extends JpaRepository<VendorOfferEntity, Long> {

    List<VendorOfferEntity> findAllByItemIdIn(Collection<Integer> itemIds);
}
