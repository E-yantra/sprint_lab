/*
 * net.c - lock-step link between the firmware process and the MuJoCo
 * simulator (TCP on localhost), plus the process entry point.
 *
 * Every 1 ms of virtual MCU time the firmware sends its outputs (motor pins,
 * LEDs, buzzer, OLED, serial) and blocks until the simulator has advanced the
 * physics by 1 ms and replied with fresh sensor data.  Because of this the
 * simulation is deterministic and pausing the firmware in a debugger simply
 * pauses the world.
 */
#if defined(__wasm__)
typedef int sock_t;
#  define INVALID_SOCKET (-1)
#elif defined(_WIN32)
#  ifndef _WIN32_WINNT
#    define _WIN32_WINNT 0x0601
#  endif
#  include <winsock2.h>
#  include <ws2tcpip.h>
typedef SOCKET sock_t;
#  define CLOSESOCK closesocket
#  define SLEEP_MS(ms) Sleep(ms)
#else
#  include <sys/types.h>
#  include <sys/socket.h>
#  include <netinet/in.h>
#  include <netinet/tcp.h>
#  include <arpa/inet.h>
#  include <netdb.h>
#  include <unistd.h>
typedef int sock_t;
#  define INVALID_SOCKET (-1)
#  define CLOSESOCK close
#  define SLEEP_MS(ms) usleep((ms) * 1000)
#endif

#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "sim_internal.h"

#define PROTO_VERSION 1

#ifndef __wasm__
static sock_t sock = INVALID_SOCKET;
#endif
static uint8_t serial_buf[4096];
static int serial_len;

/* ------------------------------------------------------------ helpers */
static void die_closed(void)
{
    fprintf(stderr, "[firmware] simulator closed the connection - exiting\n");
    exit(0);
}

#ifdef __wasm__
/* Browser build: no sockets.  Outgoing bytes are collected, and the first read
 * after a send hands them to the host page (host_exchange), which steps the
 * physics and returns the next snapshot.  Same wire format as the TCP link. */
__attribute__((import_module("env"), import_name("host_exchange")))
extern int host_exchange(const uint8_t *out, uint32_t outlen, uint8_t *in, uint32_t cap);

static uint8_t wasm_out[16384], wasm_in[70016];
static uint32_t wasm_outlen, wasm_inlen, wasm_inpos;

static void send_all(const uint8_t *p, size_t n)
{
    if (wasm_outlen + n > sizeof wasm_out) { fprintf(stderr, "[firmware] output overflow\n"); exit(2); }
    memcpy(wasm_out + wasm_outlen, p, n);
    wasm_outlen += (uint32_t)n;
}

static void recv_all(uint8_t *p, size_t n)
{
    if (wasm_inpos >= wasm_inlen) {
        int got = host_exchange(wasm_out, wasm_outlen, wasm_in, sizeof wasm_in);
        wasm_outlen = 0;
        if (got <= 0) die_closed();
        wasm_inlen = (uint32_t)got;
        wasm_inpos = 0;
    }
    if (wasm_inpos + n > wasm_inlen) die_closed();
    memcpy(p, wasm_in + wasm_inpos, n);
    wasm_inpos += (uint32_t)n;
}
#else
static void send_all(const uint8_t *p, size_t n)
{
    while (n) {
        int k = send(sock, (const char *)p, (int)n, 0);
        if (k <= 0) die_closed();
        p += k;
        n -= (size_t)k;
    }
}

static void recv_all(uint8_t *p, size_t n)
{
    while (n) {
        int k = recv(sock, (char *)p, (int)n, 0);
        if (k <= 0) die_closed();
        p += k;
        n -= (size_t)k;
    }
}
#endif

typedef struct { uint8_t *p; size_t n; } wbuf;
static void w8(wbuf *b, uint8_t v) { b->p[b->n++] = v; }
static void w16(wbuf *b, uint16_t v) { w8(b, v & 0xFF); w8(b, v >> 8); }
static void w32(wbuf *b, uint32_t v) { w16(b, v & 0xFFFF); w16(b, v >> 16); }
static void wf32(wbuf *b, float f) { uint32_t u; memcpy(&u, &f, 4); w32(b, u); }
static void wf64(wbuf *b, double d) { uint64_t u; memcpy(&u, &d, 8); w32(b, (uint32_t)u); w32(b, (uint32_t)(u >> 32)); }
static void wbytes(wbuf *b, const uint8_t *d, size_t n) { memcpy(b->p + b->n, d, n); b->n += n; }

typedef struct { const uint8_t *p; size_t n, i; } rbuf;
static uint8_t r8(rbuf *b) { return b->i < b->n ? b->p[b->i++] : 0; }
static uint16_t r16(rbuf *b) { uint16_t lo = r8(b); return (uint16_t)(lo | (r8(b) << 8)); }
static uint32_t r32(rbuf *b) { uint32_t lo = r16(b); return lo | ((uint32_t)r16(b) << 16); }
static float rf32(rbuf *b) { uint32_t u = r32(b); float f; memcpy(&f, &u, 4); return f; }
static double rf64(rbuf *b) { uint64_t lo = r32(b); uint64_t u = lo | ((uint64_t)r32(b) << 32); double d; memcpy(&d, &u, 8); return d; }

static void send_msg(uint8_t type, const uint8_t *payload, uint32_t len)
{
    uint8_t h[5] = {type, (uint8_t)len, (uint8_t)(len >> 8), (uint8_t)(len >> 16), (uint8_t)(len >> 24)};
    send_all(h, 5);
    if (len) send_all(payload, len);
}

