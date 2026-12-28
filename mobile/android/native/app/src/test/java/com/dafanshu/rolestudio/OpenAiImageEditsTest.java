package com.dafanshu.rolestudio;

import java.util.Collections;
import okhttp3.Request;
import okhttp3.Protocol;
import okhttp3.Response;
import okhttp3.ResponseBody;
import org.json.JSONObject;
import okio.Buffer;
import org.junit.Test;
import static org.junit.Assert.*;

public class OpenAiImageEditsTest {
    @Test public void textOnlyGenerationUsesJsonAndNeverAddsAnImage() throws Exception {
        var request = OpenAiImageEdits.buildRequest("fixture", "gpt-image-2", "虚构成年人物", "1024x1024", "medium",
                java.util.Collections.emptyList());
        assertEquals("/v1/images/generations", request.url().encodedPath());
        assertEquals("api.openai.com", request.url().host());
        assertTrue(request.body().isOneShot());
        var buffer = new okio.Buffer();
        request.body().writeTo(buffer);
        var json = new org.json.JSONObject(buffer.readUtf8());
        assertEquals("虚构成年人物", json.getString("prompt"));
        assertEquals("gpt-image-2", json.getString("model"));
        assertEquals("1024x1024", json.getString("size"));
        assertEquals(1, json.getInt("n"));
        assertEquals("png", json.getString("output_format"));
        assertFalse(json.has("image"));
        assertFalse(json.has("mask"));
        assertTrue(CloudImageProviders.GPT.validForm("gpt-image-2", "portrait", "1024x1024", "medium", 0));
        assertFalse(CloudImageProviders.GEMINI.validForm(CloudImageProviders.GEMINI.models.get(0), "portrait", "", "", 0));
    }

    @Test public void preparesOneShotOfficialMultipartWithoutCompatibilityParameters() throws Exception {
        Request request = OpenAiImageEdits.buildRequest("synthetic-test-key", "gpt-image-2.6-flare",
            "测试提示词", "1024x1536", "auto", Collections.singletonList(new StudioImages.Encoded(new byte[]{42}, "image/png")));
        assertEquals("https://api.openai.com/v1/images/edits", request.url().toString());
        assertEquals("POST", request.method());
        assertEquals("Bearer synthetic-test-key", request.header("Authorization"));
        assertNotNull(request.body());
        assertTrue(request.body().isOneShot());
        Buffer stream = new Buffer();
        request.body().writeTo(stream);
        String payload = stream.readUtf8();
        assertTrue(payload.contains("name=\"image[]\"; filename=\"reference-1.png\""));
        assertTrue(payload.matches("(?s).*name=\"n\"\r\n(?:Content-Length: [0-9]+\r\n)?\r\n1\r\n.*"));
        assertTrue(payload.matches("(?s).*name=\"output_format\"\r\n(?:Content-Length: [0-9]+\r\n)?\r\npng\r\n.*"));
        assertTrue(payload.contains("测试提示词"));
        assertFalse(payload.contains("name=\"mask\""));
        assertFalse(payload.contains("input_fidelity"));
        assertFalse(payload.contains("response_format"));
        assertFalse(payload.contains("synthetic-test-key"));
    }

    @Test public void headEditSendsWholeBaseFirstThenIdentityAndSeparatePngMask() throws Exception {
        var png = new StudioImages.Encoded(new byte[]{42}, "image/png");
        var jpeg = new StudioImages.Encoded(new byte[]{43}, "image/jpeg");
        var request = OpenAiImageEdits.buildRequest("fixture", "gpt-image-2", "head edit", "1024x1536", "medium",
            java.util.List.of(png, jpeg), png);
        assertTrue(request.body().isOneShot());
        var stream = new Buffer();
        request.body().writeTo(stream);
        var payload = stream.readUtf8();
        int base = payload.indexOf("name=\"image[]\"; filename=\"reference-1.png\"");
        int identity = payload.indexOf("name=\"image[]\"; filename=\"reference-2.jpg\"");
        int mask = payload.indexOf("name=\"mask\"; filename=\"head-mask.png\"");
        assertTrue(base >= 0 && identity > base && mask > identity);
        assertTrue(payload.substring(mask).contains("Content-Type: image/png"));
    }

    @Test public void bodyEditKeepsTargetFirstAndDonorCropsBeforeIndependentMask() throws Exception {
        var png = new StudioImages.Encoded(new byte[]{42}, "image/png");
        var jpeg = new StudioImages.Encoded(new byte[]{43}, "image/jpeg");
        var request = OpenAiImageEdits.buildRequest("fixture", "gpt-image-2", "body edit", "1024x1536", "medium",
            java.util.List.of(png, jpeg, png), png);
        var stream = new Buffer();
        request.body().writeTo(stream);
        var payload = stream.readUtf8();
        int base = payload.indexOf("filename=\"reference-1.png\"");
        int donor1 = payload.indexOf("filename=\"reference-2.jpg\"");
        int donor2 = payload.indexOf("filename=\"reference-3.png\"");
        int mask = payload.indexOf("filename=\"head-mask.png\"");
        assertTrue(base >= 0 && donor1 > base && donor2 > donor1 && mask > donor2);
        assertTrue(request.body().isOneShot());
    }

