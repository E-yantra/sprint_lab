/* WString.cpp - the Arduino String class, on malloc() like the AVR core. */
#include <stdarg.h>
#include <stdio.h>
#include "Arduino.h"
#include "WString.h"

void String::init(void)
{
    buffer = NULL;
    capacity = 0;
    len = 0;
}

void String::invalidate(void)
{
    free(buffer);
    init();
}

unsigned char String::changeBuffer(unsigned int maxStrLen)
{
    char *b = (char *)realloc(buffer, maxStrLen + 1);
    if (!b) return 0;
    buffer = b;
    capacity = maxStrLen;
    return 1;
}

unsigned char String::reserve(unsigned int size)
{
    if (buffer && capacity >= size) return 1;
    if (changeBuffer(size)) {
        if (len == 0) buffer[0] = 0;
        return 1;
    }
    return 0;
}

String &String::copy(const char *cstr, unsigned int length)
{
    if (!reserve(length)) {
        invalidate();
        return *this;
    }
    len = length;
    memcpy(buffer, cstr, length);
    buffer[len] = 0;
    return *this;
}

void String::move(String &rhs)
{
    if (this != &rhs) {
        free(buffer);
        buffer = rhs.buffer;
        capacity = rhs.capacity;
        len = rhs.len;
        rhs.init();
    }
}

static String fromFormat(const char *fmt, ...) __attribute__((format(printf, 1, 2)));
static String fromFormat(const char *fmt, ...)
{
    char buf[48];
    va_list ap;
    va_start(ap, fmt);
    vsnprintf(buf, sizeof buf, fmt, ap);
    va_end(ap);
    return String(buf);
}

static String inBase(unsigned long value, unsigned char base, bool negative)
{
    char buf[8 * sizeof(long) + 2];
    char *p = &buf[sizeof buf - 1];
    *p = 0;
    if (base < 2) base = 10;
    do {
        char c = (char)(value % base);
        value /= base;
        *--p = c < 10 ? c + '0' : c + 'a' - 10;   /* lower case, like the AVR core's utoa() */
    } while (value);
    if (negative) *--p = '-';
    return String(p);
}

String::String(const char *cstr) { init(); if (cstr) copy(cstr, strlen(cstr)); }
String::String(const char *cstr, unsigned int length) { init(); if (cstr) copy(cstr, length); }
String::String(const String &value) { init(); *this = value; }
String::String(const __FlashStringHelper *pstr) { init(); *this = pstr; }
String::String(String &&rval) { init(); move(rval); }
String::String(char c) { init(); char buf[2] = {c, 0}; *this = buf; }
String::String(unsigned char value, unsigned char base) { init(); *this = inBase(value, base, false); }
String::String(int value, unsigned char base)
{
    init();
    *this = base == 10 && value < 0 ? inBase((unsigned long)-(long)value, 10, true) : inBase((unsigned int)value, base, false);
}
String::String(unsigned int value, unsigned char base) { init(); *this = inBase(value, base, false); }
String::String(long value, unsigned char base)
{
    init();
    *this = base == 10 && value < 0 ? inBase((unsigned long)-value, 10, true) : inBase((unsigned long)value, base, false);
}
String::String(unsigned long value, unsigned char base) { init(); *this = inBase(value, base, false); }
String::String(float value, unsigned char decimalPlaces) { init(); *this = fromFormat("%.*f", decimalPlaces, (double)value); }
String::String(double value, unsigned char decimalPlaces) { init(); *this = fromFormat("%.*f", decimalPlaces, value); }
String::~String() { free(buffer); }

String &String::operator=(const String &rhs)
{
    if (this == &rhs) return *this;
    if (rhs.buffer) copy(rhs.buffer, rhs.len);
    else invalidate();
    return *this;
}
String &String::operator=(String &&rval) { move(rval); return *this; }
String &String::operator=(const char *cstr)
{
    if (cstr) copy(cstr, strlen(cstr));
    else invalidate();
    return *this;
}
String &String::operator=(const __FlashStringHelper *pstr) { return *this = reinterpret_cast<const char *>(pstr); }

