/* main.cpp - the Arduino core's main(): init(), setup() once, loop() forever.
 * Left out of the build when the program has its own main() (register-level
 * programs). The runtime calls it as firmware_main(). */
#include "Arduino.h"

extern "C" int firmware_main(void)
{
    init();
    setup();
    for (;;) {
        loop();
        sim_cost(8);    /* loop() call overhead + serialEventRun() */
    }
    return 0;
}
