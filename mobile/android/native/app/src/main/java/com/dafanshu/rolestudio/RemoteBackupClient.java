package com.dafanshu.rolestudio;

import java.io.IOException;
import java.io.InputStream;
import java.net.Proxy;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.Locale;
import java.util.concurrent.TimeUnit;
import okhttp3.HttpUrl;
import okhttp3.MediaType;
import okhttp3.MultipartBody;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import org.json.JSONArray;
import org.json.JSONObject;

final class RemoteBackupClient {
    private static final MediaType JSON = MediaType.get("application/json");
    private static final int META_LIMIT = 512 * 1024;
    static final int IMAGE_LIMIT = 16 * 1024 * 1024;
    private static final String UUID = "[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}";
    private static final String HASH = "[a-f0-9]{64}";
    private static final OkHttpClient HTTP = new OkHttpClient.Builder().proxy(Proxy.NO_PROXY)
        .followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false)
        .connectTimeout(10, TimeUnit.SECONDS).callTimeout(60, TimeUnit.SECONDS).build();

    static HttpUrl origin(String value, boolean allowPlainHttp) {
        var url = value == null || value.length() > 350 || value.indexOf('\\') >= 0 ? null : HttpUrl.parse(value.trim());
        if (url == null || !value.trim().matches("(?i)https?://[^/?#@]+/?")
            || !url.encodedPath().equals("/") || url.query() != null || url.fragment() != null)
            throw new IllegalArgumentException("请输入服务地址，例如 https://backup.example.com:8443，不带 API 路径。");
        if (!url.isHttps() && (!allowPlainHttp || !literalAddress(url.host())))
            throw new IllegalArgumentException("HTTP 请填写 IP 地址并明确允许明文连接；无需配置 HTTPS。");
        return url;
    }

    private static boolean literalAddress(String host) {
        if (host.indexOf(':') >= 0) return true; // OkHttp already validates IPv6 literals.
        if (!host.matches("(?:[0-9]{1,3}\\.){3}[0-9]{1,3}")) return false;
        var parts = host.split("\\.");
        for (String part : parts) if (Integer.parseInt(part) > 255 || (part.length() > 1 && part.charAt(0) == '0')) return false;
        return true;
    }

    static boolean validId(String id) { return id != null && id.matches(UUID); }
    private static boolean validHash(String hash) { return hash != null && hash.matches(HASH); }
    static String sha256(byte[] bytes) throws Exception {
        var hash = MessageDigest.getInstance("SHA-256").digest(bytes);
        var hex = new StringBuilder();
        for (byte b : hash) hex.append(String.format(Locale.ROOT, "%02x", b & 255));
        return hex.toString();
    }
    private static boolean raster(byte[] bytes, String mime) {
        return "image/jpeg".equals(mime) ? bytes.length >= 3 && (bytes[0] & 255) == 255 && (bytes[1] & 255) == 216 && (bytes[2] & 255) == 255
            : "image/png".equals(mime) && bytes.length >= 8 && java.util.Arrays.equals(java.util.Arrays.copyOf(bytes, 8),
                new byte[]{(byte) 137, 80, 78, 71, 13, 10, 26, 10});
    }
    static final class Failure extends IOException {
        final String code;
        final long retryAt;
        Failure(String code, String message, long retryAt) { super(message); this.code = code; this.retryAt = retryAt; }
    }
    private static Failure format() { return new Failure("BACKUP_FORMAT", "备份服务响应与 v1 约定不符，未确认备份成功。", 0); }

    static long retryAt(String value, long now) {
        if (value == null) return 0;
        try { return Math.addExact(now, Math.multiplyExact(Long.parseLong(value), 1000L)); }
        catch (ArithmeticException | NumberFormatException ignored) {
            try { return ZonedDateTime.parse(value, DateTimeFormatter.RFC_1123_DATE_TIME).toInstant().toEpochMilli(); }
            catch (Exception invalid) { return 0; }
        }
    }

    private static void check(Response response, boolean upload) throws Failure {
        int status = response.code();
        if (status == 200 || (upload && status == 201)) return;
        boolean retry = status == 429 || status >= 500 && status <= 599;
        String label = switch (status) {
            case 401, 403 -> "请检查备份 Token 是否正确及有相应权限。";
            case 404 -> "接口或记录不存在，请检查服务地址及 v1 接口。";
            case 409 -> "备份 ID 内容冲突，远端记录未被覆盖。";
            case 413 -> "备份内容超过服务端上限，未压缩原图。";
            case 415, 422 -> "服务端拒绝图片格式、元数据或校验值。";
            case 429 -> "备份服务暂时限流。";
            default -> status >= 300 && status < 400 ? "备份不跟随重定向，请填写最终服务地址。" : "备份服务请求失败。";
        };
        throw new Failure(retry ? "BACKUP_RETRY" : "BACKUP_HTTP_" + status, "HTTP " + status + "：" + label,
            retry ? retryAt(response.header("Retry-After"), System.currentTimeMillis()) : 0);
    }

    static Request.Builder request(HttpUrl origin, String token, String id, boolean result, String cursor) {
        var url = origin.newBuilder().addPathSegments("api/v1/role-studio/backups");
        if (id != null) {
            if (!validId(id)) throw new IllegalArgumentException("无效的备份 ID。");
            url.addPathSegment(id);
            if (result) url.addPathSegment("result");
        } else {
            url.addQueryParameter("limit", "20");
            if (cursor != null) {
                if (cursor.length() > 4096) throw new IllegalArgumentException("分页游标无效。");
                url.addQueryParameter("cursor", cursor);
            }
        }
        return new Request.Builder().url(url.build()).header("Authorization", "Bearer " + token);
    }

    private static byte[] bounded(InputStream input, int limit) throws IOException {
        var out = new java.io.ByteArrayOutputStream(Math.min(limit, 16384));
        byte[] buffer = new byte[16384];
        int read;
        while ((read = input.read(buffer, 0, Math.min(buffer.length, limit - out.size() + 1))) != -1) {
            if (out.size() + read > limit) throw format();
            out.write(buffer, 0, read);
        }
        return out.toByteArray();
    }
    private static JSONObject json(Response response, int limit) throws IOException {
        if (response.body() == null) throw format();
        byte[] content = bounded(response.body().byteStream(), limit);
        try { return new JSONObject(new String(content, StandardCharsets.UTF_8)); }
        catch (Exception failure) { throw format(); }
    }
    static JSONObject list(HttpUrl origin, String token, String cursor) throws Exception {
        try (var response = HTTP.newCall(request(origin, token, null, false, cursor).get().build()).execute()) {
            check(response, false);
            var body = json(response, META_LIMIT);
            JSONArray items = body.optJSONArray("items");
            if (items == null || items.length() > 20 || !body.has("nextCursor") ||
                !body.isNull("nextCursor") && !(body.opt("nextCursor") instanceof String)) throw format();
            for (int i = 0; i < items.length(); i++) {
                var item = items.optJSONObject(i);
                if (item == null || !validId(item.optString("backupId"))) throw format();
            }
            return body;
        }
    }

    static JSONObject detail(HttpUrl origin, String token, String id) throws Exception {
        try (var response = HTTP.newCall(request(origin, token, id, false, null).get().build()).execute()) {
            check(response, false);
            var body = json(response, META_LIMIT + 8192);
            if (!id.equals(body.optString("backupId")) || body.optJSONObject("metadata") == null) throw format();
            return body;
        }
    }

    static Request uploadRequest(HttpUrl origin, String token, String id, JSONObject metadata, String mime, byte[] bytes, boolean overwrite) throws Exception {
        if (!validId(id) || metadata.optInt("schemaVersion") != 1 || !id.equals(metadata.optString("historyId"))
            || !(switch (metadata.optString("source")) { case "studio", "studio2", "studio3" -> true; default -> false; })
            || metadata.optJSONObject("generation") == null || bytes.length > IMAGE_LIMIT || !raster(bytes, mime))
            throw new IllegalArgumentException("备份格式不受支持。");
        metadata.put("result", new JSONObject().put("mimeType", mime).put("sizeBytes", bytes.length).put("sha256", sha256(bytes)));
        var encoded = metadata.toString().getBytes(StandardCharsets.UTF_8);
        if (encoded.length > META_LIMIT) throw new IllegalArgumentException("表单快照超过 512 KiB，未上传。");
        var parts = new MultipartBody.Builder().setType(MultipartBody.FORM)
            .addFormDataPart("metadata", "metadata.json", RequestBody.create(encoded, JSON))
            .addFormDataPart("result", "result." + ("image/png".equals(mime) ? "png" : "jpg"), RequestBody.create(bytes, MediaType.get(mime)))
            .build();
        var request = request(origin, token, id, false, null).put(parts).build();
        return overwrite ? request.newBuilder().url(request.url().newBuilder().addQueryParameter("overwrite", "true").build()).build() : request;
    }

    static void upload(HttpUrl origin, String token, String id, JSONObject metadata, String mime, byte[] bytes) throws Exception {
        upload(origin, token, id, metadata, mime, bytes, false);
    }

    static void upload(HttpUrl origin, String token, String id, JSONObject metadata, String mime, byte[] bytes, boolean overwrite) throws Exception {
        var request = uploadRequest(origin, token, id, metadata, mime, bytes, overwrite);
        String hash = metadata.getJSONObject("result").getString("sha256");
        try (var response = HTTP.newCall(request).execute()) {
            check(response, true);
            var ack = json(response, 8192);
            if (!id.equals(ack.optString("backupId")) || !"stored".equals(ack.optString("status"))
                || !hash.equals(ack.optString("resultSha256"))) throw format();
            try { Instant.parse(ack.getString("storedAt")); }
            catch (Exception invalid) { throw format(); }
        }
    }

    static StudioImages.Encoded download(HttpUrl origin, String token, String id) throws Exception {
        return download(origin, token, id, null);
    }

    static StudioImages.Encoded download(HttpUrl origin, String token, String id, String previewRevision) throws Exception {
        var metadata = detail(origin, token, id).getJSONObject("metadata");
        var result = metadata.optJSONObject("result");
        if (result == null) throw format();
        var expectedHash = result.optString("sha256");
        var mime = result.optString("mimeType");
        int size = result.optInt("sizeBytes");
        if (!validHash(expectedHash) || size <= 0 || size > IMAGE_LIMIT
            || !("image/png".equals(mime) || "image/jpeg".equals(mime))) throw format();
        if (previewRevision != null && !previewRevision.equals(expectedHash))
            throw new Failure("BACKUP_CHANGED", "这条备份的图片已更新，请刷新列表后再预览。", 0);
        try (var response = HTTP.newCall(request(origin, token, id, true, null)
            .header("Accept", mime).header("Accept-Encoding", "identity").get().build()).execute()) {
            check(response, false);
            var body = response.body();
            if (body == null || !mime.equals(response.header("Content-Type"))
                || (body.contentLength() >= 0 && body.contentLength() != size)) throw format();
            var bytes = bounded(body.byteStream(), size);
            if (bytes.length != size || !raster(bytes, mime) || !expectedHash.equals(sha256(bytes)))
                throw new Failure("BACKUP_CHECKSUM", "下载的原图校验不一致，未保存。", 0);
            return new StudioImages.Encoded(bytes, mime);
        }
    }
}
