package com.dafanshu.rolestudio;

import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.util.Arrays;
import java.util.Comparator;

/** Preview JPEGs only. The backup executor serializes access, and this directory is not exported. */
final class RemoteBackupPreviewCache {
    private static final String PREFIX = "data:image/jpeg;base64,";
    private static final int MAX_LENGTH = PREFIX.length() + 1_333_336; // Native preview is bounded to 1 MB binary.
    private static final int MAX_ITEMS = 24;
    private static final String SUFFIX = ".preview";
    interface Loader { String load() throws Exception; }

    static boolean validRevision(String sha) { return sha != null && sha.matches("[0-9a-f]{64}"); }

    static String get(File dir, String binding, String id, String revision, Loader loader) throws Exception {
        if (!validRevision(revision)) return loader.load(); // Older lists without a revision must not serve stale images.
        var target = entry(dir, binding, id, revision);
        String hit = read(target);
        if (hit != null) {
            target.setLastModified(System.currentTimeMillis());
            return hit;
        }
        String preview = loader.load();
        if (valid(preview)) put(dir, target, preview);
        return preview;
    }

    /** A list thumbnail must neither download nor prolong a cache entry's lifetime. */
    static String peek(File dir, String binding, String id, String revision) throws Exception {
        return validRevision(revision) ? read(entry(dir, binding, id, revision)) : null;
    }

    private static File entry(File dir, String binding, String id, String revision) throws Exception {
        var key = RemoteBackupClient.sha256(("preview-v1\0" + binding + "\0" + id + "\0" + revision).getBytes(StandardCharsets.UTF_8));
        return new File(dir, key + SUFFIX);
    }

    private static String read(File target) {
        try {
            if (target.isFile() && target.length() <= MAX_LENGTH) {
                var hit = new String(Files.readAllBytes(target.toPath()), StandardCharsets.US_ASCII);
                if (valid(hit)) return hit;
            }
        } catch (IOException ignored) { /* A damaged or missing cache is a miss. */ }
        return null;
    }

    private static boolean valid(String value) {
        return value != null && value.length() > PREFIX.length() && value.length() <= MAX_LENGTH && value.startsWith(PREFIX);
    }

    private static void put(File dir, File target, String preview) {
        File pending = null;
        try {
            if (!dir.isDirectory() && !dir.mkdirs()) return;
            pending = new File(dir, "pending.tmp");
            Files.write(pending.toPath(), preview.getBytes(StandardCharsets.US_ASCII));
            Files.move(pending.toPath(), target.toPath(), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
            var files = entries(dir);
            if (files == null || files.length <= MAX_ITEMS) return;
            Arrays.sort(files, Comparator.comparingLong(File::lastModified));
            int extra = files.length - MAX_ITEMS;
            for (var file : files) if (!file.equals(target) && file.delete() && --extra == 0) break;
        } catch (IOException ignored) { /* Cache storage must not block preview. */ }
        finally { if (pending != null) pending.delete(); }
    }

    static void clear(File dir) {
        new File(dir, "pending.tmp").delete();
        var files = entries(dir);
        if (files != null) for (var file : files) file.delete();
    }

    private static File[] entries(File dir) {
        return dir.listFiles((folder, name) -> name.endsWith(SUFFIX));
    }
}
