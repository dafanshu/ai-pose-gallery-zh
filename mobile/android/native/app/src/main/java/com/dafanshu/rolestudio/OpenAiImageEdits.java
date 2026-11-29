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

final class OpenAiImageEdits {
    private static final String ENDPOINT = "https://api.openai.com/v1/images/edits";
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
            throw new Failure("OPENAI_NETWORK", "OpenAI 连接中断或超时，提交结果可能未知。未自动重试，请先核对用量。");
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
        try (var body = response.body() == null ? null : response.peekBody(MAX_ERROR_BYTES + 1L)) {
            if (body != null && body.contentLength() <= MAX_ERROR_BYTES) {
                var error = new JSONObject(body.string()).optJSONObject("error");
                if (error != null) {
                    String detail = safeErrorMessage(error.opt("message"), apiKey, prompt);
                    if (!detail.isEmpty()) { message.append("\n供应商原文：").append(detail); detailed = true; }
                    for (String field : new String[]{"code", "type", "param"}) {
                        detailed |= appendDiagnostic(message, field, error.opt(field), apiKey, prompt);
                    }
                }
            }
        } catch (IOException | org.json.JSONException ignored) {
            // Keep the HTTP status even if its optional details are missing, oversize, or unreadable.
        }
        if (!detailed) message.append("\n供应商未提供可显示的错误详情。");
        appendDiagnostic(message, "Request ID", response.header("x-request-id"), apiKey, prompt);
        message.append("\n未自动重试。");
        return new Failure("OPENAI_HTTP_" + status, message.toString());
    }

    private static boolean appendDiagnostic(StringBuilder output, String label, Object value, String key, String prompt) {
        if (!(value instanceof String)) return false;
        String token = (String) value;
        if (token.length() > 160 || !token.matches("[A-Za-z0-9_.:()/\\[\\]-]+")
                || !safeErrorMessage(token, key, prompt).equals(token)) return false;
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
        Failure(String code, String message) { super(message); this.code = code; }
    }
}
