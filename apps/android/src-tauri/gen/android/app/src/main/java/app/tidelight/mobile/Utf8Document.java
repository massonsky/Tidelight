package app.tidelight.mobile;

import java.io.IOException;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;

// Content providers can return pipes with no known size. Read one extra byte
// to distinguish an exact fit from a truncated file, including on API 29.
final class Utf8Document {
    static final int PRESET = 64 * 1024;
    static final int LYRICS = 512 * 1024;

    static final class TooLarge extends IOException {}

    static String read(InputStream input, int limit) throws IOException {
        byte[] data = new byte[limit + 1];
        int size = 0;
        while (size < data.length) {
            int count = input.read(data, size, data.length - size);
            if (count < 0) break;
            if (count == 0) throw new IOException("Empty read");
            size += count;
        }
        if (size > limit) throw new TooLarge();
        String text = StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(data, 0, size)).toString();
        return text.startsWith("\uFEFF") ? text.substring(1) : text;
    }
}
