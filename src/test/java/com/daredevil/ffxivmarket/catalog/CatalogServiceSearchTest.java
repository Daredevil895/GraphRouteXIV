package com.daredevil.ffxivmarket.catalog;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.List;

import org.junit.jupiter.api.Test;

import com.daredevil.ffxivmarket.catalog.repo.DataCenterRepository;
import com.daredevil.ffxivmarket.catalog.repo.ImportRunRepository;
import com.daredevil.ffxivmarket.catalog.repo.ItemRepository;
import com.daredevil.ffxivmarket.catalog.repo.RecipeBookRepository;
import com.daredevil.ffxivmarket.catalog.repo.RecipeIngredientRepository;
import com.daredevil.ffxivmarket.catalog.repo.RecipeRepository;
import com.daredevil.ffxivmarket.catalog.repo.WorldRepository;

class CatalogServiceSearchTest {

    private final ItemRepository items = mock(ItemRepository.class);
    private final CatalogService service = new CatalogService(
            items,
            mock(RecipeRepository.class),
            mock(RecipeIngredientRepository.class),
            mock(RecipeBookRepository.class),
            mock(WorldRepository.class),
            mock(DataCenterRepository.class),
            mock(ImportRunRepository.class));

    @Test
    void likeWildcardsFromUserAreEscaped() {
        when(items.search(anyString(), anyString(), anyString(), eq(20))).thenReturn(List.of());

        service.searchItems("%%", 20);

        verify(items).search("%\\%\\%%", "\\%\\%%", "%%", 20);
    }

    @Test
    void backslashAndUnderscoreAreEscapedButSimilarityKeepsTheRawQuery() {
        when(items.search(anyString(), anyString(), anyString(), eq(20))).thenReturn(List.of());

        service.searchItems("a_b\\c", 20);

        verify(items).search("%a\\_b\\\\c%", "a\\_b\\\\c%", "a_b\\c", 20);
    }

    @Test
    void plainQueryIsWrappedInPercentSigns() {
        when(items.search(anyString(), anyString(), anyString(), eq(20))).thenReturn(List.of());

        assertThat(service.searchItems("walnut", 20)).isEmpty();

        verify(items).search("%walnut%", "walnut%", "walnut", 20);
    }

    @Test
    void escapeLikeHandlesBackslashFirst() {
        assertThat(CatalogService.escapeLike("\\%_")).isEqualTo("\\\\\\%\\_");
    }
}
