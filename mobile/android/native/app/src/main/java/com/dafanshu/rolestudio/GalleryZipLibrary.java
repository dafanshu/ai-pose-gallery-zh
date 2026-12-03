package com.dafanshu.rolestudio;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.zip.ZipFile;

/** One replaceable base plus independent, immutable ZIP supplements. Nothing is extracted. */
final class GalleryZipLibrary {
    private static final Object LOCK = new Object();
    static final int MAX_PACKS = 8, MAX_ITEMS_PER_PACK = 1000;
    static final long MAX_PACK_BYTES = 256L * 1024 * 1024;
    private static final String BASE_NAME = "role-studio-indexed-gallery.zip";
    private final GalleryZipStore base;
    private final File files, supplements;
    private Catalog cached;
    private record Source(File archive, int localId) {}
    record Catalog(String revision, List<GalleryZipStore.Item> items, boolean baseInstalled,
                   int supplementCount, String baseRevision, List<File> files, Map<Integer, Source> sources) {}
    record ImportResult(Catalog catalog, int imported, boolean duplicate) {}

    GalleryZipLibrary(File files) {
        this.files = files;
        base = new GalleryZipStore(files);
        supplements = new File(files, "role-studio-gallery-supplements");
    }

    private List<File> archives() throws IOException {
        if (!supplements.exists()) return Collections.emptyList();
        File[] entries = supplements.listFiles((dir, name) -> name.matches("[0-9a-f]{64}\\.zip"));
        if (entries == null || entries.length > MAX_PACKS) throw new IOException("Invalid supplement storage");
        Arrays.sort(entries);
        return Arrays.asList(entries);
    }

    Catalog status() throws IOException {
        synchronized (LOCK) {
            var primary = base.status();
            var files = archives();
            if (primary == null && files.isEmpty()) return null;
            String baseRevision = primary == null ? "" : primary.revision();
            if (cached != null && cached.baseRevision.equals(baseRevision) && cached.files.equals(files)) return cached;
            var items = new ArrayList<GalleryZipStore.Item>();
            var sources = new HashMap<Integer, Source>();
            if (primary != null) items.addAll(primary.items());
            int pack = 0;
            for (File file : files) {
                GalleryZipStore.preflight(file);
                try (var zip = new ZipFile(file)) {
                    var index = GalleryZipStore.inspect(zip, false, () -> false);
                    if (index.items().size() > MAX_ITEMS_PER_PACK) throw new IOException("Oversize supplement");
                    for (var row : index.items()) {
                        int id = GalleryZipStore.MAX_ITEMS + pack * MAX_ITEMS_PER_PACK + row.id();
                        items.add(new GalleryZipStore.Item(id, row.slot(), row.name(), row.tags()));
                        sources.put(id, new Source(file, row.id()));
                    }
                    pack++;
                }
            }
            return cached = new Catalog(UUID.randomUUID().toString(), Collections.unmodifiableList(items), primary != null,
                files.size(), baseRevision, Collections.unmodifiableList(files), Collections.unmodifiableMap(sources));
        }
    }

