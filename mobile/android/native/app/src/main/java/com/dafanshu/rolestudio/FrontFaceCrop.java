package com.dafanshu.rolestudio;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.PointF;
import android.media.FaceDetector;
import com.getcapacitor.JSObject;

/** Suggests a rectangle locally. A missed detection is not an angle verdict. */
final class FrontFaceCrop {
    static JSObject detect(StudioImages.Encoded image) {
        Bitmap decoded = null, rgb = null;
        try {
            var options = new BitmapFactory.Options();
            options.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(image.bytes, 0, image.bytes.length, options);
            int width = options.outWidth, height = options.outHeight;
            if (width < 2 || height < 2 || Math.max(width, height) > 1024 || width % 2 != 0)
                return status("uncertain");
            decoded = BitmapFactory.decodeByteArray(image.bytes, 0, image.bytes.length);
            if (decoded == null) return status("uncertain");
            rgb = decoded.copy(Bitmap.Config.RGB_565, false);
            if (rgb == null) return status("uncertain");
            var faces = new FaceDetector.Face[2];
            int count = new FaceDetector(width, height, faces.length).findFaces(rgb, faces);
            if (count > 1) return status("multiple");
            if (count == 0 || faces[0] == null || faces[0].confidence() < FaceDetector.Face.CONFIDENCE_THRESHOLD)
                return status("uncertain");
            var face = faces[0];
            if (Math.abs(face.pose(FaceDetector.Face.EULER_Y)) > 24 || Math.abs(face.pose(FaceDetector.Face.EULER_X)) > 25)
                return status("notFront");
            var point = new PointF();
            face.getMidPoint(point);
            if (face.eyesDistance() < 10f) return status("uncertain");
            return status("suggested").put("face", new JSObject().put("x", (double)point.x)
                .put("y", (double)point.y).put("eyeDistance", (double)face.eyesDistance()));
        } finally {
            if (rgb != null && rgb != decoded) rgb.recycle();
            if (decoded != null) decoded.recycle();
        }
    }

    private static JSObject status(String value) { return new JSObject().put("status", value); }
    private FrontFaceCrop() {}
}
