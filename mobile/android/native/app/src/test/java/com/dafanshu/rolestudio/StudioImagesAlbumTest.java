package com.dafanshu.rolestudio;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;

import java.util.HashSet;
import org.junit.Test;

public class StudioImagesAlbumTest {
    @Test public void generatesNewAlbumNameEvenForTheSameDefaultImage() {
        var filenames = new HashSet<String>();
        for (int run = 0; run < 100; run++) {
            var name = StudioImages.albumFileName("character.png");
            assertTrue(name.matches("character-[0-9a-f-]{36}\\.png"));
            assertTrue(filenames.add(name));
        }
        assertEquals(100, filenames.size());
    }

    @Test public void sanitizesAlbumNameAndKeepsPngExtension() {
        var name = StudioImages.albumFileName("../服饰.png");
        assertTrue(name.matches("_服饰-[0-9a-f-]{36}\\.png"));
        assertTrue(StudioImages.albumFileName(null).matches("role-studio-[0-9]+-[0-9a-f-]{36}\\.png"));
    }

    @Test public void rejectsMissingAndMalformedPngBeforeItTouchesMediaStore() {
        assertThrows(StudioImages.InvalidAlbumImage.class, () -> StudioImages.save(null, null, "character.png"));
        assertThrows(StudioImages.InvalidAlbumImage.class, () -> StudioImages.save(null, "data:image/jpeg;base64,AAAA", "character.png"));
        assertThrows(StudioImages.InvalidAlbumImage.class, () -> StudioImages.save(null, "data:image/png;base64,!", "character.png"));
    }
}
