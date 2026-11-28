package com.daredevil.ffxivmarket.catalog.icon;

import java.io.IOException;

/**
 * The provider has no icon for this id (HTTP 404/410). This is a property of the
 * catalog, not a transient failure: the icon import counts it as {@code missing}
 * and the run still succeeds. The UI shows a placeholder for such items.
 */
public class IconNotFoundException extends IOException {

    public IconNotFoundException(String message) {
        super(message);
    }
}
