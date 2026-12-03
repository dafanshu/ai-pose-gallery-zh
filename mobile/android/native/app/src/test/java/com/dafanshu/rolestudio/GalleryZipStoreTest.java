package com.dafanshu.rolestudio;

import static org.junit.Assert.*;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.zip.CRC32;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

public class GalleryZipStoreTest {
    @Rule public TemporaryFolder privateFiles = new TemporaryFolder();

    private static byte[] jpeg(int width, int size) {
        byte[] output = new byte[size];
        byte[] frame = {(byte) 255, (byte) 216, (byte) 255, (byte) 192, 0, 11, 8, 0, 1,
            (byte) (width >>> 8), (byte) width, 1, 1, 0x11, 0};
        System.arraycopy(frame, 0, output, 0, frame.length);
        output[size - 2] = (byte) 255;
        output[size - 1] = (byte) 217;
        return output;
    }

    private static void write(ZipOutputStream zip, String path, byte[] body, boolean stored) throws IOException {
        ZipEntry entry = new ZipEntry(path);
        if (stored) {
            entry.setMethod(ZipEntry.STORED);
            entry.setSize(body.length);
            CRC32 crc = new CRC32();
            crc.update(body);
            entry.setCrc(crc.getValue());
        }
        zip.putNextEntry(entry);
        zip.write(body);
        zip.closeEntry();
    }

    private static byte[] pack(String title, String thumbPath, int thumbWidth, boolean stored, byte[] image) throws IOException {
        var buffer = new ByteArrayOutputStream();
        try (var zip = new ZipOutputStream(buffer)) {
            String meta = "{\"format\":\"role-studio-gallery-zip\",\"version\":1,\"items\":[{\"id\":1,\"slot\":\"portrait\",\"name\":\""
                + title + "\",\"tags\":[\"测试\"]}]}";
            write(zip, "manifest.json", meta.getBytes(StandardCharsets.UTF_8), stored);
            write(zip, thumbPath, jpeg(thumbWidth, 64), stored);
            write(zip, "images/1.jpg", image, stored);
        }
        return buffer.toByteArray();
    }

    @Test public void chunksReassembleExactImageAndReplacementInvalidatesPriorRevision() throws Exception {
        var store = new GalleryZipStore(privateFiles.getRoot());
        var image = jpeg(1280, GalleryZipStore.CHUNK + 17);
        var pack = pack("测试人像", "thumbs/1.jpg", 320, true, image);
        var first = store.install(new ByteArrayInputStream(pack), () -> false);
        var parts = store.page(first.revision(), 0);
        assertEquals("测试人像", parts.get(0).name());
        assertEquals("测试", parts.get(0).tags().get(0));
        var head = store.read(first.revision(), 1, "image", 0);
        assertArrayEquals(Arrays.copyOf(image, GalleryZipStore.CHUNK), head.data());
        var tail = store.read(first.revision(), 1, "image", head.nextOffset());
        assertArrayEquals(Arrays.copyOfRange(image, GalleryZipStore.CHUNK, image.length), tail.data());
        assertNull(tail.nextOffset());
        try {
            var second = store.install(new ByteArrayInputStream(pack), () -> false);
            assertNotEquals(first.revision(), second.revision());
            assertThrows(IOException.class, () -> store.read(first.revision(), 1, "image", 0));
        } finally { store.clear(); }
        assertNull(store.status());
    }

