package com.dafanshu.rolestudio;

import android.app.Activity;
import android.content.ClipDescription;
import android.content.ClipboardManager;
import android.content.Intent;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.provider.DocumentsContract;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.JSArray;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

/** Native bridge: management results are status-only; page code never reads a stored key. */
@CapacitorPlugin(name = "RoleStudio")
public final class RoleStudioPlugin extends Plugin {
    private static final ExecutorService IO = Executors.newFixedThreadPool(2);
    private static final AtomicBoolean GENERATING = new AtomicBoolean();
    private final AtomicBoolean picking = new AtomicBoolean();
    private final AtomicBoolean destroyed = new AtomicBoolean();
    private GalleryPackInput galleryInput;
    private GalleryZipLibrary galleryZip;
    private FrameAtlasLibrary frameAtlas;
    private BackupDocuments backupDocuments;
    private final CaptionImageSource.Request captionSource = (token, id, version, purpose) ->
        getActivity().runOnUiThread(() -> {
            if (destroyed.get()) CaptionImageSource.respond(token, null);
            else notifyListeners("captionImageRequested", new JSObject().put("token", token)
                .put("id", id).put("version", version).put("purpose", purpose));
        });

    @PluginMethod public void suggestFrontFace(PluginCall call) {
        final String image = call.getString("image");
        IO.execute(() -> {
            try { call.resolve(FrontFaceCrop.detect(StudioImages.reference(image))); }
            catch (Exception failure) { call.resolve(new JSObject().put("status", "uncertain")); }
        });
    }

    @PluginMethod public void openOfficialImageTemplates(PluginCall call) {
        Activity activity = getActivity();
        activity.runOnUiThread(() -> {
            try {
                // Only the public landing page; never forward a prompt, history, or API key.
                var intent = new Intent(Intent.ACTION_VIEW, Uri.parse("https://chatgpt.com/images/"));
                intent.addCategory(Intent.CATEGORY_BROWSABLE);
                activity.startActivity(intent);
                call.resolve();
            } catch (android.content.ActivityNotFoundException | SecurityException failure) {
                call.reject("暂时无法打开网页，请在浏览器访问 chatgpt.com/images/。", "OFFICIAL_IMAGES_UNAVAILABLE");
            }
        });
    }

    @PluginMethod public void openCaptionWorkbench(PluginCall call) {
        var images = call.getArray("images");
        if (images == null || images.length() > 30) { call.reject("无法读取历史列表。", "CAPTION_HISTORY"); return; }
        try {
            var catalog = CaptionCore.catalog(images);
            String selected = call.getString("selectedId");
            var activity = getActivity();
            activity.runOnUiThread(() -> {
                if (destroyed.get() || activity.isFinishing()) { call.reject("合成台未就绪。", "CAPTION_HISTORY"); return; }
                CaptionImageSource.requester = captionSource;
                CaptionWorkbenchActivity.open(activity, catalog, selected);
                call.resolve();
            });
        } catch (Exception failure) { call.reject("无法读取历史列表。", "CAPTION_HISTORY"); }
    }

    @PluginMethod public void provideCaptionImage(PluginCall call) {
        String image = call.getString("dataUrl");
        if (image != null && (image.length() > 22_369_650 ||
            !(image.startsWith("data:image/png;base64,") || image.startsWith("data:image/jpeg;base64,")))) image = null;
        CaptionImageSource.respond(call.getString("token"), image);
        call.resolve();
    }

    @Override public void load() {
        galleryInput = new GalleryPackInput(getContext().getCacheDir());
        galleryZip = new GalleryZipLibrary(getContext().getFilesDir());
        frameAtlas = new FrameAtlasLibrary(getContext().getFilesDir());
        backupDocuments = new BackupDocuments(getContext().getCacheDir());
    }

    @Override protected void handleOnDestroy() {
        destroyed.set(true);
        if (CaptionImageSource.requester == captionSource) CaptionImageSource.requester = null;
        IO.execute(() -> { galleryInput.close(); backupDocuments.close(); });
    }

    private StudioKeyVault vault(CloudImageProviders provider) { return new StudioKeyVault(getContext().getApplicationContext(), provider); }

    private static CloudImageProviders requestProvider(PluginCall call) {
        try { return CloudImageProviders.parse(call.getString("provider")); }
        catch (IllegalArgumentException failure) { call.reject("请选择安卓版支持的厂商。", "INVALID_PROVIDER"); return null; }
    }

    @PluginMethod public void keyStatus(PluginCall call) {
        final var provider = requestProvider(call);
        if (provider == null) return;
        IO.execute(() -> {
            try {
                var credential = vault(provider).resolve();
                var result = new JSObject().put("configured", credential != null);
                if (credential != null && credential.workspaceId != null) result.put("workspaceId", credential.workspaceId);
                call.resolve(result);
            } catch (Exception failure) { call.reject("无法读取本机密钥状态。", "KEY_STORAGE"); }
        });
    }

    @PluginMethod public void saveKey(PluginCall call) {
        String input = call.getString("key");
        call.getData().remove("key");
        final var provider = requestProvider(call);
        if (provider == null) return;
        String key = input == null ? null : input.trim();
        String workspaceId = call.getString("workspaceId");
        if (provider == CloudImageProviders.QWEN && !CloudImageProviders.validWorkspace(workspaceId)) {
            call.reject("请输入百炼 Workspace ID，不能填写网址。", "INVALID_WORKSPACE");
            return;
        }
        if (!StudioKeyVault.validKey(key)) {
            call.reject("请输入有效的 API Key（不含空白字符）。", "INVALID_KEY");
            return;
        }
        if (GENERATING.get()) { rejectBusy(call); return; }
        IO.execute(() -> {
            try { vault(provider).save(key, workspaceId); call.resolve(); }
            catch (Exception failure) { call.reject("本机加密保存失败；没有使用明文存储。", "KEY_STORAGE"); }
        });
    }

    /** Only invoked by the foreground settings paste button; never reads the vault. */
    @PluginMethod public void pasteKeyFromClipboard(PluginCall call) {
        final boolean backupToken = "backup-token".equals(call.getString("purpose"));
        final boolean galleryToken = "gallery-token".equals(call.getString("purpose"));
        var activity = getActivity();
        if (activity == null) { call.reject("当前无法读取剪贴板。", "CLIPBOARD_UNAVAILABLE"); return; }
        activity.runOnUiThread(() -> {
            if (destroyed.get() || !activity.hasWindowFocus()) {
                call.reject("当前无法读取剪贴板。", "CLIPBOARD_UNAVAILABLE");
                return;
            }
            try {
                var clipboard = activity.getSystemService(ClipboardManager.class);
                var clip = clipboard == null ? null : clipboard.getPrimaryClip();
                var item = clip != null && clip.getItemCount() == 1 && clip.getDescription().hasMimeType(ClipDescription.MIMETYPE_TEXT_PLAIN)
                    ? clip.getItemAt(0) : null;
                CharSequence text = item != null && item.getUri() == null && item.getIntent() == null ? item.getText() : null;
                String key = text == null || text.length() > 4096 ? null : text.toString().trim();
                if (galleryToken ? !GalleryPublisher.validToken(key) : backupToken ? !StudioKeyVault.validBackupToken(key) : !StudioKeyVault.validKey(key)) {
                    call.reject(galleryToken ? "剪贴板中没有可粘贴的作品展发布凭证。" : backupToken ? "剪贴板中没有可粘贴的备份 Token。" : "剪贴板中没有可粘贴的 API Key。", "INVALID_CLIPBOARD_KEY");
                    return;
                }
                call.resolve(new JSObject().put("key", key));
            } catch (RuntimeException failure) {
                call.reject("当前无法读取剪贴板。", "CLIPBOARD_UNAVAILABLE");
            }
        });
    }

