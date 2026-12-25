package com.dafanshu.rolestudio;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.net.URL;
import java.net.HttpURLConnection;
import java.nio.charset.StandardCharsets;
import java.util.Set;
import java.util.UUID;
import org.json.JSONObject;

/** Separate publishing destination. No image-generation key, redirect, or plaintext persistence. */
final class GalleryPublisher {
    static final String ORIGIN = "https://role-studio-gallery.1091246874.workers.dev";
    static final int MAX_IMAGE = 2 * 1024 * 1024;
    static final Set<String> CATEGORIES = Set.of("人物","穿搭","角色设定","场景","其他");
    static boolean validToken(String value) { return value != null && value.matches("[A-Za-z0-9_-]{43,128}"); }
    static boolean validId(String id) { return id != null && id.matches("[A-Za-z0-9_-]{16,80}"); }
    static final class Failure extends IOException {
        final int status;
        Failure(int status, String message) { super(message); this.status = status; }
    }
    static String error(int status) {
        return switch(status) {
            case 401,403 -> "发布凭证无效或权限不足，请检查设置。";
            case 404 -> "云端暂无此作品。";
            case 409 -> "作品状态已变化，请重新查询。";
            case 413 -> "展示图超过 2 MiB，请缩小后再试。";
            case 429 -> "作品展额度或免费访问限制已达到，请稍后再试，不会升级套餐。";
            case 503 -> "作品展暂不可用或尚未配置发布凭证，请检查设置。";
            default -> "作品展请求失败（HTTP " + status + "），未确认成功，请查询状态。";
        };
    }
    static void validateTitleCategory(String title, String category) {
        if(title == null || title.trim().isEmpty() || title.length()>80 || title.matches("(?s).*[\\x00-\\x1f\\x7f].*") || !CATEGORIES.contains(category))
            throw new IllegalArgumentException("请输入1到80字的标题并选择分类。");
    }
    private static JSONObject call(String token,String path,String method,byte[] body,String type) throws Exception {
        if(!validToken(token))throw new Failure(401,"请先设置作品展专用发布凭证。");
        var url=new URL(ORIGIN+path);
        if(!url.getProtocol().equals("https")||!url.getHost().equals("role-studio-gallery.1091246874.workers.dev")) throw new IOException("Invalid destination");
        HttpURLConnection connection=(HttpURLConnection)url.openConnection();
        connection.setConnectTimeout(15000);connection.setReadTimeout(30000);connection.setInstanceFollowRedirects(false);
        connection.setRequestMethod(method); connection.setRequestProperty("Authorization","Bearer "+token);
        connection.setRequestProperty("Accept","application/json");connection.setRequestProperty("Cache-Control","no-store");
        connection.setRequestProperty("User-Agent","RoleStudioGallery/1.0");
        try {
            if(body!=null){connection.setDoOutput(true);connection.setRequestProperty("Content-Type",type);connection.setFixedLengthStreamingMode(body.length);
                try(var out=connection.getOutputStream()){out.write(body);}}
            int status=connection.getResponseCode();
            if(status<200||status>=300)throw new Failure(status,error(status));
            try(var in=connection.getInputStream();var out=new ByteArrayOutputStream()){
                byte[] chunk=new byte[4096];int read;
                while((read=in.read(chunk))!=-1){if(out.size()+read>131072)throw new IOException("Response too large");out.write(chunk,0,read);}
                return new JSONObject(out.toString(StandardCharsets.UTF_8.name()));
            }
        } finally { connection.disconnect(); }
    }
    static JSONObject usage(String token) throws Exception { return call(token,"/api/admin/usage","GET",null,null); }
    static JSONObject list(String token,int page) throws Exception {
        if(page<1||page>100)throw new IllegalArgumentException("无效页码。");
        return call(token,"/api/admin/works?page="+page,"GET",null,null);
    }
    private static String workPath(String id) {
        if(!validId(id))throw new IllegalArgumentException("无效作品 ID。");
        return "/api/admin/works/"+id;
    }
    static JSONObject get(String token,String id) throws Exception {return call(token,workPath(id),"GET",null,null);}
    static JSONObject withdraw(String token,String id) throws Exception {return call(token,workPath(id),"DELETE",null,null);}
    static JSONObject edit(String token,String id,String title,String category) throws Exception {
        validateTitleCategory(title,category);
        byte[] body=new JSONObject().put("title",title.trim()).put("category",category).toString().getBytes(StandardCharsets.UTF_8);
        return call(token,workPath(id),"POST",body,"application/json");
    }
    static void part(ByteArrayOutputStream out,String boundary,String name,String value) throws IOException {
        out.write(("--"+boundary+"\r\nContent-Disposition: form-data; name=\""+name+"\"\r\n\r\n"+value+"\r\n").getBytes(StandardCharsets.UTF_8));
    }
    static JSONObject publish(String token,String id,String title,String category,String image,boolean consent,boolean temporaryConsent) throws Exception {
        if(!consent||!temporaryConsent)throw new IllegalArgumentException("请确认公开发布、图像授权及临时网址风险。");
        validateTitleCategory(title,category);String path=workPath(id);
        var encoded=StudioImages.reference(image);
        if(!"image/jpeg".equals(encoded.mime)||encoded.bytes.length>MAX_IMAGE)throw new IllegalArgumentException("展示图须为不超过2 MiB的JPEG。");
        String boundary="RoleGallery"+UUID.randomUUID().toString().replace("-","");
        var out=new ByteArrayOutputStream();
        part(out,boundary,"title",title.trim());part(out,boundary,"category",category);part(out,boundary,"kind","ai");
        out.write(("--"+boundary+"\r\nContent-Disposition: form-data; name=\"image\"; filename=\"display.jpg\"\r\nContent-Type: image/jpeg\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
        out.write(encoded.bytes);out.write(("\r\n--"+boundary+"--\r\n").getBytes(StandardCharsets.US_ASCII));
        return call(token,path,"PUT",out.toByteArray(),"multipart/form-data; boundary="+boundary);
    }
}