    @Test public void failedReplaceKeepsPriorArchiveAndCleansStage() throws Exception {
        var store = new GalleryZipStore(privateFiles.getRoot());
        var image = jpeg(100, 64);
        var valid = pack("人像", "thumbs/1.jpg", 100, true, image);
        var old = store.install(new ByteArrayInputStream(valid), () -> false);
        try {
            for (byte[] bad : new byte[][] {
                pack("人像", "../1.jpg", 100, true, image),
                pack("人像", "thumbs/1.jpg", 321, true, image),
                pack("人像", "thumbs/1.jpg", 100, false, image),
                pack(" " + "人像", "thumbs/1.jpg", 100, true, image),
                Arrays.copyOf(valid, valid.length - 1)
            }) {
                assertThrows(IOException.class, () -> store.install(new ByteArrayInputStream(bad), () -> false));
                assertEquals(old.revision(), store.status().revision());
                assertArrayEquals(image, store.read(old.revision(), 1, "image", 0).data());
                assertEquals(1, privateFiles.getRoot().list().length);
            }
            var broken = valid.clone();
            // STORED manifest immediately follows the first local file header and its ASCII filename.
            broken[30 + "manifest.json".length() + 10] ^= 1;
            assertThrows(IOException.class, () -> store.install(new ByteArrayInputStream(broken), () -> false));
            assertThrows(IOException.class, () -> store.install(new ByteArrayInputStream(valid), () -> true));
            assertEquals(old.revision(), store.status().revision());
        } finally { store.clear(); }
    }
    @Test public void reportsImportStageAndKeepsPriorArchive() throws Exception {
        var dir = privateFiles.getRoot();
        var store = new GalleryZipStore(dir);
        var jpeg = jpeg(100, 64);
        var valid = pack("旧人像", "thumbs/1.jpg", 100, true, jpeg);
        var old = store.install(new ByteArrayInputStream(valid), () -> false);
        try {
            var interrupted = new java.io.InputStream() {
                @Override public int read() throws IOException { throw new IOException("provider stopped"); }
            };
            assertEquals(GalleryZipStore.ImportStep.READ,
                assertThrows(GalleryZipStore.ImportFailure.class, () -> store.install(interrupted, () -> false)).step);
            assertEquals(GalleryZipStore.ImportStep.ARCHIVE, failureFor(store, Arrays.copyOf(valid, valid.length - 1)));
            assertEquals(GalleryZipStore.ImportStep.ARCHIVE, failureFor(store, new byte[128]));
            assertEquals(GalleryZipStore.ImportStep.CONTENT,
                failureFor(store, pack("新人像", "thumbs/1.jpg", 321, true, jpeg)));
            assertEquals(GalleryZipStore.ImportStep.INTERRUPTED,
                assertThrows(GalleryZipStore.ImportFailure.class,
                    () -> store.install(new ByteArrayInputStream(valid), () -> true)).step);
            assertEquals(old.revision(), store.status().revision());
            assertArrayEquals(jpeg, store.read(old.revision(), 1, "image", 0).data());
            assertEquals(1, dir.list().length);
        } finally { store.clear(); }
    }

    @Test public void temporaryZeroByteReadDoesNotRejectValidArchive() throws Exception {
        var store = new GalleryZipStore(privateFiles.getRoot());
        var valid = pack("人像", "thumbs/1.jpg", 100, true, jpeg(100, 64));
        var input = new ByteArrayInputStream(valid) {
            private boolean first = true;
            @Override public int read(byte[] buffer, int offset, int length) {
                if (first) { first = false; return 0; }
                return super.read(buffer, offset, length);
            }
        };
        try { assertEquals(1, store.install(input, () -> false).items().size()); }
        finally { store.clear(); }
    }

    @Test public void blockedWriteReportsStorageFailure() throws Exception {
        var dir = privateFiles.newFolder();
        var destination = new java.io.File(dir, "role-studio-indexed-gallery.zip");
        assertTrue(destination.mkdir()); // Simulate a destination that cannot be atomically replaced.
        var store = new GalleryZipStore(dir);
        var valid = pack("新人像", "thumbs/1.jpg", 100, true, jpeg(100, 64));
        assertEquals(GalleryZipStore.ImportStep.WRITE, failureFor(store, valid));
        assertTrue(destination.isDirectory());
        assertEquals(1, dir.list().length);
    }

