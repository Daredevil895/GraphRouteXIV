package com.daredevil.ffxivmarket.catalog.icon;

import java.io.IOException;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicInteger;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import com.daredevil.ffxivmarket.config.DataProperties;

/**
 * Pre-downloads item icons for every {@code item.icon_id} in the catalog.
 *
 * <p>Run with the {@code icons} profile ({@code mvn spring-boot:run -Dspring-boot.run.profiles=icons}).
 * The service is idempotent: a non-empty existing file is skipped, so a repeated run only
 * fetches what is missing. {@code app.data.icon-limit} (env {@code APP_DATA_ICON_LIMIT})
 * caps the number of ids for smoke tests; {@code 0} means all.
 */
@Service
public class IconImportService {

    private static final Logger log = LoggerFactory.getLogger(IconImportService.class);
    static final int PROGRESS_EVERY = 500;

    private final JdbcTemplate jdbc;
    private final DataProperties properties;
    private final IconDownloader downloader;

    public IconImportService(JdbcTemplate jdbc,
                             DataProperties properties,
                             IconDownloader downloader) {
        this.jdbc = jdbc;
        this.properties = properties;
        this.downloader = downloader;
    }

    public Summary run() throws IOException, InterruptedException {
        List<Integer> iconIds = jdbc.queryForList(
                "SELECT DISTINCT icon_id FROM item WHERE icon_id > 0 ORDER BY icon_id",
                Integer.class);
        int limit = properties.iconLimit();
        if (limit > 0 && iconIds.size() > limit) {
            iconIds = new ArrayList<>(iconIds.subList(0, limit));
        }

        Path dir = properties.iconDir().toAbsolutePath().normalize();
        Files.createDirectories(dir);
        log.info("icon import: {} distinct icon ids into {}", iconIds.size(), dir);
        if (iconIds.isEmpty()) {
            return new Summary(0, 0, 0, 0, 0);
        }

        AtomicInteger downloaded = new AtomicInteger();
        AtomicInteger skipped = new AtomicInteger();
        AtomicInteger missing = new AtomicInteger();
        AtomicInteger failed = new AtomicInteger();
        AtomicInteger processed = new AtomicInteger();
        int total = iconIds.size();
        int concurrency = Math.max(1, properties.iconConcurrency());

        ExecutorService pool = Executors.newFixedThreadPool(concurrency);
        List<Future<?>> tasks = new ArrayList<>(total);
        try {
            for (Integer iconId : iconIds) {
                tasks.add(pool.submit(() -> {
                    importOne(iconId, dir, downloaded, skipped, missing, failed);
                    int done = processed.incrementAndGet();
                    if (done % PROGRESS_EVERY == 0 || done == total) {
                        log.info("icon import: {}/{} (downloaded {}, skipped {}, missing {}, failed {})",
                                done, total, downloaded.get(), skipped.get(), missing.get(), failed.get());
                    }
                }));
            }
            for (Future<?> task : tasks) {
                try {
                    task.get();
                } catch (Exception exception) {
                    failed.incrementAndGet();
                    log.warn("icon import task failed", exception);
                }
            }
        } finally {
            pool.shutdownNow();
        }

        Summary summary = new Summary(total, downloaded.get(), skipped.get(), missing.get(), failed.get());
        log.info("icon import finished: {}", summary);
        return summary;
    }

    private void importOne(int iconId,
                           Path dir,
                           AtomicInteger downloaded,
                           AtomicInteger skipped,
                           AtomicInteger missing,
                           AtomicInteger failed) {
        Path target = dir.resolve(iconId + ".png");
        Path temp = dir.resolve(iconId + ".png." + UUID.randomUUID() + ".tmp");
        try {
            if (Files.exists(target) && Files.size(target) > 0) {
                skipped.incrementAndGet();
                return;
            }
            byte[] bytes = downloader.fetch(iconId);
            Files.write(temp, bytes);
            try {
                Files.move(temp, target,
                        StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
            } catch (AtomicMoveNotSupportedException exception) {
                Files.move(temp, target, StandardCopyOption.REPLACE_EXISTING);
            }
            downloaded.incrementAndGet();
        } catch (InterruptedException exception) {
            Thread.currentThread().interrupt();
            failed.incrementAndGet();
        } catch (IconNotFoundException exception) {
            // The provider has no such icon: a catalog property, not a failure.
            missing.incrementAndGet();
            log.debug("icon {} is not available upstream", iconId);
        } catch (Exception exception) {
            failed.incrementAndGet();
            log.warn("failed to download icon {}: {}", iconId, exception.toString());
        } finally {
            try {
                Files.deleteIfExists(temp);
            } catch (IOException ignored) {
                // A leftover temp file is harmless; the next run overwrites it.
            }
        }
    }

    public record Summary(int total, int downloaded, int skipped, int missing, int failed) {
        public boolean ok() {
            return failed == 0;
        }
    }
}