static void recv_snapshot(void)
{
    static uint8_t buf[70000];
    uint8_t h[5];
    for (;;) {
        recv_all(h, 5);
        uint32_t len = (uint32_t)h[1] | (uint32_t)h[2] << 8 | (uint32_t)h[3] << 16 | (uint32_t)h[4] << 24;
        if (len > sizeof buf) { fprintf(stderr, "[firmware] protocol error\n"); exit(2); }
        recv_all(buf, len);
        if (h[0] != 'I') continue;
        rbuf r = {buf, len, 0};
        g_snap.sim_time = rf64(&r);
        for (int i = 0; i < 11; i++) g_snap.tlc[i] = r16(&r);
        g_snap.obst_left = r8(&r);
        g_snap.obst_right = r8(&r);
        g_snap.us_distance = rf32(&r);
        g_snap.joystick = r8(&r);
        uint8_t kind = r8(&r), addr = r8(&r), cmd = r8(&r);
        if (kind) { g_snap.ir_kind = kind; g_snap.ir_addr = addr; g_snap.ir_cmd = cmd; }
        g_snap.battery_v = rf32(&r);
        uint16_t rx = r16(&r);
        g_snap.board_kind = r8(&r);
        g_snap.ext_drive = r32(&r);
        g_snap.ext_level = r32(&r);
        if (rx && r.i + rx <= r.n) uart_rx_push(r.p + r.i, rx);
        return;
    }
}

/* ------------------------------------------------------------ API */
void net_serial_out(uint8_t b)
{
    if (serial_len < (int)sizeof serial_buf) serial_buf[serial_len++] = b;
}

void net_sync(void)
{
    static uint8_t buf[8192];
    wbuf w = {buf, 0};
    for (int p = 0; p < NUM_PINS; p++) wf32(&w, core_pin_average(p));
    uint8_t rgb[12], buzzer, pcf;
    board_fill_outputs(rgb, &buzzer, &pcf);
    wbytes(&w, rgb, 12);
    w8(&w, buzzer);
    w8(&w, pcf);
    uint8_t fb[1024], flags[4];
    if (board_oled_take(fb, flags)) {
        w8(&w, 1);
        wbytes(&w, flags, 4);
        wbytes(&w, fb, 1024);
    } else {
        w8(&w, 0);
    }
    w16(&w, (uint16_t)serial_len);
    wbytes(&w, serial_buf, (size_t)serial_len);
    serial_len = 0;
    wf64(&w, (double)g_now / (double)F_CPU);
    send_msg('S', buf, (uint32_t)w.n);
    recv_snapshot();
}

void net_connect(const char *host, int port)
{
#ifdef __wasm__
    (void)host; (void)port;
    uint8_t hello[4] = {PROTO_VERSION, 0, 0, 0};
    send_msg('H', hello, 4);
    recv_snapshot();
    board_on_snapshot();
    return;
#else
#ifdef _WIN32
    WSADATA wsa;
    if (WSAStartup(MAKEWORD(2, 2), &wsa) != 0) { fprintf(stderr, "WSAStartup failed\n"); exit(1); }
#endif
    struct sockaddr_in addr;
    memset(&addr, 0, sizeof addr);
    addr.sin_family = AF_INET;
    addr.sin_port = htons((unsigned short)port);
    addr.sin_addr.s_addr = inet_addr(host);

    for (int attempt = 0;; attempt++) {
        sock = socket(AF_INET, SOCK_STREAM, 0);
        if (sock == INVALID_SOCKET) { fprintf(stderr, "[firmware] socket() failed\n"); exit(1); }
        if (connect(sock, (struct sockaddr *)&addr, sizeof addr) == 0) break;
        CLOSESOCK(sock);
        sock = INVALID_SOCKET;
        if (attempt == 0) fprintf(stderr, "[firmware] waiting for simulator on %s:%d ...\n", host, port);
        if (attempt > 300) { fprintf(stderr, "[firmware] could not reach the simulator\n"); exit(1); }
        SLEEP_MS(100);
    }
    int one = 1;
    setsockopt(sock, IPPROTO_TCP, TCP_NODELAY, (const char *)&one, sizeof one);

    uint8_t hello[4] = {PROTO_VERSION, 0, 0, 0};
    send_msg('H', hello, 4);
    recv_snapshot();
    board_on_snapshot();
#endif
}

/* ------------------------------------------------------------ entry point */
extern int firmware_main(void);   /* the student's main(), renamed by the build */

/* Power-on reset, before any C++ constructor: on the real board the chip is
 * reset before global objects are built, so a constructor's pinMode() (the
 * TRSensors library does this) is still in effect in setup(). */
__attribute__((constructor(101))) static void power_on_reset(void)
{
    sim_threads_init();
    board_reset();
    core_reset();
}

int main(int argc, char **argv)
{
    const char *host = "127.0.0.1";
    int port = 5555;
    const char *env = getenv("SPARK_PORT");
    if (env) port = atoi(env);
    for (int i = 1; i < argc; i++) {
        if (!strcmp(argv[i], "--port") && i + 1 < argc) port = atoi(argv[++i]);
        else if (!strcmp(argv[i], "--host") && i + 1 < argc) host = argv[++i];
    }
    setvbuf(stdout, NULL, _IONBF, 0);
    net_connect(host, port);
    sim_start_ticker();
    firmware_main();
    fprintf(stderr, "[firmware] main() returned - the MCU now idles (like avr-gcc's exit loop)\n");
    for (;;) sim_delay_cycles(100 * SIM_CYCLES_PER_MS);
    return 0;
}
