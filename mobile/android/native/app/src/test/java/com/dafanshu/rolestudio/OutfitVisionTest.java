package com.dafanshu.rolestudio;

import org.json.JSONException;
import org.json.JSONObject;
import org.junit.Test;
import static org.junit.Assert.*;

public class OutfitVisionTest {
    @Test public void returnsOnlyGarmentFieldsAndLeavesUnseenDetailsBlank() throws Exception {
        var result = OutfitVision.normalize(new JSONObject().put("upper", " 深蓝针织上衣\n")
            .put("lower", "高腰牛仔喇叭裤").put("shoes", 123).put("body", "不可采用").put("pose", "不可采用"));
        assertEquals(4, result.length());
        assertEquals("深蓝针织上衣", result.getString("upper"));
        assertEquals("高腰牛仔喇叭裤", result.getString("lower"));
        assertEquals("", result.getString("shoes"));
        assertEquals("", result.getString("accessories"));
        assertFalse(result.has("body"));
        assertFalse(result.has("pose"));
        assertTrue(OutfitVision.normalize(new JSONObject().put("upper", "蓝".repeat(300))).getString("upper").length() <= 180);
    }

    @Test public void incompleteExtractionDoesNotInventAnOutfit() {
        assertThrows(JSONException.class, ()->OutfitVision.normalize(new JSONObject().put("pose", "站立").put("upper", " ")));
    }

    @Test public void cachesByOutfitBytesAndVisionModel() throws Exception {
        String key = OutfitVision.cacheKey("test-model", new byte[]{4,5,6});
        assertTrue(key.matches("outfit-[a-f0-9]{64}"));
        assertEquals(key, OutfitVision.cacheKey("test-model", new byte[]{4,5,6}));
        assertNotEquals(key, OutfitVision.cacheKey("other-model", new byte[]{4,5,6}));
        assertNotEquals(key, OutfitVision.cacheKey("test-model", new byte[]{4,5,7}));
    }
}
