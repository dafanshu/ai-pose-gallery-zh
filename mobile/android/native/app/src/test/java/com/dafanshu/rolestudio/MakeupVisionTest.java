package com.dafanshu.rolestudio;

import org.json.JSONObject;
import org.junit.Test;
import static org.junit.Assert.assertEquals;

public class MakeupVisionTest {
    @Test public void onlyFourVisibleFieldsAndUnknownWhenMissing() throws Exception {
        var raw = new JSONObject().put("brows", "  平缓\n自然  ").put("lips", "偏豆沙")
            .put("eyes", JSONObject.NULL).put("finish", 123).put("brand", "不应该出现");
        assertEquals("眉形：平缓 自然\n眼妆：未确认\n唇妆：偏豆沙\n妆面：未确认", MakeupVision.describe(raw));
    }

    @Test public void capsDescriptionWithoutSplittingUnicode() throws Exception {
        assertEquals("眉形：" + "眉".repeat(21) + "😀\n眼妆：未确认\n唇妆：未确认\n妆面：未确认",
            MakeupVision.describe(new JSONObject().put("brows", "眉".repeat(21) + "😀甲")));
    }
}
