package com.dafanshu.rolestudio;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.List;
import java.util.concurrent.TimeUnit;
import okhttp3.Authenticator;
import okhttp3.MediaType;
import okhttp3.MultipartBody;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import okio.BufferedSink;
import org.json.JSONObject;
import org.json.JSONArray;

final class OpenAiImageEdits {
    private static final String ENDPOINT = "https://api.openai.com/v1/images/edits";
    private static final String GENERATIONS_PATH = "/v1/images/generations";
    static final int MAX_REFERENCES = 6;
    static final int MAX_TOTAL_REFERENCE_BYTES = 24 * 1024 * 1024;
    private static final int MAX_ERROR_BYTES = 8192;
    private static final int MAX_RESPONSE_BYTES = 24 * 1024 * 1024;
    private static final List<String> MODELS = Arrays.asList("gpt-image-2.6-flare", "gpt-image-2.6-sunburst", "gpt-image-2");
    private static final List<String> SIZES = Arrays.asList("auto", "1024x1024", "1024x1536", "1536x1024");
    private static final List<String> QUALITIES = Arrays.asList("auto", "low", "medium", "high");
    private static final OkHttpClient CLIENT = new OkHttpClient.Builder()
        .followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false)
        .authenticator(Authenticator.NONE).proxyAuthenticator(Authenticator.NONE)
        .connectTimeout(15, TimeUnit.SECONDS).writeTimeout(60, TimeUnit.SECONDS)
        .readTimeout(180, TimeUnit.SECONDS).callTimeout(210, TimeUnit.SECONDS).build();

    private OpenAiImageEdits() {}

    static boolean validForm(String model, String prompt, String size, String quality) {
        return MODELS.contains(model) && SIZES.contains(size) && QUALITIES.contains(quality)
            && prompt != null && !prompt.trim().isEmpty() && prompt.length() <= 32000;
    }

    static Request buildRequest(String apiKey, String model, String prompt, String size, String quality, List<StudioImages.Encoded> images) {
        return buildRequest(apiKey, model, prompt, size, quality, images, null);
    }

    static Request buildRequest(String apiKey, String model, String prompt, String size, String quality,
            List<StudioImages.Encoded> images, StudioImages.Encoded mask) {
        if (images.isEmpty()) {
            if (mask != null) throw new IllegalArgumentException("Mask requires image");
            final byte[] json;
            try {
                json = new JSONObject().put("model", model).put("prompt", prompt)
                    .put("size", size).put("quality", quality).put("n", 1)
                    .put("output_format", "png").toString().getBytes(StandardCharsets.UTF_8);
            } catch (org.json.JSONException invalid) { throw new IllegalArgumentException("Invalid generation form", invalid); }
            var singleUse = new RequestBody() {
                @Override public MediaType contentType() { return MediaType.get("application/json"); }
                @Override public long contentLength() { return json.length; }
                @Override public boolean isOneShot() { return true; }
                @Override public void writeTo(BufferedSink sink) throws IOException { sink.write(json); }
            };
            return new Request.Builder().url("https://api.openai.com" + GENERATIONS_PATH).header("Authorization", "Bearer " + apiKey)
                .header("Accept", "application/json").post(singleUse).build();
        }
        var fields = new MultipartBody.Builder().setType(MultipartBody.FORM)
            .addFormDataPart("model", model).addFormDataPart("prompt", prompt)
            .addFormDataPart("size", size).addFormDataPart("quality", quality)
            .addFormDataPart("n", "1").addFormDataPart("output_format", "png");
        for (int index = 0; index < images.size(); index++) {
            var image = images.get(index);
            String extension = "image/png".equals(image.mime) ? "png" : "jpg";
            fields.addFormDataPart("image[]", "reference-" + (index + 1) + "." + extension,
                RequestBody.create(image.bytes, MediaType.get(image.mime)));
        }
        if (mask != null) {
            fields.addFormDataPart("mask", "head-mask.png", RequestBody.create(mask.bytes, MediaType.get("image/png")));
        }
        var multipart = fields.build();
        // A paid POST may already be accepted even if its response was lost. Prevent
        // the library from replaying it on retryable statuses in addition to disabling networking retries.
        var singleUse = new RequestBody() {
            @Override public MediaType contentType() { return multipart.contentType(); }
            @Override public long contentLength() throws IOException { return multipart.contentLength(); }
            @Override public boolean isOneShot() { return true; }
            @Override public void writeTo(BufferedSink sink) throws IOException { multipart.writeTo(sink); }
        };
        return new Request.Builder().url(ENDPOINT).header("Authorization", "Bearer " + apiKey)
            .header("Accept", "application/json").post(singleUse).build();
    }

    static byte[] generate(String apiKey, String model, String prompt, String size, String quality, List<StudioImages.Encoded> images) throws Failure {
        return generate(apiKey, model, prompt, size, quality, images, null);
    }

    static byte[] generate(String apiKey, String model, String prompt, String size, String quality,
            List<StudioImages.Encoded> images, StudioImages.Encoded mask) throws Failure {
        var request = buildRequest(apiKey, model, prompt, size, quality, images, mask);
        long startedAt = System.currentTimeMillis();
        try (var response = CLIENT.newCall(request).execute()) {
            int status = response.code();
            if (status < 200 || status >= 300) throw httpFailure(response, apiKey, prompt);
            var body = response.body();
            if (body == null || body.contentLength() > MAX_RESPONSE_BYTES) throw badResponse();
            try {
                var result = new JSONObject(readBounded(body.byteStream()));
                var data = result.optJSONArray("data");
                if (data == null || data.length() != 1) throw badResponse();
                var image = data.optJSONObject(0);
                if (image == null) throw badResponse();
                return StudioImages.outputPng(image.optString("b64_json", null));
            } catch (IllegalArgumentException | org.json.JSONException invalid) { throw badResponse(); }
        } catch (IOException failure) {
            throw new Failure("OPENAI_NETWORK", "OpenAI 连接中断或超时，提交结果可能未知。未自动重试，请先核对用量。")
                .withRequest(model, startedAt, mask != null, request.url().encodedPath());
        } catch (Failure failure) {
            throw failure.withRequest(model, startedAt, mask != null, request.url().encodedPath());
        }
    }

    private static String readBounded(InputStream stream) throws IOException, Failure {
        try (var buffer = new ByteArrayOutputStream()) {
            byte[] chunk = new byte[8192];
            int read;
            while ((read = stream.read(chunk)) != -1) {
                if (buffer.size() + read > MAX_RESPONSE_BYTES) throw badResponse();
                buffer.write(chunk, 0, read);
            }
            return new String(buffer.toByteArray(), StandardCharsets.UTF_8);
        }
    }

    static Failure httpFailure(Response response, String apiKey, String prompt) {
        int status = response.code();
        var message = new StringBuilder("OpenAI 返回 HTTP ").append(status).append("。");
        boolean detailed = false;
        var diagnostics = new com.getcapacitor.JSObject().put("httpStatus", status);
        String errorCode = "", errorType = "", param = "", stage = "unknown";
        var categories = new JSONArray();
        try (var body = response.body() == null ? null : response.peekBody(MAX_ERROR_BYTES + 1L)) {
            if (body != null && body.contentLength() <= MAX_ERROR_BYTES) {
                var error = new JSONObject(body.string()).optJSONObject("error");
                if (error != null) {
                    String detail = safeErrorMessage(error.opt("message"), apiKey, prompt);
                    if (!detail.isEmpty()) { message.append("\n供应商原文：").append(detail); detailed = true; }
                    errorCode = diagnosticToken(error.opt("code"), apiKey, prompt);
                    errorType = diagnosticToken(error.opt("type"), apiKey, prompt);
                    param = diagnosticToken(error.opt("param"), apiKey, prompt);
                    for (String field : new String[]{"code", "type", "param"})
                        detailed |= appendDiagnostic(message, field, error.opt(field), apiKey, prompt);
                    if (isSafety(errorCode, errorType)) {
                        var metadata = error.optJSONObject("moderation_details");
                        String reportedStage = error.optString("moderation_stage", "");
                        if (reportedStage.isEmpty() && metadata != null) reportedStage = metadata.optString("moderation_stage", "");
                        if ("input".equals(reportedStage) || "output".equals(reportedStage)) stage = reportedStage;
                        readCategories(categories, error.optJSONArray("categories"), apiKey, prompt);
                        if (categories.length() == 0 && metadata != null)
                            readCategories(categories, metadata.optJSONArray("categories"), apiKey, prompt);
                    }
                }
            }
        } catch (IOException | org.json.JSONException ignored) {
            // Keep the HTTP status even if its optional details are missing, oversize, or unreadable.
        }
        if (!detailed) message.append("\n供应商未提供可显示的错误详情。");
        String requestId = diagnosticToken(response.header("x-request-id"), apiKey, prompt);
        appendDiagnostic(message, "Request ID", requestId, apiKey, prompt);
        String kind = classifyHttp(status, errorCode, errorType, param);
        String explanation = switch (kind) {
            case "safety" -> "生图安全审核拒绝，" + ("input".equals(stage) ? "输入阶段。" : "output".equals(stage) ? "输出阶段。" : "阶段未提供。");
            case "parameters" -> "请求参数或模型有误。";
            case "authentication" -> "凭证无效或缺少项目权限。";
            case "quota" -> "项目额度或余额不足。";
            case "rate_limit" -> "达到服务调用频率限制。";
            case "throttled" -> "请求受限，未能区分频率限制和额度问题。";
            case "server" -> "上游服务暂不可用。";
            default -> status == 400 ? "不能仅凭 HTTP 400 判定为安全拦截。" : "请求被拒绝。";
        };
        message.append("\n").append(explanation).append("\n未自动重试。");
        diagnostics.put("kind", kind).put("moderationStage", stage).put("categories", categories);
        if (!errorCode.isEmpty()) diagnostics.put("errorCode", errorCode);
        if (!errorType.isEmpty()) diagnostics.put("errorType", errorType);
        if (!param.isEmpty()) diagnostics.put("param", param);
        if (!requestId.isEmpty()) diagnostics.put("requestId", requestId);
        return new Failure("OPENAI_HTTP_" + status, message.toString(), diagnostics);
    }

    private static boolean isSafety(String code, String type) {
        return "moderation_blocked".equals(code) || "content_policy_violation".equals(code)
            || "moderation_blocked".equals(type) || "content_policy_violation".equals(type);
    }

    static String classifyHttp(int status, String code, String type, String param) {
        if (isSafety(code, type)) return "safety";
        if (status == 401 || status == 403) return "authentication";
        if (status == 429) {
            if ("insufficient_quota".equals(code) || "insufficient_quota".equals(type)
                    || "billing_hard_limit_reached".equals(code)) return "quota";
            if ("rate_limit_exceeded".equals(code) || "rate_limit_exceeded".equals(type)) return "rate_limit";
            return "throttled";
        }
        if (status >= 500) return "server";
        if ((status == 400 || status == 404)
                && ("unsupported_parameter".equals(code) || "unknown_parameter".equals(code)
                    || "missing_required_parameter".equals(code) || "invalid_value".equals(code)
                    || "model_not_found".equals(code) || (status == 400 && !param.isEmpty()))) return "parameters";
        return "unknown";
    }

    private static void readCategories(JSONArray output, JSONArray input, String key, String prompt) {
        if (input == null) return;
        for (int i = 0; i < Math.min(20, input.length()); i++) {
            var item = diagnosticToken(input.opt(i), key, prompt);
            if (item.matches("[a-z][a-z0-9_/-]{0,63}")) output.put(item);
        }
    }

    static String diagnosticToken(Object value, String key, String prompt) {
        if (!(value instanceof String token) || token.length() > 160
                || !token.matches("[A-Za-z0-9_.:()/\\[\\]-]+")
                || !safeErrorMessage(token, key, prompt).equals(token)) return "";
        return token;
    }

    private static boolean appendDiagnostic(StringBuilder output, String label, Object value, String key, String prompt) {
        String token = diagnosticToken(value, key, prompt);
        if (token.isEmpty()) return false;
        output.append("\n").append(label).append("：").append(token);
        return true;
    }

    private static String safeErrorMessage(Object raw, String key, String prompt) {
        if (!(raw instanceof String)) return "";
        String text = (String) raw;
        if (key != null && !key.isEmpty()) text = text.replace(key, "[密钥已隐藏]");
        if (prompt != null && !prompt.trim().isEmpty()) text = text.replace(prompt, "[提示词已隐藏]");
        text = text.replaceAll("(?i)\\bBearer\\s+[^\\s\"',;]+", "Bearer [密钥已隐藏]")
            .replaceAll("(?i)\\bsk-[A-Za-z0-9_-]+", "[密钥已隐藏]")
            .replaceAll("(?i)data:[^\\s\"',;]+;base64,[A-Za-z0-9+/=_-]+", "[图片数据已隐藏]")
            .replaceAll("[A-Za-z0-9+/=_-]{80,}", "[长数据已隐藏]")
            .replaceAll("[\\p{Cc}\\p{Cf}]+", " ").trim();
        return text.length() <= 1200 ? text : text.substring(0, 1200) + "…";
    }

    private static Failure badResponse() {
        return new Failure("OPENAI_RESPONSE", "OpenAI 未返回可保存的单张 PNG。请求可能已计费，未自动重试。");
    }

    static final class Failure extends Exception {
        final String code;
        final com.getcapacitor.JSObject diagnostics;
        Failure(String code, String message) { this(code, message, new com.getcapacitor.JSObject()); }
        Failure(String code, String message, com.getcapacitor.JSObject diagnostics) {
            super(message); this.code = code; this.diagnostics = diagnostics;
        }
        Failure withRequest(String model, long startedAt, boolean masked, String path) {
            diagnostics.put("model", model).put("startedAt", startedAt)
                .put("endpoint", path).put("operation", masked ? "masked_edit" : "generate");
            if ("OPENAI_NETWORK".equals(code)) diagnostics.put("kind", "network");
            if ("OPENAI_RESPONSE".equals(code)) diagnostics.put("kind", "response");
            return this;
        }
    }
}
