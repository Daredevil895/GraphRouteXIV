package com.daredevil.ffxivmarket.catalog.icon;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;

/**
 * Entry point for the {@code icons} profile. Runs without a web server (see
 * {@code application-icons.yml}) so port 8080 stays free while the API is running.
 */
@Component
@Profile("icons")
public class IconImportRunner implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(IconImportRunner.class);

    private final IconImportService importService;

    public IconImportRunner(IconImportService importService) {
        this.importService = importService;
    }

    @Override
    public void run(ApplicationArguments args) {
        int exitCode = 0;
        try {
            IconImportService.Summary summary = importService.run();
            log.info("icon import completed: {}", summary);
            if (!summary.ok()) {
                exitCode = 1;
            }
        } catch (InterruptedException exception) {
            Thread.currentThread().interrupt();
            log.error("icon import interrupted", exception);
            exitCode = 1;
        } catch (Exception exception) {
            log.error("icon import failed", exception);
            exitCode = 1;
        }
        System.exit(exitCode);
    }
}
