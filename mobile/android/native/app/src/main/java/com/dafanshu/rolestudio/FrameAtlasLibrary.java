package com.dafanshu.rolestudio;

import java.io.*;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;
import org.json.JSONArray;
import org.json.JSONObject;
import org.json.JSONTokener;

/** Local, read-only Frame Atlas data. Never executes atlas.js or extracts paths to disk. */
final class FrameAtlasLibrary {
    static final long MAX_ARCHIVE = 64L * 1024 * 1024;
    static final int MAX_IMAGE = 6 * 1024 * 1024, CHUNK = 192 * 1024;
    private static final Object LOCK = new Object();
    private final File destination;
    private Index cached;
    record Index(String revision, JSONArray items, Map<String,String> images) {}
    record Part(byte[] bytes, Integer nextOffset, String mime) {}

    FrameAtlasLibrary(File dir) {
        destination = new File(dir, "role-studio-local-frame-atlas.zip");
    }

    Index status() throws Exception {
        synchronized (LOCK) {
            if (!destination.isFile()) { cached = null; return null; }
            if (cached == null) try (ZipFile zip = new ZipFile(destination)) {
                cached = inspect(zip, digest(destination), false);
            }
            return cached;
        }
    }

    Index install(InputStream in, GalleryZipStore.Stopped stopped) throws Exception {
        if (in == null) throw new IOException("No file");
        synchronized (LOCK) {
            File staged = File.createTempFile("frame-atlas-stage-", ".tmp", destination.getParentFile());
            try {
                // Bounded copy, no extraction. Previous archive remains intact if parsing fails.
                GalleryZipStore.stage(in, staged, stopped, MAX_ARCHIVE);
                Index index;
                try (ZipFile zip = new ZipFile(staged)) {
                    index = inspect(zip, digest(staged), true);
                }
                GalleryZipStore.checkStopped(stopped);
                if (!staged.renameTo(destination)) throw new IOException("Install failed");
                cached = index;
                return index;
            } finally { staged.delete(); }
        }
    }

    void clear() throws IOException {
        synchronized (LOCK) {
            if (destination.isFile() && !destination.delete()) throw new IOException("Remove failed");
            cached = null;
        }
    }

    Part read(String revision, String path, Integer offset) throws Exception {
        synchronized (LOCK) {
            Index index = status();
            if (index == null || !index.revision.equals(revision) || path == null ||
                !index.images.containsKey(path) || offset == null || offset < 0 || offset % CHUNK != 0)
                throw new IOException("Invalid image request");
            try (ZipFile zip = new ZipFile(destination)) {
                ZipEntry entry = zip.getEntry(path);
                bound(entry, MAX_IMAGE);
                if (offset >= entry.getSize()) throw new IOException("Invalid offset");
                try (InputStream in = zip.getInputStream(entry)) {
                    for (long skipped = 0; skipped < offset;) {
                        long n = in.skip(offset - skipped);
                        if (n > 0) skipped += n;
                        else if (in.read() != -1) skipped++;
                        else throw new IOException("Short image");
                    }
                    int length = (int) Math.min(CHUNK, entry.getSize() - offset);
                    byte[] bytes = new byte[length];
                    for (int pos=0; pos<length;) {
                        int n = in.read(bytes, pos, length-pos);
                        if (n <= 0) throw new IOException("Short image");
                        pos += n;
                    }
                    int end = offset + length;
                    return new Part(bytes, end < entry.getSize() ? end : null, index.images.get(path));
                }
            }
        }
    }

