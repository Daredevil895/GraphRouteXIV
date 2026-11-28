package com.daredevil.ffxivmarket.catalog.api;

public final class IconUrls {

    private IconUrls() {
    }

    /**
     * Round 5: the API points at the local icon endpoint, not XIVAPI. The frontend resolves
     * the relative path against {@code VITE_API_BASE_URL}; icons are served from
     * {@code data/icons/{iconId}.png} by {@link IconController}.
     */
    public static String of(Integer iconId) {
        if (iconId == null || iconId <= 0) {
            return null;
        }
        return "/api/v1/icons/" + iconId + ".png";
    }
}
