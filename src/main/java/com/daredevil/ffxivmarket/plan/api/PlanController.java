package com.daredevil.ffxivmarket.plan.api;

import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.daredevil.ffxivmarket.plan.PlanService;
import com.daredevil.ffxivmarket.plan.api.dto.PlanDtos;

@RestController
@RequestMapping("/api/v1/plans")
public class PlanController {

    private final PlanService planService;

    public PlanController(PlanService planService) {
        this.planService = planService;
    }

    @PostMapping
    public PlanDtos.PlanResponse plan(@RequestBody PlanDtos.PlanRequest request) {
        return planService.plan(request);
    }

    @PostMapping("/model")
    public PlanDtos.PlanModelResponse model(@RequestBody PlanDtos.PlanRequest request) {
        return planService.planModel(request);
    }
}