    /** Copies only the user-entered draft on an explicit foreground action, never the vault. */
    @PluginMethod public void copyGalleryTokenToClipboard(PluginCall call) {
        final String token = call.getString("token");
        if (!GalleryPublisher.validToken(token)) {
            call.reject("请输入有效的作品展发布凭证。", "INVALID_CLIPBOARD_KEY");
            return;
        }
        var activity = getActivity();
        if (activity == null) { call.reject("当前无法使用剪贴板。", "CLIPBOARD_UNAVAILABLE"); return; }
        activity.runOnUiThread(() -> {
            if (destroyed.get() || !activity.hasWindowFocus()) {
                call.reject("当前无法使用剪贴板。", "CLIPBOARD_UNAVAILABLE"); return;
            }
            try {
                var clipboard = activity.getSystemService(ClipboardManager.class);
                if (clipboard == null) { call.reject("当前无法使用剪贴板。", "CLIPBOARD_UNAVAILABLE"); return; }
                var clip = android.content.ClipData.newPlainText("作品展发布凭证", token);
                var extras = new android.os.PersistableBundle();
                extras.putBoolean("android.content.extra.IS_SENSITIVE", true);
                clip.getDescription().setExtras(extras);
                clipboard.setPrimaryClip(clip);
                call.resolve();
            } catch (RuntimeException failure) {
                call.reject("当前无法使用剪贴板。", "CLIPBOARD_UNAVAILABLE");
            }
        });
    }

    @PluginMethod public void clearKey(PluginCall call) {
        final var provider = requestProvider(call);
        if (provider == null) return;
        if (GENERATING.get()) { rejectBusy(call); return; }
        IO.execute(() -> {
            try { vault(provider).clear(); call.resolve(); }
            catch (Exception failure) { call.reject("未能删除本机保存的密钥。", "KEY_STORAGE"); }
        });
    }

    @PluginMethod public void pickImage(PluginCall call) {
        if (!picking.compareAndSet(false, true)) { call.reject("已打开图片选择器。", "PICKER_BUSY"); return; }
        var intent = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("image/*")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        try { startActivityForResult(call, intent, "pickedImage"); }
        catch (RuntimeException failure) {
            picking.set(false);
            call.reject("无法打开系统图片选择器。", "PICKER_UNAVAILABLE");
        }
    }

    @ActivityCallback private void pickedImage(PluginCall call, ActivityResult result) {
        if (call == null) { picking.set(false); return; }
        var uri = result.getData() == null ? null : result.getData().getData();
        if (result.getResultCode() != Activity.RESULT_OK || uri == null) {
            picking.set(false);
            call.resolve(new JSObject().put("cancelled", true));
            return;
        }
        IO.execute(() -> {
            try {
                var image = StudioImages.fromPicker(getContext().getContentResolver(), uri);
                picking.set(false);
                call.resolve(new JSObject().put("dataUrl", image.dataUrl).put("name", image.name));
            } catch (Exception failure) {
                picking.set(false);
                call.reject("无法读取该图片。请选择可在本机打开的普通图片文件。", "IMAGE_READ");
            }
        });
    }

    private static JSObject frameAtlasStatus(FrameAtlasLibrary.Index index) {
        return index == null ? new JSObject().put("installed", false) :
            new JSObject().put("installed", true).put("revision", index.revision()).put("items", index.items());
    }

    @PluginMethod public void frameAtlasStatus(PluginCall call) {
        IO.execute(() -> {
            try { call.resolve(frameAtlasStatus(frameAtlas.status())); }
            catch (Exception failure) { call.reject("无法读取本地画风图鉴，请重新导入 ZIP。", "FRAME_ATLAS_READ"); }
        });
    }

    @PluginMethod public void pickFrameAtlasZip(PluginCall call) {
        if (!picking.compareAndSet(false, true)) { call.reject("已打开系统选择器。", "PICKER_BUSY"); return; }
        var intent = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
            .setType("*/*").putExtra(Intent.EXTRA_MIME_TYPES, new String[] {"application/zip", "application/x-zip-compressed", "application/octet-stream"})
            .putExtra(Intent.EXTRA_LOCAL_ONLY, true).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        try { startActivityForResult(call, intent, "pickedFrameAtlasZip"); }
        catch (RuntimeException failure) {
            picking.set(false); call.reject("无法打开系统文件选择器。", "PICKER_UNAVAILABLE");
        }
    }

    @ActivityCallback private void pickedFrameAtlasZip(PluginCall call, ActivityResult result) {
        if (call == null) { picking.set(false); return; }
        var uri = result.getData() == null ? null : result.getData().getData();
        if (result.getResultCode() != Activity.RESULT_OK || uri == null) {
            picking.set(false); call.resolve(new JSObject().put("cancelled", true)); return;
        }
        if (!"content".equals(uri.getScheme())) {
            picking.set(false); call.reject("请选择本地 ZIP 文件。", "FRAME_ATLAS_FILE"); return;
        }
        IO.execute(() -> {
            try (var input = getContext().getContentResolver().openInputStream(uri)) {
                var index = frameAtlas.install(input, destroyed::get);
                if (!destroyed.get()) call.resolve(frameAtlasStatus(index));
            } catch (Exception failure) {
                if (!destroyed.get()) call.reject("导入失败：请确认是完整 Frame Atlas ZIP（不超过 64 MiB），原有图鉴未替换。", "FRAME_ATLAS_IMPORT");
            } finally { picking.set(false); }
        });
    }

    @PluginMethod public void readFrameAtlasImage(PluginCall call) {
        String revision = call.getString("revision"), path = call.getString("path");
        Integer offset = call.getInt("offset");
        IO.execute(() -> {
            try {
                var part = frameAtlas.read(revision, path, offset);
                call.resolve(new JSObject().put("data", android.util.Base64.encodeToString(part.bytes(), android.util.Base64.NO_WRAP))
                    .put("mime", part.mime()).put("nextOffset", part.nextOffset() == null ? org.json.JSONObject.NULL : part.nextOffset()));
            } catch (Exception failure) { call.reject("原图不可读，请重新打开图鉴。", "FRAME_ATLAS_IMAGE"); }
        });
    }

