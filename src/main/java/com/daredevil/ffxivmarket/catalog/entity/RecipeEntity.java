package com.daredevil.ffxivmarket.catalog.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

@Entity
@Table(name = "recipe")
public class RecipeEntity {

    @Id
    private Integer id;

    @Column(name = "result_item_id")
    private Integer resultItemId;

    @Column(name = "yield")
    private int yieldAmount;

    @Column(name = "craft_type_id")
    private Integer craftTypeId;

    @Column(name = "craft_type_name", columnDefinition = "text")
    private String craftTypeName;

    @Column(name = "job_level")
    private Integer jobLevel;

    private int stars;

    @Column(name = "required_quality")
    private int requiredQuality;

    @Column(name = "can_hq")
    private boolean canHq;

    @Column(name = "can_quick_synth")
    private boolean canQuickSynth;

    @Column(name = "is_expert")
    private boolean expert;

    @Column(name = "specialization_required")
    private boolean specializationRequired;

    @Column(name = "secret_recipe_book_id")
    private Integer secretRecipeBookId;

    @Column(name = "status_required")
    private Integer statusRequired;

    @Column(name = "item_required")
    private Integer itemRequired;

    @Column(name = "patch_number")
    private Integer patchNumber;

    protected RecipeEntity() {
    }

    public Integer getId() {
        return id;
    }

    public Integer getResultItemId() {
        return resultItemId;
    }

    public int getYieldAmount() {
        return yieldAmount;
    }

    public Integer getCraftTypeId() {
        return craftTypeId;
    }

    public String getCraftTypeName() {
        return craftTypeName;
    }

    public Integer getJobLevel() {
        return jobLevel;
    }

    public int getStars() {
        return stars;
    }

    public int getRequiredQuality() {
        return requiredQuality;
    }

    public boolean isCanHq() {
        return canHq;
    }

    public boolean isCanQuickSynth() {
        return canQuickSynth;
    }

    public boolean isExpert() {
        return expert;
    }

    public boolean isSpecializationRequired() {
        return specializationRequired;
    }

    public Integer getSecretRecipeBookId() {
        return secretRecipeBookId;
    }

    public Integer getStatusRequired() {
        return statusRequired;
    }

    public Integer getItemRequired() {
        return itemRequired;
    }

    public Integer getPatchNumber() {
        return patchNumber;
    }
}
