package com.dafanshu.rolestudio;

import java.io.IOException;
import java.nio.file.Files;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

import static org.junit.Assert.*;

public class RemoteBackupPreviewCacheTest {
    @Rule public TemporaryFolder temp = new TemporaryFolder();
    private static final String A = "1".repeat(64);
    private static final String B = "2".repeat(64);
    private static final String JPEG = "data:image/jpeg;base64,/9j/";

    @Test public void reusesPreviewOnlyForSameBindingRecordAndRevision() throws Exception {
        var dir = temp.newFolder();
        var loads = new AtomicInteger();
        RemoteBackupPreviewCache.Loader loader = () -> { loads.incrementAndGet(); return JPEG; };
        assertEquals(JPEG, RemoteBackupPreviewCache.get(dir, "binding-a", "record", A, loader));
        assertEquals(JPEG, RemoteBackupPreviewCache.get(dir, "binding-a", "record", A, loader));
        assertEquals(1, loads.get());
        RemoteBackupPreviewCache.get(dir, "binding-a", "record", B, loader);
        RemoteBackupPreviewCache.get(dir, "binding-b", "record", A, loader);
        RemoteBackupPreviewCache.get(dir, "binding-a", "other", A, loader);
        assertEquals(4, loads.get());
        RemoteBackupPreviewCache.clear(dir);
        RemoteBackupPreviewCache.get(dir, "binding-a", "record", A, loader);
        assertEquals(5, loads.get());
    }

    @Test public void cardPeekReadsOnlyExistingMatchingPreviewsAndDoesNotTouchThem() throws Exception {
        var dir = temp.newFolder();
        assertNull(RemoteBackupPreviewCache.peek(dir, "binding", "record", A));
        assertEquals(0, dir.listFiles().length);
        RemoteBackupPreviewCache.get(dir, "binding", "record", A, () -> JPEG);
        var file = dir.listFiles()[0];
        assertTrue(file.setLastModified(123_000L));
        assertEquals(JPEG, RemoteBackupPreviewCache.peek(dir, "binding", "record", A));
        assertEquals(123_000L, file.lastModified());
        assertNull(RemoteBackupPreviewCache.peek(dir, "other-binding", "record", A));
        assertNull(RemoteBackupPreviewCache.peek(dir, "binding", "other-record", A));
        assertNull(RemoteBackupPreviewCache.peek(dir, "binding", "record", B));
        assertNull(RemoteBackupPreviewCache.peek(dir, "binding", "record", null));
        RemoteBackupPreviewCache.clear(dir);
        assertNull(RemoteBackupPreviewCache.peek(dir, "binding", "record", A));
    }

    @Test public void unversionedInvalidOrFailedLoadsNeverPopulateCache() throws Exception {
        var dir = temp.newFolder();
        RemoteBackupPreviewCache.get(dir, "binding", "record", null, () -> JPEG);
        RemoteBackupPreviewCache.get(dir, "binding", "record", A, () -> "data:image/png;base64,original");
        assertThrows(IOException.class, () -> RemoteBackupPreviewCache.get(dir, "binding", "record", A, () -> {
            throw new IOException("download failed");
        }));
        assertEquals(0, dir.listFiles().length);
    }

    @Test public void replacesDamagedEntriesAndBoundsDiskUse() throws Exception {
        var dir = temp.newFolder();
        RemoteBackupPreviewCache.get(dir, "binding", "record", A, () -> JPEG);
        Files.write(dir.listFiles()[0].toPath(), new byte[] {0, 1, 2});
        assertEquals(JPEG, RemoteBackupPreviewCache.get(dir, "binding", "record", A, () -> JPEG));
        for (int i = 0; i < 30; i++) RemoteBackupPreviewCache.get(dir, "binding", "record-" + i, A, () -> JPEG);
        assertEquals(24, dir.listFiles().length);
        assertEquals(JPEG, RemoteBackupPreviewCache.get(dir, "binding", "record-29", A, () -> {
            throw new AssertionError("latest entry should be cached");
        }));
    }

    @Test public void outfitCacheIdentityDependsOnImageNotModel() throws Exception {
        byte[] source = {1, 2, 3};
        assertEquals(OutfitVision.imageCacheKey(source), OutfitVision.imageCacheKey(source.clone()));
        assertNotEquals(OutfitVision.imageCacheKey(source), OutfitVision.imageCacheKey(new byte[] {1, 2, 4}));
        assertNotEquals(OutfitVision.imageCacheKey(source), OutfitVision.cacheKey("model-a", source));
        assertNotEquals(OutfitVision.cacheKey("model-a", source), OutfitVision.cacheKey("model-b", source));
    }
}