    @PluginMethod public void clearFrameAtlas(PluginCall call) {
        if (!picking.compareAndSet(false, true)) { call.reject("请先结束导入。", "PICKER_BUSY"); return; }
        IO.execute(() -> {
            try { frameAtlas.clear(); call.resolve(); }
            catch (Exception failure) { call.reject("无法移除本地图鉴。", "FRAME_ATLAS_REMOVE"); }
            finally { picking.set(false); }
        });
    }

    @PluginMethod public void pickGalleryZip(PluginCall call) {
        if (!picking.compareAndSet(false, true)) { call.reject("已打开系统选择器。", "PICKER_BUSY"); return; }
        var intent = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
            .setType("*/*").putExtra(Intent.EXTRA_MIME_TYPES, new String[] {"application/zip", "application/x-zip-compressed", "application/octet-stream"})
            .putExtra(Intent.EXTRA_LOCAL_ONLY, true).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        try { startActivityForResult(call, intent, "pickedGalleryZip"); }
        catch (RuntimeException failure) {
            picking.set(false);
            call.reject("无法打开系统文件选择器。", "PICKER_UNAVAILABLE");
        }
    }

    @ActivityCallback private void pickedGalleryZip(PluginCall call, ActivityResult result) {
        if (call == null) { picking.set(false); return; }
        var uri = result.getData() == null ? null : result.getData().getData();
        if (result.getResultCode() != Activity.RESULT_OK || uri == null) {
            picking.set(false);
            call.resolve(new JSObject().put("cancelled", true));
            return;
        }
        if (!"content".equals(uri.getScheme())) {
            picking.set(false);
            rejectGalleryImport(call, GalleryZipStore.ImportStep.READ);
            return;
        }
        IO.execute(() -> {
            try {
                if (destroyed.get()) return;
                java.io.InputStream input;
                try { input = getContext().getContentResolver().openInputStream(uri); }
                catch (java.io.IOException | RuntimeException failure) {
                    throw new GalleryZipStore.ImportFailure(GalleryZipStore.ImportStep.READ, failure);
                }
                GalleryZipLibrary.ImportResult installed;
                try { installed = galleryZip.install(input, Boolean.TRUE.equals(call.getBoolean("supplement")), destroyed::get); }
                finally { if (input != null) try { input.close(); } catch (java.io.IOException ignored) {} }
                if (!destroyed.get()) call.resolve(galleryStatus(installed.catalog()).put("imported", installed.imported()).put("duplicate", installed.duplicate()));
            } catch (GalleryZipStore.ImportFailure failure) {
                if (!destroyed.get()) rejectGalleryImport(call, failure.step);
            } catch (Exception failure) {
                if (!destroyed.get()) call.reject("素材包导入异常（ZIP-UNEXPECTED）。", "GALLERY_ZIP_IMPORT_UNKNOWN");
            } finally { picking.set(false); }
        });
    }

    private static void rejectGalleryImport(PluginCall call, GalleryZipStore.ImportStep step) {
        String detail = switch (step) {
            case READ -> "无法读取所选文件（ZIP-READ）。请把完整 ZIP 保存到手机本地后再选择。";
            case ARCHIVE -> "ZIP 文件不完整或封装格式不兼容（ZIP-ARCHIVE）。请核对文件大小，不要解压重打包。";
            case CONTENT -> "ZIP 已读到，但素材索引或图片未通过校验（ZIP-CONTENT）。";
            case WRITE -> "无法将素材包写入应用存储（ZIP-WRITE）。";
            case INTERRUPTED -> "导入已中断（ZIP-INTERRUPTED）。";
            case SUPPLEMENT_LIMIT -> "补充包最多保留 8 个，每包限 1000 项和 256 MiB（ZIP-SUPPLEMENT_LIMIT）。";
        };
        call.reject(detail + " 旧素材包未被替换。", "GALLERY_ZIP_IMPORT_" + step.name());
    }

    private static JSObject galleryStatus(GalleryZipLibrary.Catalog index) {
        if (index == null) return new JSObject().put("installed", false);
        return new JSObject().put("installed", true).put("revision", index.revision()).put("count", index.items().size())
            .put("baseInstalled", index.baseInstalled()).put("supplementCount", index.supplementCount());
    }

    @PluginMethod public void galleryZipStatus(PluginCall call) {
        IO.execute(() -> {
            try { call.resolve(galleryStatus(galleryZip.status())); }
            catch (Exception failure) { call.reject("无法打开 ZIP 素材库，请重新导入。", "GALLERY_ZIP_READ"); }
        });
    }

    @PluginMethod public void listGalleryZip(PluginCall call) {
        String revision = call.getString("revision");
        Integer offset = call.getInt("offset");
        IO.execute(() -> {
            try {
                var index = galleryZip.status();
                var page = galleryZip.page(revision, offset);
                var entries = new JSArray();
                for (var entry : page) {
                    var tags = new JSArray();
                    for (var tag : entry.tags()) tags.put(tag);
                    entries.put(new JSObject().put("id", entry.id()).put("slot", entry.slot()).put("name", entry.name()).put("tags", tags));
                }
                int end = offset + page.size();
                call.resolve(new JSObject().put("items", entries).put("nextOffset",
                    end < index.items().size() ? end : org.json.JSONObject.NULL));
            } catch (Exception failure) { call.reject("ZIP 素材索引已变更或不可读，请刷新。", "GALLERY_ZIP_READ"); }
        });
    }

    @PluginMethod public void readGalleryZipImage(PluginCall call) {
        String revision = call.getString("revision"), kind = call.getString("kind");
        Integer id = call.getInt("id"), offset = call.getInt("offset");
        IO.execute(() -> {
            try {
                var part = galleryZip.read(revision, id, kind, offset);
                String data = android.util.Base64.encodeToString(part.data(), android.util.Base64.NO_WRAP);
                call.resolve(new JSObject().put("data", data).put("mime", "image/jpeg").put("nextOffset",
                    part.nextOffset() == null ? org.json.JSONObject.NULL : part.nextOffset()));
            } catch (Exception failure) { call.reject("ZIP 素材图片不可读，请刷新素材库。", "GALLERY_ZIP_READ"); }
        });
    }

    @PluginMethod public void clearGalleryZip(PluginCall call) {
        if (!picking.compareAndSet(false, true)) { call.reject("请先结束正在进行的文件导入。", "PICKER_BUSY"); return; }
        IO.execute(() -> {
            try { galleryZip.clear(Boolean.TRUE.equals(call.getBoolean("supplement"))); call.resolve(); }
            catch (Exception failure) { call.reject("无法移除 ZIP 素材包。", "GALLERY_ZIP_REMOVE"); }
            finally { picking.set(false); }
        });
    }

    @PluginMethod public void pickGalleryPack(PluginCall call) {
        if (!picking.compareAndSet(false, true)) { call.reject("已打开系统选择器。", "PICKER_BUSY"); return; }
        var intent = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
            .setType("*/*").putExtra(Intent.EXTRA_MIME_TYPES, new String[] {"application/json", "application/octet-stream", "text/plain"})
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        try { startActivityForResult(call, intent, "pickedGalleryPack"); }
        catch (RuntimeException failure) {
            picking.set(false);
            call.reject("无法打开系统文件选择器。", "PICKER_UNAVAILABLE");
        }
    }

