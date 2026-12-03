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

    private static GalleryZipStore.ImportStep failureFor(GalleryZipStore store, byte[] data) {
        return assertThrows(GalleryZipStore.ImportFailure.class,
            () -> store.install(new ByteArrayInputStream(data), () -> false)).step;
    }
}
