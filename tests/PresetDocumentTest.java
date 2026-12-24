package app.tidelight.mobile;

import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;

public final class PresetDocumentTest {
    private static String chunks(byte[] data, int limit) throws Exception {
        try (InputStream stream = new ByteArrayInputStream(data) {
            @Override public int available() { return 0; }
            @Override public int read(byte[] buf, int offset, int length) {
                return super.read(buf, offset, Math.min(length, 3));
            }
        }) {
            return Utf8Document.read(stream, limit);
        }
    }

    public static void main(String[] args) throws Exception {
        Path source = Path.of(args[0]);
        String text = chunks(Files.readAllBytes(source), Utf8Document.PRESET);
        if (!text.equals(Files.readString(source))) throw new AssertionError("UTF-8 changed");
        Files.writeString(Path.of(args[1]), text);
        if (args.length == 3) {
            String lrc = "\uFEFF[00:00]Тест <00:01>🎧\r\n[00:02]B";
            Files.writeString(Path.of(args[2]), chunks(lrc.getBytes(StandardCharsets.UTF_8), Utf8Document.LYRICS));
        }

        if (Utf8Document.PRESET != 65536 || Utf8Document.LYRICS != 524288)
            throw new AssertionError("Incorrect document limits");
        for (int limit : new int[]{Utf8Document.PRESET, Utf8Document.LYRICS}) {
            byte[] exact = new byte[limit];
            Arrays.fill(exact, (byte) 'x');
            if (chunks(exact, limit).length() != limit) throw new AssertionError("Exact fit");
            if (!chunks(new byte[]{-17,-69,-65,65}, limit).equals("A")) throw new AssertionError("BOM");
            try {
                chunks(new byte[]{-61,40}, limit);
                throw new AssertionError("Malformed UTF-8 accepted");
            } catch (CharacterCodingException expected) {}
            var large = new ByteArrayInputStream(new byte[1000000]);
            try {
                Utf8Document.read(large, limit);
                throw new AssertionError("Oversized file accepted");
            } catch (Utf8Document.TooLarge expected) {
                if (large.available() != 1000000 - limit - 1) throw new AssertionError("Unbounded read");
            }
        }
    }
}
