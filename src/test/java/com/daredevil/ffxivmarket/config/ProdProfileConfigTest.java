package com.daredevil.ffxivmarket.config;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.springframework.boot.env.YamlPropertySourceLoader;
import org.springframework.core.env.PropertySource;
import org.springframework.core.io.ClassPathResource;

class ProdProfileConfigTest {

    @Test
    void prodProfileBindsActuatorToLoopbackAndHidesDocs() throws Exception {
        var sources = new YamlPropertySourceLoader()
                .load("application-prod", new ClassPathResource("application-prod.yml"));
        PropertySource<?> properties = sources.getFirst();

        assertThat(properties.getProperty("management.server.address")).isEqualTo("127.0.0.1");
        assertThat(properties.getProperty("management.server.port")).isEqualTo(8081);
        assertThat(properties.getProperty("management.endpoints.web.exposure.include"))
                .isEqualTo("health,info,metrics,prometheus");
        assertThat(properties.getProperty("springdoc.api-docs.enabled")).isEqualTo(false);
        assertThat(properties.getProperty("springdoc.swagger-ui.enabled")).isEqualTo(false);
    }

    @Test
    void iconsProfileDoesNotStartAWebServer() throws Exception {
        var sources = new YamlPropertySourceLoader()
                .load("application-icons", new ClassPathResource("application-icons.yml"));
        PropertySource<?> properties = sources.getFirst();

        assertThat(properties.getProperty("spring.main.web-application-type")).isEqualTo("none");
    }

    @Test
    void defaultProfileBindsServerToLoopbackAndKeepsPrometheus() throws Exception {
        var sources = new YamlPropertySourceLoader()
                .load("application", new ClassPathResource("application.yml"));
        PropertySource<?> properties = sources.getFirst();

        assertThat(properties.getProperty("server.address").toString())
                .contains("127.0.0.1");
        assertThat(properties.getProperty("management.endpoints.web.exposure.include").toString())
                .contains("prometheus");
        assertThat(properties.getProperty("app.rate-limit.burst")).isEqualTo(60);
        assertThat(properties.getProperty("app.http.max-body-bytes")).isEqualTo(262144);
    }
}
