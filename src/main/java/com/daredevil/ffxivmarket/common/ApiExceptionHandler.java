package com.daredevil.ffxivmarket.common;

import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;

import com.daredevil.ffxivmarket.market.MarketDataException;
import com.daredevil.ffxivmarket.plan.ItemsUnavailableException;

@RestControllerAdvice
public class ApiExceptionHandler {

    @ExceptionHandler(NotFoundException.class)
    public ProblemDetail notFound(NotFoundException exception) {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.NOT_FOUND, exception.getMessage());
        problem.setTitle("Not found");
        problem.setProperty("code", "not_found");
        return problem;
    }

    @ExceptionHandler(BadRequestException.class)
    public ProblemDetail badRequest(BadRequestException exception) {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.BAD_REQUEST, exception.getMessage());
        problem.setTitle("Bad request");
        problem.setProperty("code", "bad_request");
        return problem;
    }

    @ExceptionHandler(PlanInfeasibleException.class)
    public ProblemDetail planInfeasible(PlanInfeasibleException exception) {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(
                HttpStatus.UNPROCESSABLE_ENTITY,
                exception.getMessage());
        problem.setTitle("Plan infeasible");
        problem.setProperty("code", "plan_infeasible");
        return problem;
    }

    @ExceptionHandler(PlanBusyException.class)
    public ResponseEntity<ProblemDetail> planBusy(PlanBusyException exception) {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(
                HttpStatus.SERVICE_UNAVAILABLE,
                exception.getMessage());
        problem.setTitle("Planner busy");
        problem.setProperty("code", "planner_busy");
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                .header("Retry-After", "1")
                .body(problem);
    }

    @ExceptionHandler(ItemsUnavailableException.class)
    public ProblemDetail itemsUnavailable(ItemsUnavailableException exception) {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(
                HttpStatus.UNPROCESSABLE_ENTITY,
                exception.getMessage());
        problem.setTitle("Items unavailable");
        problem.setProperty("code", "items_unavailable");
        problem.setProperty("items", exception.getItems());
        problem.setProperty("canCraftFallback", exception.isCanCraftFallback());
        return problem;
    }

    @ExceptionHandler(MarketDataException.class)
    public ProblemDetail marketData(MarketDataException exception) {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(
                HttpStatus.BAD_GATEWAY,
                exception.getMessage());
        problem.setTitle("Market data unavailable");
        problem.setProperty("code", "market_data_unavailable");
        return problem;
    }

    @ExceptionHandler(MethodArgumentTypeMismatchException.class)
    public ProblemDetail typeMismatch(MethodArgumentTypeMismatchException exception) {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(
                HttpStatus.BAD_REQUEST,
                "Invalid value for parameter '" + exception.getName() + "'");
        problem.setTitle("Bad request");
        problem.setProperty("code", "bad_request");
        return problem;
    }
}