    @ActivityCallback private void pickedGalleryPack(PluginCall call, ActivityResult result) {
        if (call == null) { picking.set(false); return; }
        var uri = result.getData() == null ? null : result.getData().getData();
        if (result.getResultCode() != Activity.RESULT_OK || uri == null) {
            picking.set(false);
            call.resolve(new JSObject().put("cancelled", true));
            return;
        }
        if (!"content".equals(uri.getScheme())) {
            picking.set(false);
            call.reject("请选择系统文件中的本地 JSON 素材包。", "GALLERY_READ");
            return;
        }
        IO.execute(() -> {
            try {
                String token;
                try (var input = getContext().getContentResolver().openInputStream(uri)) {
                    if (destroyed.get()) return;
                    token = galleryInput.stage(input);
                }
                if (destroyed.get()) { galleryInput.close(token); return; }
                call.resolve(new JSObject().put("token", token).put("size", galleryInput.size(token)));
            } catch (Exception failure) {
                galleryInput.close();
                call.reject("无法读取素材包。请选择可用的 JSON 文件，大小不超过 40 MiB。", "GALLERY_READ");
            } finally { picking.set(false); }
        });
    }

    @PluginMethod public void readGalleryPackChunk(PluginCall call) {
        String token = call.getString("token");
        Integer offset = call.getInt("offset");
        IO.execute(() -> {
            try {
                if (offset == null) throw new IllegalArgumentException("Missing offset");
                byte[] bytes = galleryInput.chunk(token, offset);
                String data = android.util.Base64.encodeToString(bytes, android.util.Base64.NO_WRAP);
                call.resolve(new JSObject().put("data", data));
            } catch (Exception failure) {
                call.reject("素材包读取中断，请重新选择文件。", "GALLERY_READ");
            }
        });
    }

    @PluginMethod public void closeGalleryPack(PluginCall call) {
        String token = call.getString("token");
        IO.execute(() -> { galleryInput.close(token); call.resolve(); });
    }

    @PluginMethod public void pickBackup(PluginCall call) {
        var intent = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
            .setType("*/*").putExtra(Intent.EXTRA_MIME_TYPES, new String[] {"application/json", "application/octet-stream", "text/plain"})
            .putExtra(Intent.EXTRA_LOCAL_ONLY, true).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        openBackupPicker(call, intent, "pickedBackup");
    }

    @ActivityCallback private void pickedBackup(PluginCall call, ActivityResult result) {
        if (call == null) { picking.set(false); return; }
        var uri = result.getData() == null ? null : result.getData().getData();
        if (result.getResultCode() != Activity.RESULT_OK || uri == null) {
            picking.set(false);
            call.resolve(new JSObject().put("cancelled", true));
            return;
        }
        if (!"content".equals(uri.getScheme())) {
            picking.set(false);
            call.reject("请选择系统文件中的备份。", "BACKUP_READ");
            return;
        }
        IO.execute(() -> {
            BackupDocuments.Read staged = null;
            try {
                if (destroyed.get()) return;
                try (var input = getContext().getContentResolver().openInputStream(uri)) {
                    staged = backupDocuments.stage(input);
                }
                if (destroyed.get()) { backupDocuments.closeRead(staged.token()); return; }
                call.resolve(new JSObject().put("token", staged.token()).put("size", staged.size()));
            } catch (Exception failure) {
                if (staged != null) backupDocuments.closeRead(staged.token());
                call.reject("无法读取备份。请选择可读取且不超过 50 MiB 的文件。", "BACKUP_READ");
            } finally { picking.set(false); }
        });
    }

    @PluginMethod public void readBackupChunk(PluginCall call) {
        String token = call.getString("token");
        Integer offset = call.getInt("offset");
        IO.execute(() -> {
            try { call.resolve(new JSObject().put("data", backupDocuments.read(token, offset))); }
            catch (Exception failure) { call.reject("备份读取中断，请重新选择文件。", "BACKUP_READ"); }
        });
    }

    @PluginMethod public void closeBackupRead(PluginCall call) {
        String token = call.getString("token");
        IO.execute(() -> { if (token != null) backupDocuments.closeRead(token); call.resolve(); });
    }

    @PluginMethod public void createBackup(PluginCall call) {
        Integer size = call.getInt("size");
        if (!BackupDocuments.validSize(size)) { call.reject("备份不能为空或超过 50 MiB。", "BACKUP_SIZE"); return; }
        var intent = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
            .setType("application/json").putExtra(Intent.EXTRA_TITLE, "role-studio-android-backup.json")
            .putExtra(Intent.EXTRA_LOCAL_ONLY, true).addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        openBackupPicker(call, intent, "pickedBackupDestination");
    }

    private void openBackupPicker(PluginCall call, Intent intent, String callback) {
        if (!picking.compareAndSet(false, true)) { call.reject("已打开系统选择器。", "PICKER_BUSY"); return; }
        try { startActivityForResult(call, intent, callback); }
        catch (RuntimeException failure) {
            picking.set(false);
            call.reject("无法打开系统文件选择器。", "PICKER_UNAVAILABLE");
        }
    }

    @ActivityCallback private void pickedBackupDestination(PluginCall call, ActivityResult result) {
        if (call == null) { picking.set(false); return; }
        var uri = result.getData() == null ? null : result.getData().getData();
        if (result.getResultCode() != Activity.RESULT_OK || uri == null) {
            picking.set(false);
            call.resolve(new JSObject().put("cancelled", true));
            return;
        }
        if (!"content".equals(uri.getScheme())) {
            picking.set(false);
            call.reject("请选择系统文件中的备份位置。", "BACKUP_WRITE");
            return;
        }
        var context = getContext().getApplicationContext();
        var resolver = context.getContentResolver();
        // ACTION_CREATE_DOCUMENT cannot overwrite an existing file. Only its newly issued
        // document URI is considered for best-effort removal on cancellation or failure.
        BackupDocuments.Destination destination = new BackupDocuments.Destination() {
            @Override public java.io.OutputStream open() throws java.io.IOException {
                return resolver.openOutputStream(uri, "wt");
            }
            @Override public void discard() {
                try { if (DocumentsContract.isDocumentUri(context, uri)) DocumentsContract.deleteDocument(resolver, uri); }
                catch (Exception ignored) { /* Document provider may not support removal. */ }
            }
        };
        IO.execute(() -> {
            try {
                if (destroyed.get()) { destination.discard(); return; }
                Integer size = call.getInt("size");
                if (!BackupDocuments.validSize(size)) throw new IllegalArgumentException("Invalid backup size");
                String token = backupDocuments.create(size, destination);
                if (destroyed.get()) { backupDocuments.cancel(token); return; }
                call.resolve(new JSObject().put("token", token));
            } catch (Exception failure) {
                destination.discard();
                call.reject("无法创建备份文件，请选择其他位置后重试。", "BACKUP_WRITE");
            } finally { picking.set(false); }
        });
    }

