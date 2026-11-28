package com.daredevil.ffxivmarket.security;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;

class DatabaseTlsWarningTest {

    @Test
    void warnsForExternalHostWhenEnabled() {
        MockEnvironment env = new MockEnvironment()
                .withProperty(DatabaseTlsWarning.URL_PROPERTY,
                        "jdbc:postgresql://db.example.com:5432/ffxiv_market");

        var warning = new DatabaseTlsWarning(env, true).check();

        assertThat(warning).isPresent();
        assertThat(warning.get())
                .contains("external host")
                .contains("sslmode=verify-full")
                .doesNotContain("db.example.com");
    }

    @Test
    void staysQuietWhenDisabled() {
        MockEnvironment env = new MockEnvironment()
                .withProperty(DatabaseTlsWarning.URL_PROPERTY,
                        "jdbc:postgresql://db.example.com:5432/ffxiv_market");

        assertThat(new DatabaseTlsWarning(env, false).check()).isEmpty();
    }

    @Test
    void staysQuietForLoopbackOrMissingUrl() {
        MockEnvironment loopback = new MockEnvironment()
                .withProperty(DatabaseTlsWarning.URL_PROPERTY,
                        "jdbc:postgresql://127.0.0.1:5432/ffxiv_market");
        MockEnvironment missing = new MockEnvironment();

        assertThat(new DatabaseTlsWarning(loopback, true).check()).isEmpty();
        assertThat(new DatabaseTlsWarning(missing, true).check()).isEmpty();
    }

    @Test
    void staysQuietForVerifiedExternalHost() {
        MockEnvironment env = new MockEnvironment()
                .withProperty(DatabaseTlsWarning.URL_PROPERTY,
                        "jdbc:postgresql://db.example.com:5432/ffxiv_market?sslmode=verify-full");

        assertThat(new DatabaseTlsWarning(env, true).check()).isEmpty();
    }
}