unsigned char String::concat(const String &s) { return concat(s.buffer, s.len); }
unsigned char String::concat(const char *cstr, unsigned int length)
{
    unsigned int newlen = len + length;
    if (!cstr) return 0;
    if (length == 0) return 1;
    if (!reserve(newlen)) return 0;
    memmove(buffer + len, cstr, length);
    len = newlen;
    buffer[len] = 0;
    return 1;
}
unsigned char String::concat(const char *cstr) { return cstr ? concat(cstr, strlen(cstr)) : 0; }
unsigned char String::concat(char c) { return concat(&c, 1); }
unsigned char String::concat(unsigned char num) { return concat(String(num)); }
unsigned char String::concat(int num) { return concat(String(num)); }
unsigned char String::concat(unsigned int num) { return concat(String(num)); }
unsigned char String::concat(long num) { return concat(String(num)); }
unsigned char String::concat(unsigned long num) { return concat(String(num)); }
unsigned char String::concat(float num) { return concat(String(num)); }
unsigned char String::concat(double num) { return concat(String(num)); }
unsigned char String::concat(const __FlashStringHelper *str) { return concat(reinterpret_cast<const char *>(str)); }

String operator+(const String &lhs, const String &rhs) { String s(lhs); s.concat(rhs); return s; }
String operator+(const String &lhs, const char *rhs) { String s(lhs); s.concat(rhs); return s; }
String operator+(const char *lhs, const String &rhs) { String s(lhs); s.concat(rhs); return s; }
String operator+(const String &lhs, char rhs) { String s(lhs); s.concat(rhs); return s; }
String operator+(const String &lhs, unsigned char rhs) { String s(lhs); s.concat(rhs); return s; }
String operator+(const String &lhs, int rhs) { String s(lhs); s.concat(rhs); return s; }
String operator+(const String &lhs, unsigned int rhs) { String s(lhs); s.concat(rhs); return s; }
String operator+(const String &lhs, long rhs) { String s(lhs); s.concat(rhs); return s; }
String operator+(const String &lhs, unsigned long rhs) { String s(lhs); s.concat(rhs); return s; }
String operator+(const String &lhs, float rhs) { String s(lhs); s.concat(rhs); return s; }
String operator+(const String &lhs, double rhs) { String s(lhs); s.concat(rhs); return s; }
String operator+(const String &lhs, const __FlashStringHelper *rhs) { String s(lhs); s.concat(rhs); return s; }

int String::compareTo(const String &s) const
{
    if (!buffer || !s.buffer) {
        if (s.buffer && s.len > 0) return 0 - *(unsigned char *)s.buffer;
        if (buffer && len > 0) return *(unsigned char *)buffer;
        return 0;
    }
    return strcmp(buffer, s.buffer);
}
int String::compareTo(const char *cstr) const { return compareTo(String(cstr)); }
unsigned char String::equals(const String &s2) const { return len == s2.len && compareTo(s2) == 0; }
unsigned char String::equals(const char *cstr) const
{
    if (len == 0) return cstr == NULL || *cstr == 0;
    if (cstr == NULL) return buffer[0] == 0;
    return strcmp(buffer, cstr) == 0;
}
unsigned char String::equalsIgnoreCase(const String &s2) const
{
    if (this == &s2) return 1;
    if (len != s2.len) return 0;
    for (unsigned int i = 0; i < len; i++)
        if (tolower((unsigned char)buffer[i]) != tolower((unsigned char)s2.buffer[i])) return 0;
    return 1;
}
unsigned char String::equalsConstantTime(const String &s2) const
{
    if (len != s2.len) return 0;
    unsigned int diff = 0;
    for (unsigned int i = 0; i < len; i++) diff |= (unsigned int)(buffer[i] ^ s2.buffer[i]);
    return diff == 0;
}
unsigned char String::startsWith(const String &s2) const { return len >= s2.len && startsWith(s2, 0); }
unsigned char String::startsWith(const String &s2, unsigned int offset) const
{
    if (offset > len - s2.len || !buffer || !s2.buffer) return 0;
    return strncmp(&buffer[offset], s2.buffer, s2.len) == 0;
}
unsigned char String::endsWith(const String &s2) const
{
    if (len < s2.len || !buffer || !s2.buffer) return 0;
    return strcmp(&buffer[len - s2.len], s2.buffer) == 0;
}

