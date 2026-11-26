/* WString.h - the Arduino String class (text that grows as needed). */
#ifndef String_class_h
#define String_class_h
#ifdef __cplusplus

#include <stdlib.h>
#include <string.h>
#include <ctype.h>
#include "avr/pgmspace.h"

/* F("text"): on the ATmega328P the text stays in flash; here it is ordinary memory. */
class __FlashStringHelper;
#define F(string_literal) (reinterpret_cast<const __FlashStringHelper *>(PSTR(string_literal)))

class String {
    typedef void (String::*StringIfHelperType)() const;
    void StringIfHelper() const {}

public:
    String(const char *cstr = "");
    String(const char *cstr, unsigned int length);
    String(const uint8_t *cstr, unsigned int length) : String((const char *)cstr, length) {}
    String(const String &str);
    String(const __FlashStringHelper *str);
    String(String &&rval);
    explicit String(char c);
    explicit String(unsigned char, unsigned char base = 10);
    explicit String(int, unsigned char base = 10);
    explicit String(unsigned int, unsigned char base = 10);
    explicit String(long, unsigned char base = 10);
    explicit String(unsigned long, unsigned char base = 10);
    explicit String(float, unsigned char decimalPlaces = 2);
    explicit String(double, unsigned char decimalPlaces = 2);
    ~String(void);

    unsigned char reserve(unsigned int size);
    inline unsigned int length(void) const { return len; }
    inline bool isEmpty(void) const { return length() == 0; }

    String &operator=(const String &rhs);
    String &operator=(const char *cstr);
    String &operator=(const __FlashStringHelper *str);
    String &operator=(String &&rval);

    unsigned char concat(const String &str);
    unsigned char concat(const char *cstr);
    unsigned char concat(const char *cstr, unsigned int length);
    unsigned char concat(const uint8_t *cstr, unsigned int length) { return concat((const char *)cstr, length); }
    unsigned char concat(char c);
    unsigned char concat(unsigned char num);
    unsigned char concat(int num);
    unsigned char concat(unsigned int num);
    unsigned char concat(long num);
    unsigned char concat(unsigned long num);
    unsigned char concat(float num);
    unsigned char concat(double num);
    unsigned char concat(const __FlashStringHelper *str);

    template <typename T> String &operator+=(const T &rhs) { concat(rhs); return *this; }
    String &operator+=(const char *rhs) { concat(rhs); return *this; }

    friend String operator+(const String &lhs, const String &rhs);
    friend String operator+(const String &lhs, const char *rhs);
    friend String operator+(const char *lhs, const String &rhs);
    friend String operator+(const String &lhs, char rhs);
    friend String operator+(const String &lhs, unsigned char rhs);
    friend String operator+(const String &lhs, int rhs);
    friend String operator+(const String &lhs, unsigned int rhs);
    friend String operator+(const String &lhs, long rhs);
    friend String operator+(const String &lhs, unsigned long rhs);
    friend String operator+(const String &lhs, float rhs);
    friend String operator+(const String &lhs, double rhs);
    friend String operator+(const String &lhs, const __FlashStringHelper *rhs);

    operator StringIfHelperType() const { return buffer ? &String::StringIfHelper : 0; }
    int compareTo(const String &s) const;
    int compareTo(const char *cstr) const;
    unsigned char equals(const String &s) const;
    unsigned char equals(const char *cstr) const;
    friend unsigned char operator==(const String &a, const String &b) { return a.equals(b); }
    friend unsigned char operator==(const String &a, const char *b) { return a.equals(b); }
    friend unsigned char operator==(const char *a, const String &b) { return b == a; }
    friend unsigned char operator<(const String &a, const String &b) { return a.compareTo(b) < 0; }
    friend unsigned char operator>(const String &a, const String &b) { return a.compareTo(b) > 0; }
    friend unsigned char operator<=(const String &a, const String &b) { return a.compareTo(b) <= 0; }
    friend unsigned char operator>=(const String &a, const String &b) { return a.compareTo(b) >= 0; }
    friend unsigned char operator!=(const String &a, const String &b) { return !(a == b); }
    friend unsigned char operator!=(const String &a, const char *b) { return !(a == b); }
    friend unsigned char operator!=(const char *a, const String &b) { return !(a == b); }
    unsigned char equalsIgnoreCase(const String &s) const;
    unsigned char equalsConstantTime(const String &s) const;
    unsigned char startsWith(const String &prefix) const;
    unsigned char startsWith(const String &prefix, unsigned int offset) const;
    unsigned char endsWith(const String &suffix) const;

    char charAt(unsigned int index) const;
    void setCharAt(unsigned int index, char c);
    char operator[](unsigned int index) const;
    char &operator[](unsigned int index);
    void getBytes(unsigned char *buf, unsigned int bufsize, unsigned int index = 0) const;
    void toCharArray(char *buf, unsigned int bufsize, unsigned int index = 0) const { getBytes((unsigned char *)buf, bufsize, index); }
    const char *c_str() const { return buffer; }
    char *begin() { return buffer; }
    char *end() { return buffer + length(); }
    const char *begin() const { return c_str(); }
    const char *end() const { return c_str() + length(); }

    int indexOf(char ch) const;
    int indexOf(char ch, unsigned int fromIndex) const;
    int indexOf(const String &str) const;
    int indexOf(const String &str, unsigned int fromIndex) const;
    int lastIndexOf(char ch) const;
    int lastIndexOf(char ch, unsigned int fromIndex) const;
    int lastIndexOf(const String &str) const;
    int lastIndexOf(const String &str, unsigned int fromIndex) const;
    String substring(unsigned int beginIndex) const { return substring(beginIndex, len); }
    String substring(unsigned int beginIndex, unsigned int endIndex) const;

    void replace(char find, char replace);
    void replace(const String &find, const String &replace);
    void remove(unsigned int index);
    void remove(unsigned int index, unsigned int count);
    void toLowerCase(void);
    void toUpperCase(void);
    void trim(void);

    long toInt(void) const;
    float toFloat(void) const;
    double toDouble(void) const;

protected:
    char *buffer;
    unsigned int capacity;
    unsigned int len;
    void init(void);
    void invalidate(void);
    unsigned char changeBuffer(unsigned int maxStrLen);
    String &copy(const char *cstr, unsigned int length);
    void move(String &rhs);
};

#endif
#endif
