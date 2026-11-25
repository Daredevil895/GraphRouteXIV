package com.daredevil.ffxivmarket.catalog.repo;

import org.springframework.data.jpa.repository.JpaRepository;

import com.daredevil.ffxivmarket.catalog.entity.WorldEntity;

public interface WorldRepository extends JpaRepository<WorldEntity, Integer> {
}