    @Test public void supplementsKeepBaseAndResolvePackLocalIdsAfterReload() throws Exception {
        var dir = privateFiles.getRoot();
        var store = new GalleryZipLibrary(dir);
        byte[] baseImage = jpeg(100, 64), supplementImage = jpeg(110, GalleryZipStore.CHUNK + 17);
        byte[] base = pack("主素材", "thumbs/1.jpg", 100, true, baseImage);
        byte[] extra = pack("补充素材", "thumbs/1.jpg", 100, true, supplementImage);
        var first = store.install(new ByteArrayInputStream(base), false, () -> false);
        assertTrue(store.install(new ByteArrayInputStream(base), true, () -> false).duplicate());
        var added = store.install(new ByteArrayInputStream(extra), true, () -> false);
        assertEquals(1, added.imported());
        assertFalse(added.duplicate());
        var combined = added.catalog();
        assertEquals(2, combined.items().size());
        assertTrue(combined.baseInstalled());
        assertEquals(1, combined.supplementCount());
        int extraId = combined.items().get(1).id();
        assertNotEquals(1, extraId);
        assertThrows(IOException.class, () -> store.read(first.catalog().revision(), 1, "image", 0));
        assertArrayEquals(baseImage, store.read(combined.revision(), 1, "image", 0).data());
        var part = store.read(combined.revision(), extraId, "image", 0);
        assertEquals(Integer.valueOf(GalleryZipStore.CHUNK), part.nextOffset());
        assertArrayEquals(Arrays.copyOf(supplementImage, GalleryZipStore.CHUNK), part.data());
        var duplicate = store.install(new ByteArrayInputStream(extra), true, () -> false);
        assertTrue(duplicate.duplicate());
        assertEquals(combined.revision(), duplicate.catalog().revision());
        assertEquals(0, duplicate.imported());
        var reopened = new GalleryZipLibrary(dir);
        var afterRestart = reopened.status();
        assertEquals(extraId, reopened.page(afterRestart.revision(), 0).get(1).id());
        var replacement = pack("新主素材", "thumbs/1.jpg", 100, true, baseImage);
        var replaced = reopened.install(new ByteArrayInputStream(replacement), false, () -> false).catalog();
        assertEquals("新主素材", replaced.items().get(0).name());
        assertEquals("补充素材", replaced.items().get(1).name());
        reopened.clear(false);
        assertFalse(reopened.status().baseInstalled());
        assertEquals(1, reopened.status().items().size());
        reopened.clear(true);
        assertNull(reopened.status());
    }

    @Test public void rejectedSupplementDoesNotModifyBaseOrPreviouslyInstalledSupplement() throws Exception {
        var dir = privateFiles.getRoot();
        var store = new GalleryZipLibrary(dir);
        var base = pack("主素材", "thumbs/1.jpg", 100, true, jpeg(100, 64));
        var extra = pack("补充素材", "thumbs/1.jpg", 100, true, jpeg(110, 64));
        store.install(new ByteArrayInputStream(base), false, () -> false);
        var prior = store.install(new ByteArrayInputStream(extra), true, () -> false).catalog();
        var failure = assertThrows(GalleryZipStore.ImportFailure.class, () ->
            store.install(new ByteArrayInputStream(Arrays.copyOf(extra, extra.length - 1)), true, () -> false));
        assertEquals(GalleryZipStore.ImportStep.ARCHIVE, failure.step);
        assertEquals(prior.revision(), store.status().revision());
        store.clear(true);
        assertTrue(store.status().baseInstalled());
        assertEquals("主素材", store.status().items().get(0).name());
        store.clear(false);
    }

    private static GalleryZipStore.ImportStep failureFor(GalleryZipStore store, byte[] data) {
        return assertThrows(GalleryZipStore.ImportFailure.class,
            () -> store.install(new ByteArrayInputStream(data), () -> false)).step;
    }
}
