package com.dafanshu.rolestudio;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;

final class PersonalUpdateClient {
    static final String PACKAGE_NAME = "com.dafanshu.rolestudio";
    private static final String UPDATE_HOST = "role-studio-download.1091246874.workers.dev";
    private static final URI UPDATE_BASE = URI.create("https://" + UPDATE_HOST + "/");
    static final int MAX_VERSION = 2_100_000_000;
    static final int MAX_APK_BYTES = 64 * 1024 * 1024;
    record Release(int version, int size, String sha256) {}

    static Release parse(String body) throws Exception {
        JSONObject json = new JSONObject(body);
        if (!Integer.valueOf(1).equals(json.get("schema"))
                || !PACKAGE_NAME.equals(json.get("applicationId"))
                || !(json.get("versionCode") instanceof Integer version) || version < 1 || version > MAX_VERSION
                || !(json.get("size") instanceof Integer size) || size < 1 || size > MAX_APK_BYTES
                || !(json.get("sha256") instanceof String sha) || !sha.matches("[a-f0-9]{64}")) {
            throw new IOException("版本清单无效");
        }
        return new Release(version, size, sha);
    }

    static URI manifestUri() { return UPDATE_BASE.resolve("update.json"); }
    static URI apkUri(int version) {
        if (version < 1 || version > MAX_VERSION) throw new IllegalArgumentException("版本号无效");
        return UPDATE_BASE.resolve("role-studio-personal-" + version + ".apk");
    }

    // The installer must never see the same content URI for two different APKs.
    static File verifiedApk(File directory, Release release) {
        if (release.sha256() == null || !release.sha256().matches("[a-f0-9]{64}"))
            throw new IllegalArgumentException("版本摘要无效");
        String name = apkUri(release.version()).getPath().substring(1);
        return new File(new File(new File(directory, "verified"), release.sha256()), name);
    }

    static boolean trusted(URI uri) {
        return "https".equals(uri.getScheme()) && UPDATE_HOST.equalsIgnoreCase(uri.getHost())
                && uri.getUserInfo() == null && (uri.getPort() == -1 || uri.getPort() == 443)
                && uri.getRawQuery() == null && uri.getRawFragment() == null;
    }

    static String hex(byte[] value) {
        char[] chars = "0123456789abcdef".toCharArray();
        StringBuilder result = new StringBuilder(value.length * 2);
        for (byte b : value) result.append(chars[(b & 255) >>> 4]).append(chars[b & 15]);
        return result.toString();
    }

    private static HttpsURLConnection open(URI uri) throws IOException {
        if (!trusted(uri)) throw new IOException("已拦截不受信任的更新地址");
        var conn = (HttpsURLConnection) uri.toURL().openConnection();
        conn.setInstanceFollowRedirects(false);
        conn.setConnectTimeout(12_000);
        conn.setReadTimeout(20_000);
        conn.setUseCaches(false);
        conn.setRequestProperty("User-Agent", "RoleStudio-Android-Updater");
        try {
            int code = conn.getResponseCode();
            if (code == 200) return conn;
            if (code >= 300 && code < 400) throw new IOException("更新地址不应跳转");
            if (code == 403 || code == 429) throw new IOException("更新服务请求受限，请稍后重试");
            if (code == 404) throw new IOException("更新文件暂不可用");
            throw new IOException("更新服务暂不可用（HTTP " + code + "）");
        } catch (IOException | RuntimeException failure) {
            conn.disconnect();
            throw failure;
        }
    }

    private static String read(URI uri, int max) throws IOException {
        var conn = open(uri);
        try (var in = conn.getInputStream(); var out = new ByteArrayOutputStream()) {
            byte[] buf = new byte[4096];
            int n;
            while ((n = in.read(buf)) != -1) {
                if (out.size() + n > max) throw new IOException("版本清单过大");
                out.write(buf, 0, n);
            }
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        } finally { conn.disconnect(); }
    }

    static Release check() throws Exception {
        return parse(read(manifestUri(), 8192));
    }

    static void download(Release release, File file) throws Exception {
        var conn = open(apkUri(release.version));
        long deadline = android.os.SystemClock.elapsedRealtime() + 180_000;
        var digest = MessageDigest.getInstance("SHA-256");
        try {
            if (conn.getContentLengthLong() >= 0 && conn.getContentLengthLong() != release.size)
                throw new IOException("更新包大小不正确");
            try (var in = conn.getInputStream(); var out = new FileOutputStream(file)) {
                byte[] buf = new byte[32768];
                int n, total = 0;
                while ((n = in.read(buf)) != -1) {
                    if (Thread.currentThread().isInterrupted() || android.os.SystemClock.elapsedRealtime() > deadline)
                        throw new IOException("下载已中断或超时");
                    total += n;
                    if (total > release.size) throw new IOException("更新包大小不正确");
                    digest.update(buf, 0, n);
                    out.write(buf, 0, n);
                }
                if (total != release.size || !hex(digest.digest()).equals(release.sha256))
                    throw new IOException("更新包完整性校验失败");
            }
        } finally { conn.disconnect(); }
    }
}