    @Test public void onlySupportedOptionsAndNonemptyPromptPass() {
        for (String model : new String[]{"gpt-image-2.6-flare", "gpt-image-2.6-sunburst", "gpt-image-2"}) {
            assertTrue(OpenAiImageEdits.validForm(model, "reference prompt", "auto", "high"));
        }
        assertFalse(OpenAiImageEdits.validForm("https://example.com", "prompt", "auto", "high"));
        assertFalse(OpenAiImageEdits.validForm("gpt-image-2", " ", "auto", "high"));
        assertFalse(OpenAiImageEdits.validForm("gpt-image-2", "prompt", "4096x4096", "high"));
        assertFalse(OpenAiImageEdits.validForm("gpt-image-2", "prompt", "auto", "max"));
    }

    private Response errorResponse(int status, String body, String requestId) {
        return new Response.Builder().request(new Request.Builder().url("https://api.openai.com/v1/images/edits").build())
            .protocol(Protocol.HTTP_1_1).code(status).message("Error").header("x-request-id", requestId)
            .body(ResponseBody.create(body, null)).build();
    }

    @Test public void http400PreservesSupplierDetailsAndRequestIdWithoutRetrying() throws Exception {
        var json = new JSONObject().put("error", new JSONObject().put("message", "The supplied reference image could not be decoded.")
            .put("code", "invalid_image").put("type", "invalid_request_error").put("param", "image[2]"));
        try (var response = errorResponse(400, json.toString(), "req_fixture")) {
            var failure = OpenAiImageEdits.httpFailure(response, "private-test-key", "private prompt");
            assertEquals("OPENAI_HTTP_400", failure.code);
            assertTrue(failure.getMessage().contains("供应商原文：The supplied reference image could not be decoded."));
            assertTrue(failure.getMessage().contains("code：invalid_image"));
            assertTrue(failure.getMessage().contains("type：invalid_request_error"));
            assertTrue(failure.getMessage().contains("param：image[2]"));
            assertTrue(failure.getMessage().contains("Request ID：req_fixture"));
            assertTrue(failure.getMessage().contains("未自动重试"));
        }
    }

    @Test public void supplierDiagnosticsDoNotEchoCredentialsFullPromptOrImageData() throws Exception {
        String secret = "private-fixture-key", prompt = "private character description and prompt";
        String image = "data:image/png;base64,ZXhhbXBsZQ==";
        var json = new JSONObject().put("error", new JSONObject()
            .put("message", "Error " + secret + " Bearer another-token " + prompt + " " + image)
            .put("param", secret).put("code", "policy_code"));
        try (var response = errorResponse(403, json.toString(), secret)) {
            String msg = OpenAiImageEdits.httpFailure(response, secret, prompt).getMessage();
            for (String excluded : new String[]{secret, "another-token", prompt, image}) assertFalse(msg.contains(excluded));
            assertTrue(msg.contains("code：policy_code"));
        }
    }

    @Test public void nonJsonAndOversizeErrorsDoNotInventOrEchoDetails() throws Exception {
        for (String body : new String[]{"<html>private gateway page</html>", "private".repeat(1400), "{\"error\":{\"message\":true}}"}) {
            try (var response = errorResponse(400, body, "req_available")) {
                String msg = OpenAiImageEdits.httpFailure(response, "key", "prompt").getMessage();
                assertTrue(msg.contains("HTTP 400"));
                assertTrue(msg.contains("供应商未提供可显示的错误详情"));
                assertTrue(msg.contains("req_available"));
                assertFalse(msg.contains("private"));
            }
        }
    }
    @Test public void doesNotInferSafetyFrom400OrStageFromCategoryAndKeepsRequestContext() throws Exception {
        try (var plain = errorResponse(400, "{\"error\":{}}", "req_plain");
             var flagged = errorResponse(400, "{\"error\":{\"code\":\"moderation_blocked\",\"categories\":[\"sexual\"]}}", "req_flagged");
             var output = errorResponse(400, "{\"error\":{\"code\":\"moderation_blocked\",\"moderation_stage\":\"output\"}}", "req_output")) {
            var failure = OpenAiImageEdits.httpFailure(plain, "fixture-key", "fixture prompt");
            assertEquals("unknown", failure.diagnostics.getString("kind"));
            assertEquals(400, failure.diagnostics.getInt("httpStatus"));
            assertEquals("req_plain", failure.diagnostics.getString("requestId"));
            var safety = OpenAiImageEdits.httpFailure(flagged, "fixture-key", "fixture prompt")
                .withRequest("gpt-image-2", 42L, false, "/v1/images/edits");
            assertEquals("safety", safety.diagnostics.getString("kind"));
            assertEquals("unknown", safety.diagnostics.getString("moderationStage"));
            assertEquals("sexual", safety.diagnostics.getJSONArray("categories").getString(0));
            assertEquals(42L, safety.diagnostics.getLong("startedAt"));
            assertEquals("gpt-image-2", safety.diagnostics.getString("model"));
            assertEquals("output", OpenAiImageEdits.httpFailure(output, "fixture-key", "fixture prompt").diagnostics.getString("moderationStage"));
        }
        assertEquals("quota", OpenAiImageEdits.classifyHttp(429, "insufficient_quota", "", ""));
        assertEquals("rate_limit", OpenAiImageEdits.classifyHttp(429, "rate_limit_exceeded", "", ""));
        assertEquals("throttled", OpenAiImageEdits.classifyHttp(429, "", "", ""));
        assertEquals("server", OpenAiImageEdits.classifyHttp(503, "", "", ""));
        assertEquals("authentication", OpenAiImageEdits.classifyHttp(403, "", "", ""));
    }
}
