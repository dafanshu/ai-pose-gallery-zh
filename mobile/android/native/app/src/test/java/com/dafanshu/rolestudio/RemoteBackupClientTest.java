package com.dafanshu.rolestudio;

import static org.junit.Assert.*;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URI;
import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.util.TreeMap;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;
import okhttp3.HttpUrl;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

public class RemoteBackupClientTest {
    private static final String TOKEN = "mock-token";
    private static final String API = "/api/v1/role-studio/backups";
    private static final String AT = "2026-11-30T04:00:00Z";
    private static final byte[] PNG = Base64.getDecoder().decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jKqkAAAAASUVORK5CYII=");

    private static final byte[] REPLACEMENT = Base64.getDecoder().decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYPgPAAEDAQAIicLsAAAAAElFTkSuQmCC");

    @Test public void allowsExplicitHttpIpButRejectsAmbiguousOrUnapprovedCleartext() {
        assertEquals("http://192.168.1.10:8080/", RemoteBackupClient.origin("http://192.168.1.10:8080", true).toString());
        assertEquals("https://backup.example.com:8443/", RemoteBackupClient.origin("https://backup.example.com:8443", false).toString());
        assertThrows(IllegalArgumentException.class, () -> RemoteBackupClient.origin("http://192.168.1.10:8080", false));
        assertEquals("http://203.0.113.10:8080/", RemoteBackupClient.origin("http://203.0.113.10:8080", true).toString());
        assertEquals("http://[2001:db8::15]:8080/", RemoteBackupClient.origin("http://[2001:db8::15]:8080", true).toString());
        for (String bad : new String[]{"http://example.com", "http://192.168.1.4@example.com",
                "https://backup.example.com/api/v1", "https://backup.example.com?token=x", "https://backup.example.com#token"}) {
            assertThrows(IllegalArgumentException.class, () -> RemoteBackupClient.origin(bad, true));
        }
        assertEquals(6000, RemoteBackupClient.retryAt("5", 1000));
        assertEquals(0, RemoteBackupClient.retryAt("unknown", 1000));
    }

    private static JSONObject metadata(String id, int order) throws Exception {
        return new JSONObject().put("schemaVersion", 1).put("source", order % 2 == 0 ? "studio" : "studio2")
            .put("historyId", id).put("createdAt", AT).put("appVersionCode", 1042)
            .put("generation", new JSONObject().put("provider", "gpt").put("finalPrompt", "测试 " + order))
            .put("form", new JSONObject().put("kind", order % 2 == 0 ? "studio" : "studio2"));
    }

    @Test public void supportsStudio3WithTheSameMultipartAndOverwriteContract() throws Exception {
        String id = UUID.randomUUID().toString();
        var origin = RemoteBackupClient.origin("https://backup.example.com", false);
        var data = metadata(id, 1).put("source", "studio3");
        data.getJSONObject("form").put("kind", "studio3");
        var automatic = RemoteBackupClient.uploadRequest(origin, TOKEN, id, data, "image/png", PNG, false);
        assertEquals("PUT", automatic.method());
        assertEquals(API + "/" + id, automatic.url().encodedPath());
        assertNull(automatic.url().query());
        assertEquals(RemoteBackupClient.sha256(PNG), data.getJSONObject("result").getString("sha256"));
        var manual = RemoteBackupClient.uploadRequest(origin, TOKEN, id, data, "image/png", PNG, true);
        assertEquals("overwrite=true", manual.url().query());
        assertThrows(IllegalArgumentException.class, () ->
            RemoteBackupClient.uploadRequest(origin, TOKEN, id, data.put("source", "unknown"), "image/png", PNG, false));
    }