    static Index inspect(ZipFile zip, String revision, boolean validateImages) throws Exception {
        if (zip.size() < 2 || zip.size() > 500) throw new IOException("Wrong archive");
        Set<String> paths = new HashSet<>();
        String manifest = null;
        Enumeration<? extends ZipEntry> entries = zip.entries();
        while (entries.hasMoreElements()) {
            ZipEntry entry = entries.nextElement();
            String name = entry.getName();
            // Reject ambiguous and traversal-style ZIP member names. Nothing is unpacked.
            if (name.startsWith("/") || name.contains("\\") || name.contains(":") || name.indexOf(0) >= 0 ||
                Arrays.asList(name.split("/")).contains("..") || !paths.add(name)) throw new IOException("Unsafe ZIP path");
            if (!entry.isDirectory() && name.matches("(?:[^/]+/)?atlas\\.js")) {
                if (manifest != null) throw new IOException("Multiple atlases");
                manifest = name;
            }
        }
        if (manifest == null) throw new IOException("Missing atlas.js");
        String root = manifest.substring(0, manifest.length() - "atlas.js".length());
        byte[] js = bytes(zip, zip.getEntry(manifest), 2 * 1024 * 1024);
        String serialized = StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(js)).toString().trim();
        if (!serialized.startsWith("const ATLAS") || !serialized.endsWith(";")) throw new IOException("Not Frame Atlas");
        int eq = serialized.indexOf('=');
        if (eq < 0 || !serialized.substring(0, eq).trim().equals("const ATLAS")) throw new IOException("Invalid atlas statement");
        JSONTokener tok = new JSONTokener(serialized.substring(eq + 1, serialized.length() - 1));
        Object result = tok.nextValue();
        if (!(result instanceof JSONArray array) || tok.nextClean() != 0 || array.length() < 1 || array.length() > 128)
            throw new IOException("Invalid catalogue");
        JSONArray normalized = new JSONArray();
        Set<String> ids = new HashSet<>();
        Map<String,String> images = new LinkedHashMap<>();
        long total = 0;
        for (int i=0; i<array.length(); i++) {
            JSONObject row = array.getJSONObject(i);
            String id = text(row, "id", 40, true);
            if (!id.matches("[A-Za-z0-9_-]+") || !ids.add(id)) throw new IOException("Invalid ID");
            JSONObject item = new JSONObject().put("id", id)
                .put("name",text(row,"name",120,true)).put("category",text(row,"category",80,true))
                .put("en",text(row,"en",160,false)).put("note",text(row,"note",4000,false))
                .put("caption",text(row,"caption",200,false)).put("style",text(row,"style",32000,true))
                .put("video",text(row,"video",32000,false)).put("negative",text(row,"negative",32000,false))
                .put("keys",strings(row,"keys",32,200)).put("colors",strings(row,"colors",32,20))
                .put("scenes",strings(row,"scenes",16,32000));
            JSONArray raw = row.getJSONArray("images");
            if (raw.length() < 1 || raw.length() > 16 || item.getJSONArray("scenes").length() != raw.length())
                throw new IOException("Scene and image count mismatch");
            JSONArray picture = new JSONArray();
            for (int n=0; n<raw.length(); n++) {
                JSONObject img = raw.getJSONObject(n);
                JSONObject image = new JSONObject();
                for (String kind : List.of("src", "thumb")) {
                    String rel = text(img,kind,200,true);
                    if (!rel.matches("images/[A-Za-z0-9_-]+\\.(?:webp|png|jpg|jpeg)")) throw new IOException("Invalid image path");
                    String path = root + rel;
                    ZipEntry entry = zip.getEntry(path);
                    bound(entry, MAX_IMAGE);
                    String mime = rel.endsWith(".webp") ? "image/webp" : rel.endsWith(".png") ? "image/png" : "image/jpeg";
                    if (!images.containsKey(path)) {
                        total += entry.getSize();
                        if (total > MAX_ARCHIVE || images.size() >= 256) throw new IOException("Image budget exceeded");
                        if (validateImages) {
                            byte[] data = bytes(zip, entry, MAX_IMAGE);
                            if (!signature(data, mime)) throw new IOException("Invalid image bytes");
                        }
                        images.put(path,mime);
                    }
                    image.put(kind,path);
                }
                picture.put(image);
            }
            item.put("images",picture);
            normalized.put(item);
        }
        // Bound the bridge metadata payload independently from the archive size.
        if (normalized.toString().length() > 2_000_000) throw new IOException("Catalogue too large");
        return new Index(revision, normalized, Collections.unmodifiableMap(images));
    }

    private static String text(JSONObject obj, String key, int limit, boolean required) throws Exception {
        Object raw = obj.opt(key);
        if (raw == null || raw == JSONObject.NULL) { if (required) throw new IOException("Missing field"); return ""; }
        if (!(raw instanceof String s) || s.length() > limit || (required && s.trim().isEmpty())) throw new IOException("Invalid field");
        return s;
    }
    private static JSONArray strings(JSONObject obj, String key, int count, int limit) throws Exception {
        JSONArray raw = obj.optJSONArray(key);
        if (raw == null) return new JSONArray();
        if (raw.length() > count) throw new IOException("Too many values");
        JSONArray result = new JSONArray();
        for (int i=0; i<raw.length(); i++) {
            Object value = raw.get(i);
            if (!(value instanceof String s) || s.length() > limit) throw new IOException("Invalid value");
            result.put(s);
        }
        return result;
    }
    private static void bound(ZipEntry entry, int limit) throws IOException {
        if (entry == null || entry.isDirectory() || entry.getSize() < 1 || entry.getSize() > limit) throw new IOException("Missing or excessive file");
    }
    private static byte[] bytes(ZipFile zip, ZipEntry entry, int limit) throws IOException {
        bound(entry,limit);
        try (InputStream in = zip.getInputStream(entry); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[32768]; int total=0;
            for (int n; (n=in.read(buffer)) != -1;) {
                if (n <= 0 || n > limit-total) throw new IOException("Oversize");
                total += n; out.write(buffer,0,n);
            }
            if (total != entry.getSize()) throw new IOException("Incomplete file");
            byte[] data = out.toByteArray();
            java.util.zip.CRC32 crc = new java.util.zip.CRC32(); crc.update(data);
            if (crc.getValue() != entry.getCrc()) throw new IOException("CRC mismatch");
            return data;
        }
    }
    private static boolean signature(byte[] b, String mime) {
        if (b.length < 12) return false;
        if ("image/png".equals(mime)) return (b[0]&255)==137 && b[1]=='P' && b[2]=='N' && b[3]=='G' && b[4]==13 && b[5]==10 && b[6]==26 && b[7]==10;
        if ("image/jpeg".equals(mime)) return (b[0]&255)==255 && (b[1]&255)==216 && (b[2]&255)==255;
        return b[0]=='R' && b[1]=='I' && b[2]=='F' && b[3]=='F' && b[8]=='W' && b[9]=='E' && b[10]=='B' && b[11]=='P';
    }
    private static String digest(File file) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(file)) {
            byte[] buf = new byte[65536];
            for (int n; (n=in.read(buf)) != -1;) md.update(buf,0,n);
        }
        StringBuilder hex = new StringBuilder();
        for (byte b : md.digest()) hex.append(String.format(Locale.ROOT,"%02x",b&255));
        return hex.toString();
    }
}
