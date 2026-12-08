package com.dafanshu.rolestudio;

import java.util.List;
import org.json.JSONException;
import org.json.JSONObject;
import okio.Buffer;
import org.junit.Test;
import static org.junit.Assert.*;

public class OpenAiModerationTest {
    @Test public void sendsOneCombinedJsonPayloadWithUnmodifiedLocalImages() throws Exception {
        var images = List.of("data:image/png;base64,AAAA", "data:image/jpeg;base64,AQID");
        String prompt = "街拍服装怎么搭？\"\n文字 🙂";
        var request = OpenAiModeration.buildRequest("synthetic-test-key", prompt, images);
        assertEquals("https://api.openai.com/v1/moderations", request.url().toString());
        assertEquals("POST", request.method());
        assertEquals("Bearer synthetic-test-key", request.header("Authorization"));
        assertTrue(request.body().isOneShot());
        var bytes = new Buffer();
        request.body().writeTo(bytes);
        assertEquals(request.body().contentLength(), bytes.size());
        var json = new JSONObject(bytes.readUtf8());
        assertEquals(2, json.length());
        assertEquals("omni-moderation-latest", json.getString("model"));
        var items = json.getJSONArray("input");
        assertEquals(3, items.length());
        assertEquals(prompt, items.getJSONObject(0).getString("text"));
        for (int i = 0; i < images.size(); i++)
            assertEquals(images.get(i), items.getJSONObject(i + 1).getJSONObject("image_url").getString("url"));
    }

    @Test public void returnsOnlySanitizedJointVerdictPreservingUnknownCategoriesAndNulls() throws Exception {
        var wire = new JSONObject("""
          {"id":"modr_fixture","model":"omni-moderation-2024-09-26","results":[
           {"flagged":true,"categories":{"sexual":true,"future/category":false,"illicit":null,"bad field":true},
            "category_scores":{"sexual":0.78,"future/category":0.07,"illicit":null,"bad-score":2.0},
            "category_applied_input_types":{"sexual":["image","text"]},"untrusted":"do not return"}]}
          """);
        var report = OpenAiModeration.parseReport(wire, "req_fixture", "synthetic-test-key", "sensitive prompt");
        assertTrue(report.getBoolean("flagged"));
        assertEquals("req_fixture", report.getString("requestId"));
        assertTrue(report.getJSONObject("categories").getBoolean("sexual"));
        assertFalse(report.getJSONObject("categories").getBoolean("future/category"));
        assertFalse(report.getJSONObject("categories").has("illicit"));
        assertFalse(report.getJSONObject("category_scores").has("bad-score"));
        assertEquals(0.78, report.getJSONObject("category_scores").getDouble("sexual"), 0.000001);
        assertFalse(report.toString().contains("do not return"));
    }

    @Test public void httpReceiptKeepsOnlyStructuredFieldsAndOriginalStatus() throws Exception {
        var error = new JSONObject("""
          {"type":"invalid_request_error","code":"invalid_value","param":"input[2].image_url.url",
           "message":"raw error echoes private text and image bytes","extra":"sk-test-key"}
          """);
        var info = OpenAiModeration.httpDiagnostics(400, 123L, 2, "req_fixture", error, "sk-test-key", "private text");
        assertEquals("invalid_request_error", info.getString("errorType"));
        assertEquals("invalid_value", info.getString("errorCode"));
        assertEquals("input[2].image_url.url", info.getString("param"));
        assertEquals("req_fixture", info.getString("requestId"));
        assertEquals(400, info.getInt("httpStatus"));
        assertEquals(2, info.getInt("imageCount"));
        assertFalse(info.toString().contains("raw error"));
        assertFalse(info.toString().contains("sk-test-key"));
        assertFalse(info.has("flagged"));
        error.put("code", "sk-test-key").put("param", "https://example.test/private");
        info = OpenAiModeration.httpDiagnostics(400, 123L, 2, "invalid id", error, "sk-test-key", "private text");
        assertFalse(info.has("errorCode"));
        assertFalse(info.has("param"));
        assertFalse(info.has("requestId"));
        assertEquals(400, OpenAiModeration.httpDiagnostics(400, 123L, 2, "req_fixture", null,
            "sk-test-key", "private text").getInt("httpStatus"));
    }

    @Test public void incompleteOrUnexpectedResultsAreNotReportedAsUnflagged() throws Exception {
        for (String data : List.of("{}", "{\"results\":[]}", "{\"results\":[{},{}]}",
            "{\"model\":\"omni-moderation-latest\",\"results\":[{\"flagged\":\"false\"}]}"))
            assertThrows(JSONException.class, () -> OpenAiModeration.parseReport(new JSONObject(data), "", "key", "prompt"));
        assertTrue(OpenAiModeration.validForm("审核测试", 6));
        assertFalse(OpenAiModeration.validForm("", 1));
        assertFalse(OpenAiModeration.validForm("审核测试", 7));
        assertFalse(OpenAiModeration.validForm("审核测试", 0));
    }
}
