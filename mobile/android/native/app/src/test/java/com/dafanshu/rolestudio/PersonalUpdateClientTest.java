package com.dafanshu.rolestudio;

import static org.junit.Assert.*;
import org.json.JSONObject;
import java.io.File;
import java.net.URI;
import org.junit.Test;

public class PersonalUpdateClientTest {
    private static JSONObject manifest() throws Exception {
        return new JSONObject().put("schema", 1).put("applicationId", PersonalUpdateClient.PACKAGE_NAME)
            .put("versionCode", 1022).put("size", 3999999).put("sha256", "a".repeat(64));
    }

    @Test public void usesStaticManifestAndVersionedApkOnTheSameHost() {
        var manifest = PersonalUpdateClient.manifestUri();
        var apk = PersonalUpdateClient.apkUri(1069);
        assertEquals("https://role-studio-download.1091246874.workers.dev/update.json", manifest.toString());
        assertEquals(manifest.getHost(), apk.getHost());
        assertEquals("/role-studio-personal-1069.apk", apk.getPath());
        assertTrue(PersonalUpdateClient.trusted(manifest));
        assertTrue(PersonalUpdateClient.trusted(apk));
        assertThrows(IllegalArgumentException.class, () -> PersonalUpdateClient.apkUri(0));
    }

    @Test public void rejectsOtherHostsAndUnsafeUrlComponents() {
        var host = PersonalUpdateClient.manifestUri().getHost();
        for (String url : new String[]{"http://" + host, "https://" + host + ".example.com",
            "https://u@" + host, "https://" + host + ":444", "https://" + host + "/#x",
            "https://" + host + "/?x=1", "https://api.github.com"}) {
            assertFalse(PersonalUpdateClient.trusted(URI.create(url)));
        }
    }

    @Test public void manifestRejectsWrongPackageVersionSizeAndDigest() throws Exception {
        var release = PersonalUpdateClient.parse(manifest().toString());
        assertEquals(1022, release.version());
        assertEquals(3999999, release.size());
        for (Object[] pair : new Object[][] {
            {"schema", 2}, {"versionCode", "1022"}, {"versionCode", 0}, {"versionCode", 1022.5},
            {"versionCode", 2100000001}, {"applicationId", "com.example.other"}, {"sha256", "../../other"},
            {"size", 67108865}, {"size", 0}, {"size", 4.5},
        }) assertThrows(Exception.class, () -> PersonalUpdateClient.parse(manifest().put((String) pair[0], pair[1]).toString()));
    }

    @Test public void verifiedInstallerPathsNeverAliasAcrossBuilds() throws Exception {
        var root = new File("private-update");
        var v1072 = PersonalUpdateClient.parse(manifest().put("versionCode", 1072).toString());
        var v1073 = PersonalUpdateClient.parse(manifest().put("versionCode", 1073).toString());
        var republished = PersonalUpdateClient.parse(manifest().put("versionCode", 1073).put("sha256", "b".repeat(64)).toString());
        var previous = PersonalUpdateClient.verifiedApk(root, v1072);
        var current = PersonalUpdateClient.verifiedApk(root, v1073);
        assertEquals("role-studio-personal-1073.apk", current.getName());
        assertEquals(new File(root, "verified"), current.getParentFile().getParentFile());
        assertNotEquals(previous, current);
        assertNotEquals(current, PersonalUpdateClient.verifiedApk(root, republished));
        assertEquals(current, PersonalUpdateClient.verifiedApk(root, v1073));
        assertThrows(IllegalArgumentException.class, () ->
            PersonalUpdateClient.verifiedApk(root, new PersonalUpdateClient.Release(1073, 10, "../unsafe")));
    }

    @Test public void digestUsesPaddedLowercaseHex() {
        assertEquals("000f80ff", PersonalUpdateClient.hex(new byte[]{0,15,(byte)128,(byte)255}));
    }
}
