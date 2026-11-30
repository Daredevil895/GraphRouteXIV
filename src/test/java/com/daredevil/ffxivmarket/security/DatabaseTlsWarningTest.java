package com.daredevil.ffxivmarket.security;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;

class DatabaseTlsWarningTest {

    private static MockEnvironment externalWithoutTls() {
        return new MockEnvironment()
                .withProperty(DatabaseTlsWarning.URL_PROPERTY,
                        "jdbc:postgresql://db.example.com:5432/ffxiv_market");
    }

    @Test
    void warnsForExternalHostWhenEnabled() {
        MockEnvironment env = externalWithoutTls();

        var warning = new DatabaseTlsWarning(env, true, false).check();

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

        assertThat(new DatabaseTlsWarning(env, false, false).check()).isEmpty();
    }

    @Test
    void staysQuietForLoopbackOrMissingUrl() {
        MockEnvironment loopback = new MockEnvironment()
                .withProperty(DatabaseTlsWarning.URL_PROPERTY,
                        "jdbc:postgresql://127.0.0.1:5432/ffxiv_market");
        MockEnvironment missing = new MockEnvironment();

        assertThat(new DatabaseTlsWarning(loopback, true, false).check()).isEmpty();
        assertThat(new DatabaseTlsWarning(missing, true, false).check()).isEmpty();
    }

    @Test
    void staysQuietForVerifiedExternalHost() {
        MockEnvironment env = new MockEnvironment()
                .withProperty(DatabaseTlsWarning.URL_PROPERTY,
                        "jdbc:postgresql://db.example.com:5432/ffxiv_market?sslmode=verify-full");

        assertThat(new DatabaseTlsWarning(env, true, false).check()).isEmpty();
    }

    @Test
    void failsStartupWhenEnforcedAndExternalHostHasNoTls() {
        DatabaseTlsWarning runner = new DatabaseTlsWarning(externalWithoutTls(), true, true);

        assertThatThrownBy(() -> runner.run(null))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("external host")
                .hasMessageContaining("sslmode=verify-full")
                .hasMessageNotContaining("db.example.com");
    }

    @Test
    void doesNotFailStartupWhenEnforcedAndTlsVerifiedOrLoopback() {
        MockEnvironment verified = new MockEnvironment()
                .withProperty(DatabaseTlsWarning.URL_PROPERTY,
                        "jdbc:postgresql://db.example.com:5432/ffxiv_market?sslmode=verify-full");
        MockEnvironment loopback = new MockEnvironment()
                .withProperty(DatabaseTlsWarning.URL_PROPERTY,
                        "jdbc:postgresql://127.0.0.1:5432/ffxiv_market");

        assertThatCode(() -> new DatabaseTlsWarning(verified, true, true).run(null))
                .doesNotThrowAnyException();
        assertThatCode(() -> new DatabaseTlsWarning(loopback, true, true).run(null))
                .doesNotThrowAnyException();
    }

    @Test
    void warnsButDoesNotFailStartupWhenNotEnforced() {
        DatabaseTlsWarning runner = new DatabaseTlsWarning(externalWithoutTls(), true, false);

        assertThat(runner.check()).isPresent();
        assertThatCode(() -> runner.run(null)).doesNotThrowAnyException();
    }
}