    @PluginMethod public void writeBackupChunk(PluginCall call) {
        String token = call.getString("token"), data = call.getString("data");
        Integer offset = call.getInt("offset");
        call.getData().remove("data");
        IO.execute(() -> {
            try { backupDocuments.write(token, offset, data); call.resolve(); }
            catch (Exception failure) { call.reject("备份写入中断，请重新导出。", "BACKUP_WRITE"); }
        });
    }

    @PluginMethod public void finishBackup(PluginCall call) {
        String token = call.getString("token");
        IO.execute(() -> {
            try { backupDocuments.finish(token); call.resolve(); }
            catch (Exception failure) { call.reject("备份未完整保存，请重新导出。", "BACKUP_WRITE"); }
        });
    }

    @PluginMethod public void cancelBackup(PluginCall call) {
        String token = call.getString("token");
        IO.execute(() -> { if (token != null) backupDocuments.cancel(token); call.resolve(); });
    }

    private static final ExecutorService BACKUP_IO = Executors.newSingleThreadExecutor();
    private StudioKeyVault backupVault() { return new StudioKeyVault(getContext().getApplicationContext(), null); }

    // Origin + random binding are encrypted with the backup credential. A different token
    // or origin never silently sends the old account's pending images to the new account.
    private record BackupConnection(okhttp3.HttpUrl origin, String binding, String token, boolean enabled) {}
    private BackupConnection backupConnection() throws Exception {
        var stored = backupVault().resolve();
        if (stored == null) return null;
        String[] parts = stored.workspaceId.split(";", 3);
        if (parts.length != 3 || !RemoteBackupClient.validId(parts[0]) || !parts[1].matches("[01]"))
            throw new IllegalStateException("Backup connection record");
        return new BackupConnection(RemoteBackupClient.origin(parts[2], true), parts[0], stored.key, "1".equals(parts[1]));
    }
    private JSObject backupStatus(BackupConnection connection) throws Exception {
        var info = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
        var status = new JSObject().put("configured", connection != null)
            .put("enabled", connection != null && connection.enabled)
            .put("appVersionCode", info.getLongVersionCode());
        if (connection != null) status.put("origin", connection.origin.toString()).put("binding", connection.binding);
        return status;
    }

    private static final ExecutorService GALLERY_IO = Executors.newSingleThreadExecutor();
    private StudioKeyVault galleryVault() { return new StudioKeyVault(getContext().getApplicationContext(), null, true); }
    private String galleryToken() throws Exception {
        var vault=galleryVault();
        var stored=vault.resolve();
        if (stored == null) throw new GalleryPublisher.Failure(401, "请先配置作品展专用发布凭证。");
        return GalleryPublisher.resolveCredential(stored.workspaceId,stored.key,GalleryPublisher::verifyUsage,vault::save);
    }

    @PluginMethod public void galleryStatus(PluginCall call) {
        GALLERY_IO.execute(() -> {
            try {
                var stored=galleryVault().resolve();
                boolean configured=stored != null && GalleryPublisher.validStoredCredential(stored.workspaceId,stored.key);
                call.resolve(new JSObject().put("configured",configured).put("migrationPending",configured && GalleryPublisher.isLegacyOrigin(stored.workspaceId)));
            } catch(Exception failure) { call.reject("无法读取本机作品展配置。", "GALLERY_STORAGE"); }
        });
    }

    @PluginMethod public void galleryConfigure(PluginCall call) {
        final String token=call.getString("token", "").trim();
        call.getData().remove("token");
        GALLERY_IO.execute(() -> {
            try {
                if(!GalleryPublisher.validToken(token))throw new IllegalArgumentException("发布凭证需要43到128个字母、数字、下划线或连字符。");
                GalleryPublisher.verifyUsage(token); // Verify the fixed neutral Pages endpoint before replacing the local credential.
                galleryVault().save(token,GalleryPublisher.ORIGIN);
                call.resolve(new JSObject().put("configured",true));
            } catch(GalleryPublisher.Failure failure){call.reject(failure.getMessage(),"GALLERY_"+failure.status);}
            catch(IllegalArgumentException failure){call.reject(failure.getMessage(),"GALLERY_INPUT");}
            catch(Exception failure){call.reject("连接或加密保存失败；原配置未主动清除。","GALLERY_CONFIG");}
        });
    }

