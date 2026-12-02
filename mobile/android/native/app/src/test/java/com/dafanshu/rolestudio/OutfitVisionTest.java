package com.dafanshu.rolestudio;

import org.json.JSONException;
import org.json.JSONObject;
import org.junit.Test;
import static org.junit.Assert.*;

public class OutfitVisionTest {
    @Test public void extractionPromptDescribesClothingRatherThanTheWearer() throws Exception {
        assertTrue(OutfitVision.SYSTEM.contains("修身剪裁、高腰直筒"));
        assertTrue(OutfitVision.SYSTEM.contains("不要写腰窄、腿细、显瘦、显腿长"));
        assertTrue(OutfitVision.SYSTEM.contains("穿着者自身的左或右"));
        assertTrue(OutfitVision.SYSTEM.contains("看不到的背面"));
        var input = OutfitVision.input();
        assertTrue(input.getString("schema").startsWith("{upper,lower,shoes,accessories}"));
        assertTrue(input.getString("schema").contains("用空字符串"));
        assertTrue(input.getString("detailGuide").contains("领口、袖型、下摆、叠穿"));
    }

    @Test public void existingImageCacheUsesTheSameKeyWithoutForcedReanalysis() throws Exception {
        assertEquals("outfit-e33ee429de637e4d543ab71fab671e25ff45a1fd98a9c93103934cbe5f75b914",
            OutfitVision.imageCacheKey(new byte[]{4,5,6}));
    }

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
