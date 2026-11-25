package com.daredevil.ffxivmarket.common;

public class PlanBusyException extends RuntimeException {

    public PlanBusyException(String message) {
        super(message);
    }
}