    private static void respond(HttpExchange x, int status, String mime, byte[] bytes) throws java.io.IOException {
        x.getResponseHeaders().set("Content-Type", mime);
        x.sendResponseHeaders(status, bytes.length);
        try (var out = x.getResponseBody()) { out.write(bytes); }
    }
    private static void json(HttpExchange x, int status, JSONObject data) throws java.io.IOException {
        respond(x, status, "application/json", data.toString().getBytes(StandardCharsets.UTF_8));
    }

    @Test public void exactMultipartRoundTripWithPagingAndSafeFailures() throws Exception {
        var store = new LinkedHashMap<String, JSONObject>();
        var originals = new LinkedHashMap<String, byte[]>();
        var acceptedStatuses = new AtomicInteger(0);
        var phase = new AtomicInteger(0);
        var redirectHits = new AtomicInteger(0);
        var server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/unexpected", x -> { redirectHits.incrementAndGet(); x.sendResponseHeaders(403, -1); x.close(); });
        server.createContext(API, x -> {
            try {
                if (!("Bearer " + TOKEN).equals(x.getRequestHeaders().getFirst("Authorization"))) { json(x, 401, new JSONObject()); return; }
                int current = phase.get();
                if (current == 1) {
                    x.getResponseHeaders().set("Location", "/unexpected");
                    json(x, 302, new JSONObject()); return;
                }
                if (current == 2) {
                    x.getResponseHeaders().set("Retry-After", "40");
                    json(x, 429, new JSONObject()); return;
                }
                String path = x.getRequestURI().getPath().substring(API.length());
                if (path.isEmpty()) {
                    var ids = new java.util.ArrayList<>(store.keySet()); java.util.Collections.reverse(ids);
                    boolean more = x.getRequestURI().getQuery().contains("cursor=page + next");
                    int start = more ? 20 : 0;
                    var rows = new JSONArray();
                    for (String id : ids.subList(start, Math.min(ids.size(), start + 20))) {
                        rows.put(new JSONObject().put("backupId", id).put("source", store.get(id).get("source")));
                    }
                    json(x, 200, new JSONObject().put("items", rows).put("nextCursor", more ? JSONObject.NULL : "page + next"));
                } else if (path.endsWith("/result")) {
                    byte[] bytes = originals.get(path.substring(1, path.length() - "/result".length())).clone();
                    if (current == 3) bytes[bytes.length - 1] ^= 1;
                    respond(x, 200, "image/png", bytes);
                } else if ("GET".equals(x.getRequestMethod())) {
                    String id = path.substring(1);
                    json(x, 200, new JSONObject().put("backupId", id).put("storedAt", AT).put("metadata", store.get(id)));
                } else {
                    String id = path.substring(1);
                    assertEquals("PUT", x.getRequestMethod());
                    String header = x.getRequestHeaders().getFirst("Content-Type");
                    assertTrue(header.startsWith("multipart/form-data; boundary="));
                    String boundary = header.substring(header.indexOf("boundary=") + 9);
                    var raw = new String(x.body, StandardCharsets.ISO_8859_1);
                    var parts = raw.split(java.util.regex.Pattern.quote("--" + boundary), -1);
                    assertEquals(4, parts.length);
                    assertTrue(parts[1].contains("name=\"metadata\""));
                    assertTrue(parts[1].contains("Content-Type: application/json"));
                    assertTrue(parts[2].contains("name=\"result\""));
                    assertTrue(parts[2].contains("Content-Type: image/png"));
                    byte[] original = partBody(parts[2]).getBytes(StandardCharsets.ISO_8859_1);
                    boolean overwrite = "overwrite=true".equals(x.getRequestURI().getQuery());
                    assertTrue(overwrite || x.getRequestURI().getQuery() == null);
                    assertTrue(Arrays.equals(PNG, original) || overwrite && Arrays.equals(REPLACEMENT, original));
                    String originalSha = RemoteBackupClient.sha256(original);
                    var content = new JSONObject(new String(partBody(parts[1]).getBytes(StandardCharsets.ISO_8859_1), StandardCharsets.UTF_8));
                    assertEquals(originalSha, content.getJSONObject("result").getString("sha256"));
                    assertEquals(original.length, content.getJSONObject("result").getInt("sizeBytes"));
                    JSONObject previous = store.get(id);
                    if (!overwrite && previous != null && !content.toString().equals(previous.toString())) { json(x, 409, new JSONObject()); return; }
                    store.put(id, content);
                    originals.put(id, original);
                    acceptedStatuses.incrementAndGet();
                    json(x, previous == null ? 201 : 200, new JSONObject().put("backupId", id).put("status", "stored")
                        .put("storedAt", AT).put("resultSha256", current == 4 ? "invalid" : originalSha));
                }
            } catch (Throwable failure) {
                json(x, 500, new JSONObject());
            } finally { x.close(); }
        });
        server.start();
        try {
            HttpUrl url = RemoteBackupClient.origin("http://127.0.0.1:" + server.getAddress().getPort(), true);
            var ids = new java.util.ArrayList<String>();
            for (int i = 0; i < 31; i++) {
                String id = UUID.randomUUID().toString(); ids.add(id);
                RemoteBackupClient.upload(url, TOKEN, id, metadata(id, i), "image/png", PNG);
            }
            String first = ids.get(0);
            RemoteBackupClient.upload(url, TOKEN, first, metadata(first, 0), "image/png", PNG);
            assertEquals(32, acceptedStatuses.get());
            var conflict = assertThrows(RemoteBackupClient.Failure.class, () -> RemoteBackupClient.upload(url, TOKEN, first, metadata(first, 2), "image/png", PNG));
            assertEquals("BACKUP_HTTP_409", conflict.code);
            assertEquals(31, store.size());
            var page = RemoteBackupClient.list(url, TOKEN, null);
            assertEquals(20, page.getJSONArray("items").length());
            var last = RemoteBackupClient.list(url, TOKEN, page.getString("nextCursor")).getJSONArray("items");
            assertEquals(11, last.length());
            assertEquals(first, last.getJSONObject(10).getString("backupId"));
            assertEquals("测试 0", RemoteBackupClient.detail(url, TOKEN, first).getJSONObject("metadata").getJSONObject("generation").getString("finalPrompt"));
            assertArrayEquals(PNG, RemoteBackupClient.download(url, TOKEN, first).bytes);
            RemoteBackupClient.upload(url, TOKEN, first, metadata(first, 2), "image/png", REPLACEMENT, true);
            RemoteBackupClient.upload(url, TOKEN, first, metadata(first, 2), "image/png", REPLACEMENT, true);
            assertEquals(31, store.size());
            assertEquals("测试 2", RemoteBackupClient.detail(url, TOKEN, first).getJSONObject("metadata").getJSONObject("generation").getString("finalPrompt"));
            assertArrayEquals(REPLACEMENT, RemoteBackupClient.download(url, TOKEN, first).bytes);
            assertEquals("BACKUP_HTTP_409", assertThrows(RemoteBackupClient.Failure.class,
                () -> RemoteBackupClient.upload(url, TOKEN, first, metadata(first, 0), "image/png", PNG)).code);
            assertEquals("BACKUP_HTTP_401", assertThrows(RemoteBackupClient.Failure.class, () -> RemoteBackupClient.list(url, "wrong", null)).code);
            phase.set(1);
            assertEquals("BACKUP_HTTP_302", assertThrows(RemoteBackupClient.Failure.class, () -> RemoteBackupClient.list(url, TOKEN, null)).code);
            assertEquals(0, redirectHits.get());
            phase.set(2);
            long now = System.currentTimeMillis();
            var wait = assertThrows(RemoteBackupClient.Failure.class, () -> RemoteBackupClient.list(url, TOKEN, null));
            assertEquals("BACKUP_RETRY", wait.code);
            assertTrue(wait.retryAt >= now + 40000);
            phase.set(3);
            assertEquals("BACKUP_CHECKSUM", assertThrows(RemoteBackupClient.Failure.class, () -> RemoteBackupClient.download(url, TOKEN, first)).code);
            phase.set(4);
            assertEquals("BACKUP_FORMAT", assertThrows(RemoteBackupClient.Failure.class, () -> RemoteBackupClient.upload(url, TOKEN, first, metadata(first, 2), "image/png", REPLACEMENT, true)).code);
        } finally { server.stop(0); }
    }

