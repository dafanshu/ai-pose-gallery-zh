package com.dafanshu.rolestudio;

import org.junit.Test;
import static org.junit.Assert.*;

public class GalleryPublisherTest {
    @Test public void tokenIsSeparateAndConstrained() {
        assertEquals("https://role-studio-gallery.pages.dev", GalleryPublisher.ORIGIN);
        assertTrue(GalleryPublisher.validToken("A".repeat(43)));
        assertFalse(GalleryPublisher.validToken("A".repeat(42)));
        assertFalse(GalleryPublisher.validToken("B".repeat(43)+"\n"));
        assertFalse(GalleryPublisher.validToken("invalid token"));
        assertTrue(GalleryPublisher.validId("abcdef0123456789"));
        assertFalse(GalleryPublisher.validId("../abcdef0123456789"));
    }
    @Test public void titleAndCategoryAreValidated() {
        GalleryPublisher.validateTitleCategory("作品","人物");
        assertThrows(IllegalArgumentException.class,()->GalleryPublisher.validateTitleCategory("","人物"));
        assertThrows(IllegalArgumentException.class,()->GalleryPublisher.validateTitleCategory("作品\n","人物"));
        assertThrows(IllegalArgumentException.class,()->GalleryPublisher.validateTitleCategory("作品","测试"));
        assertThrows(IllegalArgumentException.class,()->GalleryPublisher.validateTitleCategory("作品","other"));
    }
    @Test public void oldOriginCredentialOnlyMigratesAfterNewOriginVerification() throws Exception {
        String legacy = "https://role-studio-gallery.1091246874.workers.dev";
        String token = "x".repeat(43);
        var order = new java.util.ArrayList<String>();
        assertTrue(GalleryPublisher.validStoredCredential(legacy,token));
        assertEquals(token,GalleryPublisher.resolveCredential(legacy,token,k -> {
            assertEquals(token,k); order.add("verify new");
        },(k,dest) -> { assertEquals(token,k); assertEquals(GalleryPublisher.ORIGIN,dest); order.add("save new"); }));
        assertEquals(java.util.List.of("verify new","save new"),order);
        order.clear();
        assertEquals(token,GalleryPublisher.resolveCredential(GalleryPublisher.ORIGIN,token,
            k -> fail("Already migrated"),(k,dest) -> fail("Already migrated")));
        assertThrows(java.io.IOException.class,()->GalleryPublisher.resolveCredential(legacy,token,
            k -> { throw new java.io.IOException("Failed verification"); },(k,dest) -> fail("Failed verification must preserve old record")));
        assertThrows(GalleryPublisher.Failure.class,()->GalleryPublisher.resolveCredential("https://arbitrary.example",token,
            k -> fail("Unrecognized origin"),(k,dest)->fail("Unrecognized origin")));
        assertFalse(GalleryPublisher.validStoredCredential(legacy+"/",token));
        assertFalse(GalleryPublisher.validStoredCredential(legacy,"bad"));
        assertThrows(IllegalArgumentException.class,()->GalleryPublisher.publish(token,"a".repeat(32),"Test","人物","",false));
    }
}
