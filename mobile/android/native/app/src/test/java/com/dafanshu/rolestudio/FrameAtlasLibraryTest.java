package com.dafanshu.rolestudio;

import static org.junit.Assert.*;
import java.io.*;
import java.util.*;
import java.nio.charset.StandardCharsets;
import java.util.zip.*;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

public class FrameAtlasLibraryTest {
    @Rule public TemporaryFolder privateFiles = new TemporaryFolder();
    private static final byte[] PNG = Base64.getDecoder().decode(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aXfcAAAAASUVORK5CYII=");

    private static void put(ZipOutputStream zip, String name, byte[] bytes) throws IOException {
        zip.putNextEntry(new ZipEntry(name)); zip.write(bytes); zip.closeEntry();
    }
    private static JSONObject picture(String stem) throws Exception {
        return new JSONObject().put("src","images/"+stem+".png").put("thumb","images/"+stem+"-sm.png");
    }
    private static byte[] pack(String prefix, String src, boolean traversal, boolean badImage, boolean badScript) throws Exception {
        var row = new JSONObject().put("id","101").put("name","自制测试风格").put("category","绘画插画")
            .put("style","通用词").put("scenes",new JSONArray().put("图一提示词").put(" 图二提示词 "))
            .put("video","动态").put("negative","负面").put("keys",new JSONArray().put("色块"))
            .put("images",new JSONArray().put(picture("a")).put(picture("b")));
        if (src != null) row.getJSONArray("images").getJSONObject(0).put("src",src);
        String manifest = "const ATLAS="+new JSONArray().put(row)+(badScript ? ";alert('bad');" : ";");
        ByteArrayOutputStream buffer = new ByteArrayOutputStream();
        try (ZipOutputStream zip=new ZipOutputStream(buffer)) {
            put(zip,prefix+"atlas.js",manifest.getBytes(StandardCharsets.UTF_8));
            for (String path : List.of("a.png","a-sm.png","b.png","b-sm.png"))
                put(zip,prefix+"images/"+path,badImage?new byte[12]:PNG);
            if (traversal) put(zip,prefix+"../oops",new byte[]{1});
            // GitHub-generated ZIPs can include a directory prefix and archive comment.
            zip.setComment("synthetic revision");
        }
        return buffer.toByteArray();
    }
    @Test public void importsRootAndGitHubPrefixPreservesExactPromptsAndOriginalBytes() throws Exception {
        for (String prefix : List.of("", "frame-atlas-main/")) {
            FrameAtlasLibrary library = new FrameAtlasLibrary(privateFiles.newFolder());
            assertNull(library.status());
            var index = library.install(new ByteArrayInputStream(pack(prefix,null,false,false,false)),()->false);
            assertEquals(1,index.items().length());
            JSONObject item = index.items().getJSONObject(0);
            assertEquals(" 图二提示词 ",item.getJSONArray("scenes").getString(1));
            assertEquals("动态",item.getString("video"));
            assertEquals("负面",item.getString("negative"));
            String path = item.getJSONArray("images").getJSONObject(1).getString("src");
            assertEquals(prefix+"images/b.png",path);
            var image = library.read(index.revision(),path,0);
            assertArrayEquals(PNG,image.bytes());
            assertEquals("image/png",image.mime());
            assertNull(image.nextOffset());
            assertThrows(IOException.class,()->library.read("wrong",path,0));
            assertThrows(IOException.class,()->library.read(index.revision(),prefix+"atlas.js",0));
            library.clear(); assertNull(library.status());
        }
    }

    @Test public void badOrInterruptedImportDoesNotReplacePreviousLibrary() throws Exception {
        FrameAtlasLibrary library = new FrameAtlasLibrary(privateFiles.newFolder());
        var old = library.install(new ByteArrayInputStream(pack("frame-atlas-main/",null,false,false,false)),()->false);
        for (byte[] invalid : List.of(pack("","../a.png",false,false,false),pack("",null,true,false,false),
            pack("",null,false,true,false),pack("",null,false,false,true),new byte[]{1,2,3})) {
            assertThrows(Exception.class,()->library.install(new ByteArrayInputStream(invalid),()->false));
            assertEquals(old.revision(),library.status().revision());
        }
        assertThrows(Exception.class,()->library.install(new ByteArrayInputStream(pack("",null,false,false,false)),()->true));
        assertEquals(old.revision(),library.status().revision());
    }
}
