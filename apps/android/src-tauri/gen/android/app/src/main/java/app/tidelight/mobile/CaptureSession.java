package app.tidelight.mobile;

import java.util.function.Consumer;

// Accessed on the Android main thread. IDs never leave this process or persist
// across starts. A delayed service intent cannot reuse a cancelled projection.
final class CaptureSession {
    private long sequence;
    private long owner;
    private Consumer<String> pending;

    long begin(Consumer<String> reply) {
        if (owner != 0) return 0;
        pending = reply;
        owner = ++sequence;
        return owner;
    }

    boolean waiting(long id) {
        return id != 0 && id == owner && pending != null;
    }

    boolean running() {
        return owner != 0 && pending == null;
    }

    boolean starting() {
        return pending != null;
    }

    void ready(long id) {
        if (!waiting(id)) return;
        Consumer<String> reply = pending;
        pending = null;
        reply.accept(null);
    }

    void finish(long id, String reason) {
        if (id == 0 || id != owner) return;
        Consumer<String> reply = pending;
        pending = null;
        owner = 0;
        if (reply != null) reply.accept(reason);
    }

    void cancelStart(String reason) {
        if (pending != null) finish(owner, reason);
    }
}
