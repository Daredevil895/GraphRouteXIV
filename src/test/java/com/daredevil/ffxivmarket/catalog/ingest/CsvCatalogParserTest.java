package com.daredevil.ffxivmarket.catalog.ingest;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.StringReader;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.junit.jupiter.api.Test;

class CsvCatalogParserTest {

    private final CsvCatalogParser parser = new CsvCatalogParser();

    @Test
    void parsesItemsAndJoinsUiCategoryName() throws Exception {
        String csv = """
                #,Name,Icon,ItemUICategory,CanBeHq,IsUntradable,StackSize
                5371,Walnut Lumber,21003,50,True,False,999
                24350,Modified Shark-class Pressure Hull,7128,101,False,False,23
                """;

        List<Parsed.Item> items = parser.parseItems(
                new StringReader(csv),
                Map.of(50, "Lumber", 101, "Submersible Hull"),
                Set.of(5371));

        assertThat(items).hasSize(2);
        Parsed.Item lumber = items.getFirst();
        assertThat(lumber.id()).isEqualTo(5371);
        assertThat(lumber.name()).isEqualTo("Walnut Lumber");
        assertThat(lumber.uiCategoryName()).isEqualTo("Lumber");
        assertThat(lumber.marketable()).isTrue();
        assertThat(lumber.canBeHq()).isTrue();
        assertThat(lumber.stackSize()).isEqualTo(999);
        assertThat(items.get(1).marketable()).isFalse();
    }

    @Test
    void parsesRecipeWithIngredientsAndBook() throws Exception {
        String csv = """
                #,CraftType,ItemResult,RecipeLevelTable,RequiredQuality,CanHq,CanQuickSynth,IsExpert,IsSpecializationRequired,SecretRecipeBook,StatusRequired,ItemRequired,PatchNumber,AmountResult,Ingredient[0],Ingredient[1],Ingredient[2],Ingredient[3],Ingredient[4],Ingredient[5],Ingredient[6],Ingredient[7],AmountIngredient[0],AmountIngredient[1],AmountIngredient[2],AmountIngredient[3],AmountIngredient[4],AmountIngredient[5],AmountIngredient[6],AmountIngredient[7]
                1056,0,5371,25,0,True,True,False,False,1,0,0,0,1,5388,0,0,0,0,0,0,0,3,0,0,0,0,0,0,0
                """;

        List<Parsed.Recipe> recipes = parser.parseRecipes(
                new StringReader(csv),
                Map.of(25, new Parsed.RecipeLevel(1, 0)),
                Map.of(0, "Woodworking"),
                Set.of(5371, 5388));

        assertThat(recipes).hasSize(1);
        Parsed.Recipe recipe = recipes.getFirst();
        assertThat(recipe.resultItemId()).isEqualTo(5371);
        assertThat(recipe.craftTypeName()).isEqualTo("Woodworking");
        assertThat(recipe.jobLevel()).isEqualTo(1);
        assertThat(recipe.yield()).isEqualTo(1);
        assertThat(recipe.bookId()).isEqualTo(1);
        assertThat(recipe.canHq()).isTrue();
        assertThat(recipe.ingredients())
                .containsExactly(new Parsed.Ingredient(0, 5388, 3));
    }

    @Test
    void skipsRecipeWhoseResultIsUnknown() throws Exception {
        String csv = """
                #,CraftType,ItemResult,RecipeLevelTable,RequiredQuality,CanHq,CanQuickSynth,IsExpert,IsSpecializationRequired,SecretRecipeBook,StatusRequired,ItemRequired,PatchNumber,AmountResult,Ingredient[0],Ingredient[1],Ingredient[2],Ingredient[3],Ingredient[4],Ingredient[5],Ingredient[6],Ingredient[7],AmountIngredient[0],AmountIngredient[1],AmountIngredient[2],AmountIngredient[3],AmountIngredient[4],AmountIngredient[5],AmountIngredient[6],AmountIngredient[7]
                1,0,99999,1,0,False,False,False,False,0,0,0,0,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0
                """;

        assertThat(parser.parseRecipes(new StringReader(csv), Map.of(), Map.of(), Set.of(5371))).isEmpty();
    }

    @Test
    void parsesBooks() throws Exception {
        String csv = """
                #,Name,Item
                0,,0
                1,Master Carpenter I,7778
                """;

        assertThat(parser.parseBooks(new StringReader(csv)))
                .containsExactly(new Parsed.Book(1, "Master Carpenter I", 7778));
    }
}
