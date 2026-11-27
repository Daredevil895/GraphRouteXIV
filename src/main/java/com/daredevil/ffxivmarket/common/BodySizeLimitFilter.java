package com.daredevil.ffxivmarket.common;

import java.io.IOException;
import java.io.InputStream;

import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import com.daredevil.ffxivmarket.config.HttpProperties;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ReadListener;
import jakarta.servlet.ServletException;
import jakarta.servlet.ServletInputStream;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletRequestWrapper;
import jakarta.servlet.http.HttpServletResponse;

/**
 * SEC-06: a hard cap on request bodies. Content-Length is checked up front, and the stream is
 * wrapped so a chunked request without Content-Length is still stopped once the limit is
 * crossed.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 6)
public class BodySizeLimitFilter extends OncePerRequestFilter {

    private final long maxBodyBytes;

    public BodySizeLimitFilter(HttpProperties properties) {
        this.maxBodyBytes = Math.max(1024, properties.maxBodyBytes());
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request,
                                    HttpServletResponse response,
                                    FilterChain filterChain) throws ServletException, IOException {
        long declared = request.getContentLengthLong();
        if (declared > maxBodyBytes) {
            writeTooLarge(response);
            return;
        }
        try {
            filterChain.doFilter(new LimitedRequest(request, maxBodyBytes), response);
        } catch (Exception exception) {
            if (isPayloadTooLarge(exception) && !response.isCommitted()) {
                writeTooLarge(response);
                return;
            }
            if (exception instanceof IOException ioException) {
                throw ioException;
            }
            if (exception instanceof ServletException servletException) {
                throw servletException;
            }
            if (exception instanceof RuntimeException runtimeException) {
                throw runtimeException;
            }
            throw new ServletException(exception);
        }
    }

    private static boolean isPayloadTooLarge(Throwable throwable) {
        for (Throwable current = throwable; current != null; current = current.getCause()) {
            if (current instanceof PayloadTooLargeException) {
                return true;
            }
            if (current.getCause() == current) {
                break;
            }
        }
        return false;
    }

    private void writeTooLarge(HttpServletResponse response) throws IOException {
        response.setStatus(HttpServletResponse.SC_REQUEST_ENTITY_TOO_LARGE);
        response.setContentType("application/problem+json");
        response.setCharacterEncoding("UTF-8");
        response.getWriter().write("""
                {"type":"about:blank","title":"Payload too large","status":413,\
                "detail":"Request body exceeds the configured limit","code":"payload_too_large"}""");
    }

    private static final class LimitedRequest extends HttpServletRequestWrapper {

        private final long limit;

        private LimitedRequest(HttpServletRequest request, long limit) {
            super(request);
            this.limit = limit;
        }

        @Override
        public ServletInputStream getInputStream() throws IOException {
            return new LimitedInputStream(super.getInputStream(), limit);
        }
    }

    private static final class LimitedInputStream extends ServletInputStream {

        private final ServletInputStream delegate;
        private final long limit;
        private long count;

        private LimitedInputStream(ServletInputStream delegate, long limit) {
            this.delegate = delegate;
            this.limit = limit;
        }

        @Override
        public int read() throws IOException {
            int value = delegate.read();
            if (value >= 0) {
                record(1);
            }
            return value;
        }

        @Override
        public int read(byte[] buffer, int offset, int length) throws IOException {
            long remaining = limit - count;
            int allowed = (int) Math.min(length, Math.max(1, remaining + 1));
            int read = delegate.read(buffer, offset, allowed);
            if (read > 0) {
                record(read);
            }
            return read;
        }

        private void record(int bytes) {
            count += bytes;
            if (count > limit) {
                throw new PayloadTooLargeException();
            }
        }

        @Override
        public boolean isFinished() {
            return delegate.isFinished();
        }

        @Override
        public boolean isReady() {
            return delegate.isReady();
        }

        @Override
        public void setReadListener(ReadListener listener) {
            delegate.setReadListener(listener);
        }
    }

    private static final class PayloadTooLargeException extends RuntimeException {
        private PayloadTooLargeException() {
            super("Request body exceeds the configured limit");
        }
    }
}
