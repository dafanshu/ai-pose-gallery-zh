package com.dafanshu.rolestudio;

import java.io.IOException;
import com.getcapacitor.JSObject;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Iterator;
import java.util.List;
import java.util.concurrent.TimeUnit;
import okhttp3.Authenticator;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.ResponseBody;
import okio.BufferedSink;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** On-demand input classification. Never calls an image generation endpoint. */
final class OpenAiModeration {
    private static final String ENDPOINT = "https://api.openai.com/v1/moderations";
    static final String MODEL = "omni-moderation-latest";
    private static final int MAX_RESPONSE = 64 * 1024;
    private static final String START = "{\"model\":\"" + MODEL + "\",\"input\":[{\"type\":\"text\",\"text\":";
    private static final String IMAGE = ",{\"type\":\"image_url\",\"image_url\":{\"url\":\"";
    private static final String CLIENT_END = "]}";
    private static final OkHttpClient CLIENT = new OkHttpClient.Builder()
        .followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false)
        .authenticator(Authenticator.NONE).proxyAuthenticator(Authenticator.NONE)
        .connectTimeout(10, TimeUnit.SECONDS).callTimeout(45, TimeUnit.SECONDS).build();

    private OpenAiModeration() {}

    static boolean validForm(String prompt, int count) {
        return prompt != null && !prompt.trim().isEmpty() && prompt.length() <= 32000
            && count >= 1 && count <= OpenAiImageEdits.MAX_REFERENCES;
    }

    // The bridge has already validated these strings as bounded PNG/JPEG base64, with no JSON control characters.
    static Request buildRequest(String key, String prompt, List<String> localImages) {
        String text = JSONObject.quote(prompt);
        long length = START.length() + text.getBytes(StandardCharsets.UTF_8).length + 1 + CLIENT_END.length();
        for (String image : localImages) length += IMAGE.length() + image.length() + 3L;
        final long bodyLength = length;
        var body = new RequestBody() {
            @Override public MediaType contentType() { return MediaType.get("application/json"); }
            @Override public long contentLength() { return bodyLength; }
            @Override public boolean isOneShot() { return true; }
            @Override public void writeTo(BufferedSink sink) throws IOException {
                sink.writeUtf8(START).writeUtf8(text).writeByte('}');
                for (String image : localImages) {
                    sink.writeUtf8(IMAGE);
                    // Don't construct a second whole-request string or a whole-image UTF-8 byte array.
                    for (int i = 0; i < image.length(); i += 8192)
                        sink.writeUtf8(image, i, Math.min(image.length(), i + 8192));
                    sink.writeUtf8("\"}}");
                }
                sink.writeUtf8(CLIENT_END);
            }
        };
        return new Request.Builder().url(ENDPOINT).header("Authorization", "Bearer " + key)
            .header("Accept", "application/json").post(body).build();
    }

    static JSONObject check(String key, String prompt, List<String> images) throws OpenAiImageEdits.Failure {
        long startedAt = System.currentTimeMillis();
        try (var response = CLIENT.newCall(buildRequest(key, prompt, images)).execute()) {
            int status = response.code();
            String requestId = OpenAiImageEdits.diagnosticToken(response.header("x-request-id"), key, prompt);
            if (!response.isSuccessful()) {
                String reason = switch (status) {
                    case 401, 403 -> "请检查 OpenAI Key 是否有审核接口权限。";
                    case 413 -> "审核接口未接受这组图片的大小；没有跳过任何图片。";
                    case 429 -> "审核服务限制了本次调用，请稍后手动再试。";
                    default -> status >= 500 ? "审核服务暂不可用。" : "审核请求未成功，未返回分类结果。";
                };
                JSONObject error = null;
                try {
                    String json = readBounded(response.body());
                    if (json != null) error = new JSONObject(json).optJSONObject("error");
                } catch (IOException | JSONException ignored) {
                    // Still report the original HTTP status and request ID.
                }
                var diagnostics = httpDiagnostics(status, startedAt, images.size(), requestId, error, key, prompt);
                throw new OpenAiImageEdits.Failure("MODERATION_HTTP_" + status,
                    "OpenAI 审核 HTTP " + status + "。" + reason + (requestId.isEmpty() ? "" : " Request ID：" + requestId),
                    diagnostics);
            }
            String json = readBounded(response.body());
            if (json == null) throw badResponse();
            return parseReport(new JSONObject(json), requestId, key, prompt);
        } catch (JSONException invalid) {
            throw badResponse();
        } catch (IOException failure) {
            throw new OpenAiImageEdits.Failure("MODERATION_NETWORK", "连接中断或超时，未自动重试。");
        }
    }

    private static String readBounded(ResponseBody body) throws IOException {
        if (body == null || body.contentLength() > MAX_RESPONSE) return null;
        try (var stream = body.byteStream(); var buffer = new ByteArrayOutputStream()) {
            byte[] chunk = new byte[4096];
            int n;
            while ((n = stream.read(chunk)) != -1) {
                if (buffer.size() + n > MAX_RESPONSE) return null;
                buffer.write(chunk, 0, n);
            }
            return new String(buffer.toByteArray(), StandardCharsets.UTF_8);
        }
    }

    static JSObject httpDiagnostics(int status, long startedAt, int imageCount, String requestId,
                                    JSONObject error, String key, String prompt) {
        var result = new JSObject().put("endpoint", "/v1/moderations").put("model", MODEL)
            .put("httpStatus", status).put("startedAt", startedAt).put("imageCount", imageCount);
        if (requestId.matches("req_[A-Za-z0-9_-]{1,70}")) result.put("requestId", requestId);
        if (error != null) {
            putErrorToken(result, "errorCode", error.opt("code"), "[A-Za-z0-9_-]{1,72}", key, prompt);
            putErrorToken(result, "errorType", error.opt("type"), "[A-Za-z0-9_-]{1,72}", key, prompt);
            putErrorToken(result, "param", error.opt("param"),
                "(?:input|model)(?:[.][A-Za-z_][A-Za-z0-9_]{0,30}|[.][0-9]{1,3}|\\[[0-9]{1,3}\\]){0,5}", key, prompt);
        }
        return result;
    }

    private static void putErrorToken(JSObject result, String label, Object value, String pattern, String key, String prompt) {
        String token = OpenAiImageEdits.diagnosticToken(value, key, prompt);
        if (token.matches(pattern) && !token.regionMatches(true, 0, "sk-", 0, 3)) result.put(label, token);
    }

    static JSONObject parseReport(JSONObject response, String requestId, String key, String prompt) throws JSONException {
        var results = response.getJSONArray("results");
        // One combined input must have one verdict, not one verdict per image.
        if (results.length() != 1) throw new JSONException("Expected one combined result");
        var result = results.getJSONObject(0);
        if (!(result.opt("flagged") instanceof Boolean flagged)) throw new JSONException("Missing boolean verdict");
        String model = OpenAiImageEdits.diagnosticToken(response.opt("model"), key, prompt);
        if (model.isEmpty()) throw new JSONException("Missing model");
        return new JSONObject().put("model", model).put("flagged", flagged)
            .put("id", OpenAiImageEdits.diagnosticToken(response.opt("id"), key, prompt))
            .put("requestId", requestId)
            .put("categories", map(result.getJSONObject("categories"), "flag", key, prompt))
            .put("category_scores", map(result.getJSONObject("category_scores"), "score", key, prompt))
            .put("category_applied_input_types", map(result.getJSONObject("category_applied_input_types"), "types", key, prompt));
    }

    private static JSONObject map(JSONObject input, String kind, String key, String prompt) throws JSONException {
        var output = new JSONObject();
        if (input.length() > 128) throw new JSONException("Too many categories");
        for (Iterator<String> it = input.keys(); it.hasNext();) {
            String category = it.next();
            if (!category.matches("[a-z][a-z0-9_/-]{0,63}") || OpenAiImageEdits.diagnosticToken(category, key, prompt).isEmpty()) continue;
            Object value = input.opt(category);
            if ("flag".equals(kind) && value instanceof Boolean) output.put(category, value);
            else if ("score".equals(kind) && value instanceof Number number && number.doubleValue() >= 0 && number.doubleValue() <= 1)
                output.put(category, number.doubleValue());
            else if ("types".equals(kind) && value instanceof JSONArray array) {
                var types = new JSONArray();
                for (int i = 0; i < Math.min(array.length(), 2); i++) {
                    String item = array.optString(i);
                    if ("text".equals(item) || "image".equals(item)) types.put(item);
                }
                output.put(category, types);
            }
        }
        return output;
    }

    private static OpenAiImageEdits.Failure badResponse() {
        return new OpenAiImageEdits.Failure("MODERATION_RESPONSE", "审核服务未返回可用的联合报告。");
    }
}