char String::charAt(unsigned int loc) const { return operator[](loc); }
void String::setCharAt(unsigned int loc, char c) { if (loc < len) buffer[loc] = c; }
char &String::operator[](unsigned int index)
{
    static char dummy_writable_char;
    if (index >= len || !buffer) {
        dummy_writable_char = 0;
        return dummy_writable_char;
    }
    return buffer[index];
}
char String::operator[](unsigned int index) const { return index >= len || !buffer ? 0 : buffer[index]; }
void String::getBytes(unsigned char *buf, unsigned int bufsize, unsigned int index) const
{
    if (!bufsize || !buf) return;
    if (index >= len) {
        buf[0] = 0;
        return;
    }
    unsigned int n = bufsize - 1;
    if (n > len - index) n = len - index;
    strncpy((char *)buf, buffer + index, n);
    buf[n] = 0;
}

int String::indexOf(char c) const { return indexOf(c, 0); }
int String::indexOf(char ch, unsigned int fromIndex) const
{
    if (fromIndex >= len) return -1;
    const char *temp = strchr(buffer + fromIndex, ch);
    return temp ? (int)(temp - buffer) : -1;
}
int String::indexOf(const String &s2) const { return indexOf(s2, 0); }
int String::indexOf(const String &s2, unsigned int fromIndex) const
{
    if (fromIndex >= len) return -1;
    const char *found = strstr(buffer + fromIndex, s2.buffer);
    return found ? (int)(found - buffer) : -1;
}
int String::lastIndexOf(char theChar) const { return lastIndexOf(theChar, len - 1); }
int String::lastIndexOf(char ch, unsigned int fromIndex) const
{
    if (fromIndex >= len) return -1;
    for (int i = (int)fromIndex; i >= 0; i--)
        if (buffer[i] == ch) return i;
    return -1;
}
int String::lastIndexOf(const String &s2) const { return lastIndexOf(s2, len - s2.len); }
int String::lastIndexOf(const String &s2, unsigned int fromIndex) const
{
    if (s2.len == 0 || len == 0 || s2.len > len) return -1;
    if (fromIndex >= len) fromIndex = len - 1;
    int found = -1;
    for (char *p = buffer; p <= buffer + fromIndex; p++) {
        p = strstr(p, s2.buffer);
        if (!p) break;
        if ((unsigned int)(p - buffer) <= fromIndex) found = (int)(p - buffer);
    }
    return found;
}
String String::substring(unsigned int left, unsigned int right) const
{
    if (left > right) {
        unsigned int temp = right;
        right = left;
        left = temp;
    }
    String out;
    if (left >= len) return out;
    if (right > len) right = len;
    out.copy(buffer + left, right - left);
    return out;
}

void String::replace(char find, char replace)
{
    if (!buffer) return;
    for (char *p = buffer; *p; p++)
        if (*p == find) *p = replace;
}
void String::replace(const String &find, const String &replace)
{
    if (len == 0 || find.len == 0) return;
    String out;
    unsigned int i = 0;
    while (i < len) {
        if (len - i >= find.len && strncmp(buffer + i, find.buffer, find.len) == 0) {
            out.concat(replace);
            i += find.len;
        } else {
            out.concat(buffer[i]);
            i++;
        }
    }
    *this = out;
}
void String::remove(unsigned int index) { remove(index, (unsigned int)-1); }
void String::remove(unsigned int index, unsigned int count)
{
    if (index >= len) return;
    if (count > len - index) count = len - index;
    memmove(buffer + index, buffer + index + count, len - index - count + 1);
    len -= count;
}
void String::toLowerCase(void) { if (buffer) for (char *p = buffer; *p; p++) *p = (char)tolower((unsigned char)*p); }
void String::toUpperCase(void) { if (buffer) for (char *p = buffer; *p; p++) *p = (char)toupper((unsigned char)*p); }
void String::trim(void)
{
    if (!buffer || len == 0) return;
    char *begin = buffer;
    while (isspace((unsigned char)*begin)) begin++;
    char *end = buffer + len - 1;
    while (end >= begin && isspace((unsigned char)*end)) end--;
    len = end + 1 - begin;
    if (begin > buffer) memmove(buffer, begin, len);
    buffer[len] = 0;
}

long String::toInt(void) const { return buffer ? atol(buffer) : 0; }
float String::toFloat(void) const { return (float)toDouble(); }
double String::toDouble(void) const { return buffer ? atof(buffer) : 0; }
