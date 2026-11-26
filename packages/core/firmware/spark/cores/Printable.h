/* Printable.h - a class that knows how to print itself (Serial.print(obj)). */
#ifndef Printable_h
#define Printable_h

#include <stdlib.h>

class Print;

class Printable {
public:
    virtual size_t printTo(Print &p) const = 0;
};

#endif
