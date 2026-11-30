package com.daredevil.ffxivmarket.common;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.HttpMediaTypeNotSupportedException;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;

import com.daredevil.ffxivmarket.market.MarketDataException;
import com.daredevil.ffxivmarket.plan.ItemsUnavailableException;

import io.micrometer.core.instrument.Metrics;

@RestControllerAdvice
public class ApiExceptionHandler {

    private final ApiMetrics metrics;

    public ApiExceptionHandler() {
        this(new ApiMetrics(Metrics.globalRegistry));
    }

    @Autowired
    public ApiExceptionHandler(ApiMetrics metrics) {
        this.metrics = metrics;
    }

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

    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ProblemDetail unreadableBody(HttpMessageNotReadableException exception) {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(
                HttpStatus.BAD_REQUEST,
                malformedBodyDetail(exception));
        problem.setTitle("Bad request");
        problem.setProperty("code", "bad_request");
        return problem;
    }

    @ExceptionHandler(HttpMediaTypeNotSupportedException.class)
    public ProblemDetail unsupportedMediaType(HttpMediaTypeNotSupportedException exception) {
        String contentType = exception.getContentType() == null
                ? "unknown"
                : exception.getContentType().toString();
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(
                HttpStatus.UNSUPPORTED_MEDIA_TYPE,
                "Content-Type '" + contentType + "' is not supported; expected application/json");
        problem.setTitle("Unsupported media type");
        problem.setProperty("code", "unsupported_media_type");
        return problem;
    }

    @ExceptionHandler(HttpRequestMethodNotSupportedException.class)
    public ProblemDetail methodNotAllowed(HttpRequestMethodNotSupportedException exception) {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(
                HttpStatus.METHOD_NOT_ALLOWED,
                "Request method '" + exception.getMethod() + "' is not supported");
        problem.setTitle("Method not allowed");
        problem.setProperty("code", "method_not_allowed");
        return problem;
    }

    @ExceptionHandler(PlanBusyException.class)
    public ResponseEntity<ProblemDetail> planBusy(PlanBusyException exception) {
        metrics.plannerBusy();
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
        metrics.marketDataUnavailable();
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

    private static String malformedBodyDetail(HttpMessageNotReadableException exception) {
        Throwable cause = exception.getMostSpecificCause();
        String message = cause == null ? null : cause.getMessage();
        if (message == null || message.isBlank()) {
            message = exception.getMessage();
        }
        if (message == null || message.isBlank()) {
            return "Malformed JSON request body";
        }
        if (message.contains("Required request body is missing")) {
            return "Request body is required";
        }
        if (message.startsWith("Cannot deserialize Map key")) {
            return "Request body contains an invalid key";
        }
        if (message.startsWith("Cannot deserialize value") || message.contains("not a valid")) {
            return "Request body contains a value of the wrong type";
        }
        return "Malformed JSON request body";
    }
}
