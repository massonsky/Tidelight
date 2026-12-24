// Supply the actual C frame packets to the offscreen renderer regression test.
#include "Frame.h"
#include <assert.h>
#include <stdio.h>

int main(void) {
    for (int i = 0; i < 11; ++i) {
        double start = 24.0 * i;
        TLFrame steady = TLMakeFrame(97, 65, start, 0, 0);
        TLFrame middle = TLMakeFrame(97, 65, start + 22, 0, 0);
        assert(steady.scene[0] == i && steady.scene[1] == i);
        assert(middle.scene[0] == i && middle.scene[1] == (i + 1) % 11);
        assert(middle.scene[2] == 0.5f);
        assert(steady.tile[2] == 97.f / 65.f && steady.tile[3] == 1);
        if (fwrite(&steady, sizeof steady, 1, stdout) != 1 ||
            fwrite(&middle, sizeof middle, 1, stdout) != 1) return 1;
        for (int p = 0; p < 5; ++p) {
            TLFrame fixed = TLMakeFrame(65, 97, start + 23, i + 1, p);
            assert(fixed.scene[0] == i && fixed.scene[1] == i);
            assert(fixed.palette[0] == (p ? p + 1 : 0));
            assert(fixed.tile[3] == 97.f / 65.f && fixed.tile[2] == 1);
            if (fwrite(&fixed, sizeof fixed, 1, stdout) != 1) return 1;
        }
    }
    return 0;
}