    private interface Handler { void handle(HttpExchange exchange) throws IOException; }

    private static final class Headers extends TreeMap<String, String> {
        Headers() { super(String.CASE_INSENSITIVE_ORDER); }
        void set(String key, String value) { put(key, value); }
        String getFirst(String key) { return get(key); }
    }

    private static final class HttpExchange {
        final Socket socket;
        final String method;
        final URI uri;
        final Headers request = new Headers(), response = new Headers();
        final byte[] body;
        HttpExchange(Socket socket) throws IOException {
            this.socket = socket;
            var input = new BufferedInputStream(socket.getInputStream());
            String[] start = line(input).split(" ");
            method = start[0]; uri = URI.create(start[1]);
            for (String field = line(input); !field.isEmpty(); field = line(input)) {
                int i = field.indexOf(':');
                request.set(field.substring(0, i), field.substring(i + 1).trim());
            }
            int length = Integer.parseInt(request.getOrDefault("Content-Length", "0"));
            body = new byte[length];
            new java.io.DataInputStream(input).readFully(body);
        }
        static String line(BufferedInputStream in) throws IOException {
            var line = new ByteArrayOutputStream();
            for (int b; (b = in.read()) != -1; ) {
                if (b == '\n') return new String(line.toByteArray(), StandardCharsets.US_ASCII).replaceFirst("\\r$", "");
                line.write(b);
            }
            throw new IOException("Unexpected end of request");
        }
        Headers getRequestHeaders() { return request; }
        Headers getResponseHeaders() { return response; }
        String getRequestMethod() { return method; }
        URI getRequestURI() { return uri; }
        void sendResponseHeaders(int status, int length) throws IOException {
            StringBuilder header = new StringBuilder("HTTP/1.1 " + status + " Test\r\nConnection: close\r\nContent-Length: " + Math.max(0, length) + "\r\n");
            response.forEach((name, value) -> header.append(name).append(": ").append(value).append("\r\n"));
            socket.getOutputStream().write(header.append("\r\n").toString().getBytes(StandardCharsets.US_ASCII));
        }
        OutputStream getResponseBody() throws IOException { return socket.getOutputStream(); }
        void close() throws IOException { socket.close(); }
    }
    private static final class HttpServer {
        final ServerSocket listener;
        final LinkedHashMap<String, Handler> routes = new LinkedHashMap<>();
        HttpServer(InetSocketAddress host) throws IOException { listener = new ServerSocket(); listener.bind(host); }
        static HttpServer create(InetSocketAddress host, int unused) throws IOException { return new HttpServer(host); }
        InetSocketAddress getAddress() { return (InetSocketAddress) listener.getLocalSocketAddress(); }
        void createContext(String path, Handler handler) { routes.put(path, handler); }
        void start() {
            var thread = new Thread(() -> {
                while (!listener.isClosed()) {
                    try (var socket = listener.accept()) {
                        socket.setSoTimeout(5000);
                        var x = new HttpExchange(socket);
                        for (var route : routes.entrySet()) if (x.uri.getPath().startsWith(route.getKey())) {
                            route.getValue().handle(x); break;
                        }
                    } catch (IOException ignored) { /* timeout or stopped listener */ }
                }
            });
            thread.setDaemon(true);
            thread.start();
        }
        void stop(int unused) throws IOException { listener.close(); }
    }
    private static String partBody(String section) {
        return section.substring(section.indexOf("\r\n\r\n") + 4, section.length() - 2);
    }
}
