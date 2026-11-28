package com.daredevil.ffxivmarket.security;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;

import org.junit.jupiter.api.Test;

class DbTlsUrlAnalyzerTest {

    @Test
    void loopbackWithoutSslmodeDoesNotWarn() {
        var result = DbTlsUrlAnalyzer.analyze("jdbc:postgresql://localhost:5432/ffxiv_market");

        assertThat(result.shouldWarn()).isFalse();
        assertThat(result.status()).isEqualTo(DbTlsUrlAnalyzer.Status.LOOPBACK_ONLY);
        assertThat(result.externalHosts()).isEmpty();
    }

    @Test
    void externalHostWithoutSslmodeWarns() {
        var result = DbTlsUrlAnalyzer.analyze("jdbc:postgresql://db.example.com:5432/ffxiv_market");

        assertThat(result.shouldWarn()).isTrue();
        assertThat(result.status()).isEqualTo(DbTlsUrlAnalyzer.Status.EXTERNAL_WITHOUT_TLS);
        assertThat(result.externalHosts()).containsExactly("db.example.com");
    }

    @Test
    void externalHostWithRequireOrVerifyDoesNotWarn() {
        assertThat(DbTlsUrlAnalyzer
                .analyze("jdbc:postgresql://db.example.com:5432/ffxiv_market?sslmode=require")
                .shouldWarn()).isFalse();
        assertThat(DbTlsUrlAnalyzer
                .analyze("jdbc:postgresql://db.example.com:5432/ffxiv_market?sslmode=verify-full&sslrootcert=/tmp/ca.pem")
                .shouldWarn()).isFalse();
        assertThat(DbTlsUrlAnalyzer
                .analyze("jdbc:postgresql://db.example.com:5432/ffxiv_market?sslmode=VERIFY-CA")
                .shouldWarn()).isFalse();
    }

    @Test
    void externalHostWithPreferStillWarns() {
        var result = DbTlsUrlAnalyzer.analyze(
                "jdbc:postgresql://db.example.com:5432/ffxiv_market?sslmode=prefer&ApplicationName=ffxiv");

        assertThat(result.shouldWarn()).isTrue();
    }

    @Test
    void ipv6LoopbackDoesNotWarn() {
        assertThat(DbTlsUrlAnalyzer.analyze("jdbc:postgresql://[::1]:5432/ffxiv_market").shouldWarn())
                .isFalse();
        assertThat(DbTlsUrlAnalyzer.analyze("jdbc:postgresql://[::1]/ffxiv_market?sslmode=disable").shouldWarn())
                .isFalse();
        assertThat(DbTlsUrlAnalyzer.analyze("jdbc:postgresql://127.0.0.1:5432/ffxiv_market").shouldWarn())
                .isFalse();
    }

    @Test
    void multipleHostsAreAllChecked() {
        var warn = DbTlsUrlAnalyzer.analyze(
                "jdbc:postgresql://localhost:5432,db.example.com:5432/ffxiv_market");
        assertThat(warn.shouldWarn()).isTrue();
        assertThat(warn.externalHosts()).containsExactly("db.example.com");

        var quiet = DbTlsUrlAnalyzer.analyze(
                "jdbc:postgresql://localhost:5432,127.0.0.1:5433/ffxiv_market");
        assertThat(quiet.shouldWarn()).isFalse();
        assertThat(quiet.status()).isEqualTo(DbTlsUrlAnalyzer.Status.LOOPBACK_ONLY);
    }

    @Test
    void urlWithoutParametersIsSupported() {
        var result = DbTlsUrlAnalyzer.analyze("jdbc:postgresql://db.example.com/ffxiv_market");

        assertThat(result.shouldWarn()).isTrue();
        assertThat(result.externalHosts()).containsExactly("db.example.com");
    }

    @Test
    void malformedUrlDoesNotThrowOrWarn() {
        assertThatCode(() -> {
            assertThat(DbTlsUrlAnalyzer.analyze(null).shouldWarn()).isFalse();
            assertThat(DbTlsUrlAnalyzer.analyze("").shouldWarn()).isFalse();
            assertThat(DbTlsUrlAnalyzer.analyze("not a jdbc url").shouldWarn()).isFalse();
            assertThat(DbTlsUrlAnalyzer.analyze("jdbc:postgresql://").shouldWarn()).isFalse();
            assertThat(DbTlsUrlAnalyzer.analyze("jdbc:postgresql://:5432/db").shouldWarn()).isFalse();
            assertThat(DbTlsUrlAnalyzer.analyze("jdbc:postgresql://[/db").shouldWarn()).isFalse();
        }).doesNotThrowAnyException();
    }

    @Test
    void nonPostgresUrlIsIgnored() {
        var result = DbTlsUrlAnalyzer.analyze("jdbc:mysql://db.example.com:3306/app");

        assertThat(result.status()).isEqualTo(DbTlsUrlAnalyzer.Status.NOT_POSTGRES);
        assertThat(result.shouldWarn()).isFalse();
    }
}
