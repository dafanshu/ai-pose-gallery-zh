package com.dafanshu.rolestudio;

import org.junit.Test;
import static org.junit.Assert.*;

public class GalleryPublisherTest {
    @Test public void tokenIsSeparateAndConstrained() {
        assertEquals("https://role-studio-gallery.1091246874.workers.dev", GalleryPublisher.ORIGIN);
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
}