    @PluginMethod public void galleryOpen(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            try { getActivity().startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(GalleryPublisher.ORIGIN))); call.resolve(); }
            catch(Exception failure) { call.reject("无法打开作品展。","GALLERY_OPEN"); }
        });
    }

    @PluginMethod public void galleryClear(PluginCall call) {
        GALLERY_IO.execute(() -> {
            try { galleryVault().clear(); call.resolve(new JSObject().put("configured",false)); }
            catch(Exception failure){call.reject("无法清除作品展凭证。","GALLERY_STORAGE");}
        });
    }

    @PluginMethod public void galleryRequest(PluginCall call) {
        final String operation=call.getString("operation","");
        final String id=call.getString("id",""),title=call.getString("title",""),category=call.getString("category","");
        final String image=call.getString("image","");
        call.getData().remove("image");
        final boolean consent=Boolean.TRUE.equals(call.getBoolean("consent",false));
        final int page=call.getInt("page",1);
        GALLERY_IO.execute(() -> {
            try {
                String token=galleryToken();
                var result=switch(operation) {
                    case "usage" -> GalleryPublisher.usage(token);
                    case "list" -> GalleryPublisher.list(token,page);
                    case "get" -> GalleryPublisher.get(token,id);
                    case "publish" -> GalleryPublisher.publish(token,id,title,category,image,consent);
                    case "edit" -> GalleryPublisher.edit(token,id,title,category);
                    case "withdraw" -> { if(!consent)throw new IllegalArgumentException("请确认公开作品撤下。"); yield GalleryPublisher.withdraw(token,id); }
                    default -> throw new IllegalArgumentException("不支持的作品展操作。");
                };
                call.resolve(new JSObject().put("ok",true).put("data",result));
            } catch(GalleryPublisher.Failure failure){call.resolve(new JSObject().put("ok",false).put("status",failure.status).put("message",failure.getMessage()));}
            catch(IllegalArgumentException failure){call.resolve(new JSObject().put("ok",false).put("status",400).put("message",failure.getMessage()));}
            catch(Exception failure){call.resolve(new JSObject().put("ok",false).put("status",0).put("message","作品展连接失败，勿重复创建作品；请先查询发布状态。"));}
        });
    }

    @PluginMethod public void remoteBackupStatus(PluginCall call) {
        BACKUP_IO.execute(() -> {
            try { call.resolve(backupStatus(backupConnection())); }
            catch (Exception failure) { call.reject("无法读取本机备份配置。", "BACKUP_STORAGE"); }
        });
    }

    private java.io.File backupPreviewDir() {
        return new java.io.File(getContext().getCacheDir(), "remote-backup-previews");
    }

    @PluginMethod public void remoteBackupConfigure(PluginCall call) {
        final String suppliedToken = call.getString("token", "").trim();
        call.getData().remove("token");
        final String address = call.getString("origin", "");
        final boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        final boolean allowPlain = Boolean.TRUE.equals(call.getBoolean("allowPlainHttp", false));
        BACKUP_IO.execute(() -> {
            try {
                var origin = RemoteBackupClient.origin(address, allowPlain);
                var previous = backupConnection();
                boolean sameOrigin = previous != null && previous.origin.equals(origin);
                final String token = suppliedToken.isEmpty() && sameOrigin ? previous.token : suppliedToken;
                if (!StudioKeyVault.validBackupToken(token)) {
                    call.reject("请输入此地址的备份专用 Token。", "BACKUP_CONFIG");
                    return;
                }
                String binding = sameOrigin && token.equals(previous.token) ? previous.binding : java.util.UUID.randomUUID().toString();
                backupVault().save(token, binding + ";" + (enabled ? "1" : "0") + ";" + origin);
                if (previous == null || !binding.equals(previous.binding)) RemoteBackupPreviewCache.clear(backupPreviewDir());
                call.resolve(backupStatus(new BackupConnection(origin, binding, token, enabled)));
            } catch (IllegalArgumentException invalid) {
                call.reject(invalid.getMessage(), "BACKUP_CONFIG");
            } catch (Exception failure) { call.reject("备份配置未能保存，请检查本机安全存储。", "BACKUP_STORAGE"); }
        });
    }

    @PluginMethod public void remoteBackupClear(PluginCall call) {
        BACKUP_IO.execute(() -> {
            try { backupVault().clear(); RemoteBackupPreviewCache.clear(backupPreviewDir()); call.resolve(backupStatus(null)); }
            catch (Exception failure) { call.reject("无法清除本机备份配置。", "BACKUP_STORAGE"); }
        });
    }

    @PluginMethod public void remoteBackupRequest(PluginCall call) {
        final String operation = call.getString("operation", "");
        final String id = call.getString("id");
        final String binding = call.getString("binding");
        final String cursor = call.getString("cursor");
        final String revision = call.getString("resultSha256");
        final var metadata = call.getObject("metadata");
        final String image = call.getString("image");
        call.getData().remove("image");
        BACKUP_IO.execute(() -> {
            try {
                var connection = backupConnection();
                if (connection == null || !connection.binding.equals(binding) || ("upload".equals(operation) && !connection.enabled)) {
                    call.resolve(new JSObject().put("ok", false).put("code", "BACKUP_PAUSED").put("message", "备份已暂停或服务配置已变更。"));
                    return;
                }
                if (!"list".equals(operation) && !RemoteBackupClient.validId(id))
                    throw new IllegalArgumentException("无效的备份 ID。");
                var result = new JSObject().put("ok", true);
                switch (operation) {
                    case "list" -> result.put("data", RemoteBackupClient.list(connection.origin, connection.token, cursor));
                    case "detail" -> result.put("data", RemoteBackupClient.detail(connection.origin, connection.token, id));
                    case "previewCached" -> {
                        String preview = RemoteBackupPreviewCache.peek(backupPreviewDir(), binding, id, revision);
                        result.put("data", preview == null ? new JSObject() : new JSObject().put("dataUrl", preview));
                    }
                    case "preview" -> {
                        String preview = RemoteBackupPreviewCache.get(backupPreviewDir(), binding, id, revision, () -> {
                            var original = RemoteBackupClient.download(connection.origin, connection.token, id,
                                RemoteBackupPreviewCache.validRevision(revision) ? revision : null);
                            try { return StudioImages.previewJpeg(original); }
                            catch (Exception failure) { throw new RemoteBackupClient.Failure("BACKUP_PREVIEW", "原图已校验，但无法生成预览。", 0); }
                        });
                        result.put("data", new JSObject().put("dataUrl", preview));
                    }
                    case "download" -> {
                        var original = RemoteBackupClient.download(connection.origin, connection.token, id);
                        try { StudioImages.saveVerified(getContext().getContentResolver(), original, "role-studio-backup-" + id); }
                        catch (Exception failure) { throw new RemoteBackupClient.Failure("BACKUP_ALBUM", "原图已校验，但无法写入相册。", 0); }
                    }
                    case "upload", "uploadManual" -> {
                        if (metadata == null) throw new IllegalArgumentException("缺少备份元数据。");
                        var original = StudioImages.backupImage(image);
                        RemoteBackupClient.upload(connection.origin, connection.token, id, metadata, original.mime, original.bytes, "uploadManual".equals(operation));
                    }
                    default -> throw new IllegalArgumentException("不支持的备份操作。");
                }
                call.resolve(result);
            } catch (RemoteBackupClient.Failure failure) {
                call.resolve(new JSObject().put("ok", false).put("code", failure.code).put("message", failure.getMessage()).put("retryAt", failure.retryAt));
            } catch (javax.net.ssl.SSLException tls) {
                call.resolve(new JSObject().put("ok", false).put("code", "BACKUP_TLS").put("message", "HTTPS 证书校验失败，请检查服务证书，不会跳过校验。"));
            } catch (java.io.IOException network) {
                call.resolve(new JSObject().put("ok", false).put("code", "BACKUP_RETRY").put("message", "备份服务未能连接或中途断开。"));
            } catch (IllegalArgumentException invalid) {
                call.resolve(new JSObject().put("ok", false).put("code", "BACKUP_INVALID").put("message", invalid.getMessage()));
            } catch (Exception failure) {
                call.resolve(new JSObject().put("ok", false).put("code", "BACKUP_LOCAL").put("message", "本机无法处理这次备份。"));
            }
        });
    }

    @PluginMethod public void extractOutfitStyle(PluginCall call) {
        final String image = call.getString("image");
        if (image == null) { call.reject("请先选择一张服饰图。", "OUTFIT_EXTRACT"); return; }
        final boolean cachedOnly = Boolean.TRUE.equals(call.getBoolean("cachedOnly", false));
        if (!cachedOnly && !GENERATING.compareAndSet(false, true)) { rejectBusy(call); return; }
        IO.execute(() -> {
            try {
                var context = getContext().getApplicationContext();
                var result = new CaptionModel(context, new CaptionStorage(context)).extractOutfit(image, cachedOnly);
                call.resolve(new JSObject(result.toString()));
            } catch (CaptionModel.Failure failure) {
                call.reject(failure.getMessage(), "OUTFIT_EXTRACT");
            } catch (IllegalArgumentException invalid) {
                call.reject("服饰图无法读取，请重新选择本机 PNG 或 JPEG。", "OUTFIT_EXTRACT");
            } catch (Exception failure) {
                call.reject("未能提取款式，原说明未改动。请核对用量后再试。", "OUTFIT_EXTRACT");
            } finally { if (!cachedOnly) GENERATING.set(false); }
        });
    }

    @PluginMethod public void extractPoseDescription(PluginCall call) {
        final String image = call.getString("image");
        if (image == null) { call.reject("请先选择一张姿势图。", "POSE_EXTRACT"); return; }
        if (!GENERATING.compareAndSet(false, true)) { rejectBusy(call); return; }
        IO.execute(() -> {
            try {
                var context = getContext().getApplicationContext();
                var result = new CaptionModel(context, new CaptionStorage(context)).extractPose(image);
                call.resolve(new JSObject(result.toString()));
            } catch (CaptionModel.Failure failure) {
                call.reject(failure.getMessage(), "POSE_EXTRACT");
            } catch (IllegalArgumentException invalid) {
                call.reject("姿势图无法读取，请重新选择本机 PNG 或 JPEG。", "POSE_EXTRACT");
            } catch (Exception failure) {
                call.reject("未能识别姿势，原描述未改动。请核对用量后再试。", "POSE_EXTRACT");
            } finally { GENERATING.set(false); }
        });
    }

    @PluginMethod public void promptAgent(PluginCall call) {
        final String model=call.getString("model"), operation=call.getString("operation"), input=call.getString("context");
        final Integer maxTokens=call.getInt("maxTokens");
        final var images=call.getArray("images");
        if (images==null || !PromptAgentPolicy.valid(model,operation,input,maxTokens,images.length())) {
            call.reject("Agent 请求参数无效。", "AGENT_INVALID"); return;
        }
        if (!GENERATING.compareAndSet(false,true)) { rejectBusy(call); return; }
        IO.execute(() -> {
            try {
                var context=getContext().getApplicationContext();
                var encoded=new ArrayList<String>();
                long total=0;
                for(int i=0;i<images.length();i++) {
                    if (!(images.opt(i) instanceof String image)) throw new IllegalArgumentException();
                    var source=StudioImages.reference(image);
                    total+=source.bytes.length;
                    if(total>8L*1024*1024) throw new IllegalArgumentException("Agent images too large");
                    encoded.add(StudioImages.previewJpeg(source));
                }
                if (destroyed.get()) return;
                var result=new CaptionModel(context,new CaptionStorage(context)).promptAgent(model,operation,new org.json.JSONObject(input),encoded,maxTokens);
                if (!destroyed.get()) call.resolve(new JSObject(result.toString()));
            } catch(CaptionModel.Failure failure) {
                call.reject(failure.getMessage(),failure.unknown?"AGENT_UNKNOWN":"AGENT_FAILURE");
            } catch(Exception failure) {
                call.reject("Agent 未完成或返回格式无效；没有自动重试，请先核对用量。","AGENT_FAILURE");
            } finally { GENERATING.set(false); }
        });
    }

    @PluginMethod public void moderate(PluginCall call) {
        final String prompt = call.getString("prompt");
        final var inputs = call.getArray("images");
        if (inputs == null || !OpenAiModeration.validForm(prompt, inputs.length())) {
            call.reject("请检查最终提示词，并选择 1 至 6 张可发送的本地参考图。", "MODERATION_FORM");
            return;
        }
        if (!GENERATING.compareAndSet(false, true)) {
            call.reject("另一项图像操作正在处理，请完成后再审核。", "MODERATION_BUSY");
            return;
        }
        IO.execute(() -> {
            try {
                var images = new ArrayList<String>();
                int total = 0;
                for (int i = 0; i < inputs.length(); i++) {
                    if (!(inputs.opt(i) instanceof String input)) throw new IllegalArgumentException();
                    total += StudioImages.reference(input).bytes.length;
                    if (total > OpenAiImageEdits.MAX_TOTAL_REFERENCE_BYTES) throw new IllegalArgumentException();
                    images.add(input);
                }
                if (destroyed.get()) return;
                final StudioKeyVault.Credential credential;
                try { credential = vault(CloudImageProviders.GPT).resolve(); }
                catch (Exception failure) { call.reject("本机密钥不能解密，请重新配置。", "MODERATION_KEY_STORAGE"); return; }
                if (credential == null) { call.reject("请先配置 OpenAI 的 API Key。", "MODERATION_KEY_REQUIRED"); return; }
                if (!destroyed.get()) {
                    var report = OpenAiModeration.check(credential.key, prompt, images);
                    if (!destroyed.get()) call.resolve(new JSObject(report.toString()));
                }
            } catch (IllegalArgumentException failure) {
                call.reject("参考图须是有效的本地 PNG/JPEG，单张最多 5 MiB，合计最多 24 MiB。未跳过任何图片。", "MODERATION_REFERENCES");
            } catch (OpenAiImageEdits.Failure failure) {
                call.reject(failure.getMessage(), failure.code, failure.diagnostics);
            } catch (Exception failure) {
                call.reject("未收到审核结果，不会自动重试。", "MODERATION_FAILURE");
            } finally { GENERATING.set(false); }
        });
    }

    @PluginMethod public void generate(PluginCall call) {
        final var provider = requestProvider(call);
        if (provider == null) return;
        final String model = call.getString("model"), prompt = call.getString("prompt");
        final String size = call.getString("size"), quality = call.getString("quality");
        final var inputs = call.getArray("images");
        if (inputs == null || !provider.validForm(model, prompt, size, quality, inputs.length())) {
            call.reject(provider == CloudImageProviders.GPT
                ? "请检查模型、提示词及选项（参考图最多 " + provider.limit + " 张）。"
                : "请检查模型、提示词及选项，并选 1 至 " + provider.limit + " 张本地参考图。", "INVALID_FORM");
            return;
        }
        if (!GENERATING.compareAndSet(false, true)) { rejectBusy(call); return; }
        IO.execute(() -> {
            try {
                var images = new ArrayList<StudioImages.Encoded>();
                int total = 0;
                for (int index = 0; index < inputs.length(); index++) {
                    Object value = inputs.opt(index);
                    if (!(value instanceof String)) throw new IllegalArgumentException("Unsupported reference");
                    var image = StudioImages.reference((String) value);
                    total += image.bytes.length;
                    if (total > provider.maxTotalReferenceBytes()) throw new IllegalArgumentException("References too large");
                    images.add(image);
                }
                final StudioKeyVault.Credential credential;
                try { credential = vault(provider).resolve(); }
                catch (Exception failure) { call.reject("本机密钥不能解密，请清除后重新输入。", "KEY_STORAGE"); return; }
                if (credential == null) { call.reject("请先配置 " + provider.display + " 的 API Key。", "KEY_REQUIRED"); return; }
                var png = provider.generate(credential.key, credential.workspaceId, model, prompt, size, quality, images);
                call.resolve(new JSObject().put("dataUrl", StudioImages.pngDataUrl(png)));
            } catch (IllegalArgumentException failure) {
                call.reject("参考图须是有效的本地 PNG/JPEG，单张最多 5 MiB、合计最多 " + (provider.maxTotalReferenceBytes() / (1024 * 1024)) + " MiB。", "INVALID_REFERENCES");
            } catch (OpenAiImageEdits.Failure failure) {
                call.reject(failure.getMessage(), failure.code, failure.diagnostics);
            } catch (Exception failure) {
                call.reject("未收到可保存的生成结果。不会自动重试，请先核对用量。", "GENERATION_FAILURE");
            } finally { GENERATING.set(false); }
        });
    }

    @PluginMethod public void editHead(PluginCall call) { editOpenAiSelection(call, true); }

    @PluginMethod public void editGarment(PluginCall call) { editOpenAiSelection(call, false); }

    /** Same-view body edit. First reference is the target canvas; optional
     * donor crops follow it. The mask is in target coordinates only. */
    @PluginMethod public void editBodySelection(PluginCall call) {
        final String quality = call.getString("quality"), model = call.getString("model"),
            prompt = call.getString("prompt"), size = call.getString("size"),
            baseUrl = call.getString("base"), maskUrl = call.getString("mask");
        final var inputs = call.getArray("references");
        if (!Boolean.TRUE.equals(call.getBoolean("consent", false)) || "auto".equals(size) ||
            !OpenAiImageEdits.validForm(model, prompt, size, quality) || baseUrl == null || maskUrl == null ||
            inputs == null || inputs.length() >= OpenAiImageEdits.MAX_REFERENCES) {
            call.reject("请确认图片使用权限、OpenAI 模型、底图和目标编辑选区；参考图总数最多 6 张。", "INVALID_FORM");
            return;
        }
        if (!GENERATING.compareAndSet(false, true)) { rejectBusy(call); return; }
        IO.execute(() -> {
            try {
                var base = StudioImages.reference(baseUrl);
                var mask = StudioImages.reference(maskUrl);
                if (!matchesEditPng(base, size) || !matchesEditPng(mask, size)) throw new IllegalArgumentException("Invalid edit size");
                var images = new ArrayList<StudioImages.Encoded>();
                images.add(base);
                long total = (long) base.bytes.length + mask.bytes.length;
                if (total > OpenAiImageEdits.MAX_TOTAL_REFERENCE_BYTES) throw new IllegalArgumentException("References too large");
                for (int index = 0; index < inputs.length(); index++) {
                    Object value = inputs.opt(index);
                    if (!(value instanceof String)) throw new IllegalArgumentException("Unsupported reference");
                    var image = StudioImages.reference((String) value);
                    total += image.bytes.length;
                    if (total > OpenAiImageEdits.MAX_TOTAL_REFERENCE_BYTES) throw new IllegalArgumentException("References too large");
                    images.add(image);
                }
                final StudioKeyVault.Credential credential;
                try { credential = vault(CloudImageProviders.GPT).resolve(); }
                catch (Exception failure) { call.reject("本机密钥不能解密，请清除后重新输入。", "KEY_STORAGE"); return; }
                if (credential == null) { call.reject("请先配置 OpenAI 的 API Key。", "KEY_REQUIRED"); return; }
                var png = OpenAiImageEdits.generate(credential.key, model, prompt, size, quality, images, mask);
                call.resolve(new JSObject().put("dataUrl", StudioImages.pngDataUrl(png)));
            } catch (IllegalArgumentException failure) {
                call.reject("底图、裁切参考、编辑范围或返回图片不符合要求，请检查尺寸及用量。", "INVALID_REFERENCES");
            } catch (OpenAiImageEdits.Failure failure) {
                call.reject(failure.getMessage(), failure.code, failure.diagnostics);
            } catch (Exception failure) {
                call.reject("未收到可保存的局部修订结果。不会自动重试，请先核对用量。", "GENERATION_FAILURE");
            } finally { GENERATING.set(false); }
        });
    }

    private void editOpenAiSelection(PluginCall call, boolean head) {
        final String quality = head ? "medium" : call.getString("quality");
        final String model = call.getString("model"), prompt = call.getString("prompt"), size = call.getString("size");
        final String baseUrl = call.getString("base"), identityUrl = call.getString("identity"), maskUrl = call.getString("mask");
        if (!Boolean.TRUE.equals(call.getBoolean("consent", false)) || "auto".equals(size) ||
            !OpenAiImageEdits.validForm(model, prompt, size, quality) || baseUrl == null || (head && identityUrl == null) || maskUrl == null) {
            call.reject(head ? "请确认图片使用权限并选定合适的底图、头部参考和修改范围。"
                : "请确认图片使用权限并选定合适的底图和衣物修改范围。", "INVALID_FORM");
            return;
        }
        if (!GENERATING.compareAndSet(false, true)) { rejectBusy(call); return; }
        IO.execute(() -> {
            try {
                var base = StudioImages.reference(baseUrl);
                var images = head ? java.util.List.of(base, StudioImages.reference(identityUrl)) : java.util.List.of(base);
                var mask = StudioImages.reference(maskUrl);
                if (!matchesEditPng(base, size) || !matchesEditPng(mask, size)) throw new IllegalArgumentException("Invalid edit size");
                final StudioKeyVault.Credential credential;
                try { credential = vault(CloudImageProviders.GPT).resolve(); }
                catch (Exception failure) { call.reject("本机密钥不能解密，请清除后重新输入。", "KEY_STORAGE"); return; }
                if (credential == null) { call.reject("请先配置 OpenAI 的 API Key。", "KEY_REQUIRED"); return; }
                var png = OpenAiImageEdits.generate(credential.key, model, prompt, size, quality, images, mask);
                call.resolve(new JSObject().put("dataUrl", StudioImages.pngDataUrl(png)));
            } catch (IllegalArgumentException failure) {
                call.reject("底图、参考图或编辑范围无效。图片单张最多 5 MiB，底图与选区须同尺寸。", "INVALID_REFERENCES");
            } catch (OpenAiImageEdits.Failure failure) {
                call.reject(failure.getMessage(), failure.code, failure.diagnostics);
            } catch (Exception failure) {
                call.reject("未收到可保存的局部编辑结果。不会自动重试，请先核对用量。", "GENERATION_FAILURE");
            } finally { GENERATING.set(false); }
        });
    }

    private static boolean matchesEditPng(StudioImages.Encoded image, String size) {
        if (!"image/png".equals(image.mime)) return false;
        var bounds = new BitmapFactory.Options();
        bounds.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(image.bytes, 0, image.bytes.length, bounds);
        return size.equals(bounds.outWidth + "x" + bounds.outHeight);
    }

    @PluginMethod public void saveImage(PluginCall call) {
        String image = call.getString("dataUrl"), name = call.getString("name");
        IO.execute(() -> {
            try { StudioImages.save(getContext().getContentResolver(), image, name); call.resolve(); }
            catch (StudioImages.InvalidAlbumImage failure) { call.reject("本机图片不是有效的 PNG，无法保存到相册。", "IMAGE_SAVE_INVALID"); }
            catch (SecurityException failure) { call.reject("系统拒绝写入相册。请检查系统的存储访问限制。", "IMAGE_SAVE_DENIED"); }
            catch (Exception failure) { call.reject("系统未能写入相册。请检查剩余存储空间，稍后重试。", "IMAGE_SAVE_STORAGE"); }
        });
    }

    private static void rejectBusy(PluginCall call) {
        call.reject("已有生成请求在处理，请等待；不会重复提交。", "GENERATION_BUSY");
    }
}
