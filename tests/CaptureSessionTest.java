package app.tidelight.mobile;

import java.util.ArrayList;
import java.util.List;

public final class CaptureSessionTest {
    private static void check(boolean condition) {
        if (!condition) throw new AssertionError();
    }

    public static void main(String[] args) {
        CaptureSession capture = new CaptureSession();
        List<String> replies = new ArrayList<>();
        check(!capture.running() && !capture.starting() && !capture.waiting(0));
        long first = capture.begin(replies::add);
        check(capture.waiting(first) && !capture.running());
        check(capture.begin(replies::add) == 0 && replies.isEmpty());
        capture.cancelStart("cancelled");
        check(!capture.waiting(first) && replies.equals(List.of("cancelled")));
        long next = capture.begin(replies::add);
        capture.ready(first);
        capture.finish(first, "stale stop");
        check(capture.waiting(next) && replies.size() == 1);
        capture.ready(next);
        capture.ready(next);
        check(capture.running() && !capture.starting() && replies.size() == 2 && replies.get(1) == null);
        capture.cancelStart("late cancel");
        check(capture.running() && capture.begin(replies::add) == 0);
        capture.finish(next, "revoked");
        check(!capture.running() && replies.size() == 2);
        long timeout = capture.begin(replies::add);
        capture.finish(timeout, "timeout");
        capture.ready(timeout);
        check(!capture.running() && !capture.starting() && "timeout".equals(replies.get(2)));
        long failed = capture.begin(replies::add);
        capture.finish(failed, "reader failed");
        check(replies.size() == 4 && "reader failed".equals(replies.get(3)));
        System.out.println("Android capture session checks passed");
    }
}
