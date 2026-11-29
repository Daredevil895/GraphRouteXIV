package com.daredevil.ffxivmarket.common;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.concurrent.atomic.AtomicBoolean;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import com.daredevil.ffxivmarket.config.HttpProperties;

class BodySizeLimitFilterTest {

    private static final int LIMIT = 1024;

    @Test
    void contentLengthAboveLimitIsRejectedWithoutReadingTheBody() throws Exception {
        BodySizeLimitFilter filter = new BodySizeLimitFilter(new HttpProperties(LIMIT));
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/v1/plans/model");
        request.setContent(new byte[8 * 1024 * 1024]);
        MockHttpServletResponse response = new MockHttpServletResponse();
        AtomicBoolean chainCalled = new AtomicBoolean();

        filter.doFilter(request, response, (servletRequest, servletResponse) ->
                chainCalled.set(true));

        assertThat(chainCalled).isFalse();
        assertThat(response.getStatus()).isEqualTo(413);
        assertThat(response.getContentType()).startsWith("application/problem+json");
        assertThat(response.getContentAsString()).contains("\"code\":\"payload_too_large\"");
    }

    @Test
    void chunkedBodyWithoutContentLengthIsStoppedWhileStreaming() throws Exception {
        BodySizeLimitFilter filter = new BodySizeLimitFilter(new HttpProperties(LIMIT));
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/v1/plans/model") {
            @Override
            public int getContentLength() {
                return -1;
            }

            @Override
            public long getContentLengthLong() {
                return -1;
            }
        };
        request.setContent(new byte[8 * 1024]);
        MockHttpServletResponse response = new MockHttpServletResponse();

        filter.doFilter(request, response, (servletRequest, servletResponse) ->
                servletRequest.getInputStream().readAllBytes());

        assertThat(response.getStatus()).isEqualTo(413);
        assertThat(response.getContentAsString()).contains("\"code\":\"payload_too_large\"");
    }

    @Test
    void bodyWithinLimitReachesTheChain() throws Exception {
        BodySizeLimitFilter filter = new BodySizeLimitFilter(new HttpProperties(LIMIT));
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/v1/plans/model");
        request.setContent(new byte[100]);
        MockHttpServletResponse response = new MockHttpServletResponse();

        filter.doFilter(request, response, (servletRequest, servletResponse) ->
                assertThat(servletRequest.getInputStream().readAllBytes()).hasSize(100));

        assertThat(response.getStatus()).isEqualTo(200);
    }
}
