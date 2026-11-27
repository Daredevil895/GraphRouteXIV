package com.daredevil.ffxivmarket.catalog.repo;

import org.springframework.data.jpa.repository.JpaRepository;

import com.daredevil.ffxivmarket.catalog.entity.VendorNpcEntity;

public interface VendorNpcRepository extends JpaRepository<VendorNpcEntity, Integer> {
}
