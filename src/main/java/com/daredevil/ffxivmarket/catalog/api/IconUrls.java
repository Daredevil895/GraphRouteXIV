package com.daredevil.ffxivmarket.catalog.api;

public final class IconUrls {

    private IconUrls() {
    }

    /**
     * XIVAPI serves item icons from folders of 1000, e.g. icon 21003 -> /i/021000/021003.png.
     */
    public static String of(Integer iconId) {
        if (iconId == null || iconId <= 0) {
            return null;
        }
        int folder = (iconId / 1000) * 1000;
        return "https://xivapi.com/i/%06d/%06d.png".formatted(folder, iconId);
    }
}
