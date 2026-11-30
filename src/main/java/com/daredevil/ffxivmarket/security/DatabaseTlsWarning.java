package com.daredevil.ffxivmarket.security;

import java.util.Optional;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;

/**
 * Emits a single warning at startup when the application connects to a
 * non-loopback PostgreSQL host without TLS verification. Startup only fails
 * when {@code app.security.db-tls-enforce} is true.
 */
@Component
public class DatabaseTlsWarning implements ApplicationRunner {

    static final String URL_PROPERTY = "spring.datasource.url";

    private static final Logger log = LoggerFactory.getLogger(DatabaseTlsWarning.class);

    private final Environment environment;
    private final boolean enabled;
    private final boolean enforce;

    public DatabaseTlsWarning(Environment environment,
                              @Value("${app.security.db-tls-warning:true}") boolean enabled,
                              @Value("${app.security.db-tls-enforce:false}") boolean enforce) {
        this.environment = environment;
        this.enabled = enabled;
        this.enforce = enforce;
    }

    @Override
    public void run(ApplicationArguments args) {
        Optional<String> warning;
        try {
            warning = check();
        } catch (RuntimeException ex) {
            // Never break startup because of a diagnostic check that could not run.
            log.debug("Could not evaluate PostgreSQL TLS settings: {}", ex.toString());
            return;
        }
        if (warning.isEmpty()) {
            return;
        }
        if (enforce) {
            throw new IllegalStateException(warning.get());
        }
        log.warn(warning.get());
    }

    /**
     * @return the warning message when TLS should be reported, otherwise empty.
     */
    Optional<String> check() {
        if (!enabled) {
            return Optional.empty();
        }
        String url = environment.getProperty(URL_PROPERTY);
        DbTlsUrlAnalyzer.Result result = DbTlsUrlAnalyzer.analyze(url);
        if (!result.shouldWarn()) {
            return Optional.empty();
        }
        return Optional.of("Database connection goes to an external host without verified TLS: "
                + "the JDBC URL has no sslmode=verify-full/verify-ca/require. "
                + "Recommended: append '?sslmode=verify-full&sslrootcert=/path/to/pg-ca.pem' "
                + "(minimum: sslmode=require).");
    }
}
