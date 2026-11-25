package com.daredevil.ffxivmarket.catalog.repo;

import org.springframework.data.jpa.repository.JpaRepository;

import com.daredevil.ffxivmarket.catalog.entity.DataCenterEntity;

public interface DataCenterRepository extends JpaRepository<DataCenterEntity, String> {
}
