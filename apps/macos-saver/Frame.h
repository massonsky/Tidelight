#pragma once

#include <math.h>

// Mirrors the ten vec4 slots emitted by tidelight-renderer/build.rs.
// Audio and artwork stay empty in the system screen saver.
typedef struct {
    float dims[4], palette[4], bands[4], dynamics[4], highs[4];
    float tile[4], scene[4], stops[12];
} TLFrame;
_Static_assert(sizeof(TLFrame) == 160, "Scene packet layout changed");

static inline TLFrame TLMakeFrame(float width, float height, double seconds,
                                  int selection, int palette) {
    TLFrame frame = {0};
    float unit = fminf(width, height);
    frame.dims[0] = width;
    frame.dims[1] = height;
    frame.dims[2] = (float)(seconds * 0.33);
    frame.tile[2] = width / unit;
    frame.tile[3] = height / unit;
    if (selection > 0 && selection <= 11) {
        frame.scene[0] = frame.scene[1] = selection - 1;
    } else {
        // Dwell for 20 seconds, then ease into the next scene over four.
        double phase = fmod(seconds, 24.0);
        float current = (float)fmod(floor(seconds / 24.0), 11.0);
        float t = (float)fmax(0.0, (phase - 20.0) / 4.0);
        frame.scene[0] = current;
        frame.scene[1] = t > 0 ? fmodf(current + 1, 11) : current;
        frame.scene[2] = t * t * (3 - 2 * t);
    }
    frame.scene[3] = (float)fmod(seconds * 0.46, 6.283185307179586);
    if (palette > 0 && palette <= 4) {
        frame.palette[0] = palette + 1;
        frame.palette[1] = palette == 3 ? -0.49f : (float)fmod(seconds / 90, 1);
        frame.palette[2] = (float)seconds;
    }
    return frame;
}