    ImportResult install(InputStream input, boolean supplement, GalleryZipStore.Stopped stopped) throws IOException {
        synchronized (LOCK) {
            if (!supplement) {
                // Check the supplemental archives before replacing anything.
                var files = archives();
                if (!files.isEmpty()) status();
                var installed = base.install(input, stopped);
                cached = null;
                return new ImportResult(status(), installed.items().size(), false);
            }
            if (input == null) throw new GalleryZipStore.ImportFailure(GalleryZipStore.ImportStep.READ, null);
            var step = GalleryZipStore.ImportStep.WRITE;
            File staged = null;
            try {
                if (!supplements.isDirectory() && !supplements.mkdir()) throw new IOException("Cannot create supplement storage");
                staged = File.createTempFile("role-studio-gallery-stage-", ".tmp", files);
                GalleryZipStore.stage(input, staged, stopped, MAX_PACK_BYTES);
                step = GalleryZipStore.ImportStep.ARCHIVE;
                GalleryZipStore.preflight(staged);
                var digest = hash(staged, stopped);
                var target = new File(supplements, digest + ".zip");
                var primaryFile = new File(files, BASE_NAME);
                var before = status();
                if ((target.isFile() && target.length() == staged.length() && digest.equals(hash(target, stopped)))
                    || (primaryFile.isFile() && primaryFile.length() == staged.length() && digest.equals(hash(primaryFile, stopped))))
                    return new ImportResult(before, 0, true);
                if (archives().size() >= MAX_PACKS)
                    throw new GalleryZipStore.ImportFailure(GalleryZipStore.ImportStep.SUPPLEMENT_LIMIT, null);
                int count;
                try (var zip = new ZipFile(staged)) {
                    step = GalleryZipStore.ImportStep.CONTENT;
                    if (zip.size() > 1 + 2 * MAX_ITEMS_PER_PACK)
                        throw new GalleryZipStore.ImportFailure(GalleryZipStore.ImportStep.SUPPLEMENT_LIMIT, null);
                    count = GalleryZipStore.inspect(zip, true, stopped).items().size();
                }
                step = GalleryZipStore.ImportStep.WRITE;
                GalleryZipStore.checkStopped(stopped);
                if (!staged.renameTo(target)) throw new IOException("Cannot install supplement");
                cached = null;
                return new ImportResult(status(), count, false);
            } catch (GalleryZipStore.ImportFailure failure) {
                throw failure;
            } catch (IOException | RuntimeException failure) {
                throw new GalleryZipStore.ImportFailure(step, failure);
            } finally {
                if (staged != null) staged.delete();
            }
        }
    }

    private static String hash(File file, GalleryZipStore.Stopped stopped) throws IOException {
        MessageDigest digest;
        try { digest = MessageDigest.getInstance("SHA-256"); }
        catch (NoSuchAlgorithmException impossible) { throw new AssertionError(impossible); }
        try (var in = new FileInputStream(file)) {
            byte[] buffer = new byte[64 * 1024];
            for (int n; (n = in.read(buffer)) != -1;) {
                GalleryZipStore.checkStopped(stopped);
                digest.update(buffer, 0, n);
            }
        }
        StringBuilder hex = new StringBuilder(64);
        for (byte b : digest.digest()) {
            hex.append(Character.forDigit((b & 255) >> 4, 16));
            hex.append(Character.forDigit(b & 15, 16));
        }
        return hex.toString();
    }

    private Catalog at(String revision) throws IOException {
        var catalog = status();
        if (catalog == null || !catalog.revision.equals(revision)) throw new IOException("Gallery changed");
        return catalog;
    }

    List<GalleryZipStore.Item> page(String revision, Integer offset) throws IOException {
        synchronized (LOCK) {
            var rows = at(revision).items;
            if (offset == null || offset < 0 || offset >= rows.size()) throw new IOException("Invalid page");
            return rows.subList(offset, Math.min(offset + GalleryZipStore.PAGE, rows.size()));
        }
    }

    GalleryZipStore.Part read(String revision, Integer id, String kind, Integer offset) throws IOException {
        synchronized (LOCK) {
            var catalog = at(revision);
            if (id == null || !("thumb".equals(kind) || "image".equals(kind)) || offset == null ||
                offset < 0 || offset % GalleryZipStore.CHUNK != 0) throw new IOException("Invalid gallery image");
            var source = catalog.sources.get(id);
            if (source == null) return base.read(catalog.baseRevision, id, kind, offset);
            try (var zip = new ZipFile(source.archive)) {
                return GalleryZipStore.readPart(zip, source.localId, kind, offset);
            }
        }
    }

    void clear(boolean supplement) throws IOException {
        synchronized (LOCK) {
            cached = null;
            if (!supplement) { base.clear(); return; }
            for (File archive : archives()) if (!archive.delete()) throw new IOException("Cannot remove supplement");
        }
    }
}
