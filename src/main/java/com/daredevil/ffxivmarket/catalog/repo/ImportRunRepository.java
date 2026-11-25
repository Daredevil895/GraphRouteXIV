package com.daredevil.ffxivmarket.catalog.repo;

import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;

import com.daredevil.ffxivmarket.catalog.entity.ImportRunEntity;

public interface ImportRunRepository extends JpaRepository<ImportRunEntity, Long> {

    Optional<ImportRunEntity> findFirstByStatusOrderByIdDesc(String status);
}
