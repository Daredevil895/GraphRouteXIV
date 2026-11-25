package com.daredevil.ffxivmarket.catalog.ingest;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;

@Component
@Profile("import")
public class ImportRunner implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(ImportRunner.class);

    private final ImportService importService;

    public ImportRunner(ImportService importService) {
        this.importService = importService;
    }

    @Override
    public void run(ApplicationArguments args) {
        int exitCode = 0;
        try {
            ImportService.ImportSummary summary = importService.run();
            log.info("import completed successfully: {}", summary);
        } catch (Exception exception) {
            log.error("import failed", exception);
            exitCode = 1;
        }
        System.exit(exitCode);
    }
}
