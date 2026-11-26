/*
 * sim_thread.c - the "crystal": keeps virtual time running while the program
 * executes plain C code that never touches a register (for example spinning on
 * a volatile flag set by an ISR).
 *
 * Normally the virtual clock advances inside HAL calls on the main thread.  A
 * background thread watches for activity; if the main thread has made no HAL
 * call for a few milliseconds of wall time, the ticker takes the HAL lock and
 * advances the clock itself, 1 ms at a time, running interrupts and the
 * physics lock-step - just like hardware interrupts preempting main().
 */
#include <stdio.h>
#include "sim_internal.h"

#ifdef __wasm__
/* Browser build: one thread, so no lock and no background ticker.  Time only
 * advances inside HAL calls (delay, register access, ...). */
void sim_lock(void) {}
void sim_unlock(void) {}
#elif defined(_WIN32)
#  include <windows.h>
static CRITICAL_SECTION mx;
static volatile int waiters;
static void mx_init(void) { InitializeCriticalSection(&mx); }
void sim_lock(void)
{
    __atomic_fetch_add(&waiters, 1, __ATOMIC_SEQ_CST);
    EnterCriticalSection(&mx);
    __atomic_fetch_sub(&waiters, 1, __ATOMIC_SEQ_CST);
}
void sim_unlock(void) { LeaveCriticalSection(&mx); }
static bool sim_trylock(void) { return TryEnterCriticalSection(&mx) != 0; }
static void sleep_ms(int ms) { if (ms) Sleep((DWORD)ms); else SwitchToThread(); }
#else
#  include <pthread.h>
#  include <time.h>
static pthread_mutex_t mx;
static volatile int waiters;
static void mx_init(void)
{
    pthread_mutexattr_t a;
    pthread_mutexattr_init(&a);
    pthread_mutexattr_settype(&a, PTHREAD_MUTEX_RECURSIVE);
    pthread_mutex_init(&mx, &a);
}
void sim_lock(void)
{
    __atomic_fetch_add(&waiters, 1, __ATOMIC_SEQ_CST);
    pthread_mutex_lock(&mx);
    __atomic_fetch_sub(&waiters, 1, __ATOMIC_SEQ_CST);
}
void sim_unlock(void) { pthread_mutex_unlock(&mx); }
static bool sim_trylock(void) { return pthread_mutex_trylock(&mx) == 0; }
static void sleep_ms(int ms)
{
    struct timespec ts = {0, ms ? ms * 1000000L : 50000L};   /* 0 = short 50 us nap */
    nanosleep(&ts, NULL);
}
#endif

volatile uint32_t g_main_activity;
volatile uint32_t g_isr_count;
volatile bool g_ticker_running;

#ifndef __wasm__
#define IDLE_MS 5

#ifdef _WIN32
static DWORD WINAPI ticker(LPVOID arg)
#else
static void *ticker(void *arg)
#endif
{
    (void)arg;
    uint32_t last = g_main_activity;
    int idle = 0;
    for (;;) {
        sleep_ms(1);
        if (g_main_activity != last) { last = g_main_activity; idle = 0; continue; }
        if (++idle < IDLE_MS) continue;
        /* main thread is running pure C code: drive the clock ourselves */
        while (g_main_activity == last && !waiters) {
            if (!sim_trylock()) break;
            uint32_t isr_before = g_isr_count;
            g_ticker_running = true;
            core_hal_enter(SYNC_CYCLES / 10);        /* 0.1 ms of virtual time */
            g_ticker_running = false;
            sim_unlock();
            if (g_isr_count != isr_before) {
                /* an ISR ran: give main() a moment to notice its flag before time moves on */
                for (int spin = 0; spin < 20000 && g_main_activity == last && !waiters; spin++) { }
                if (g_main_activity == last && !waiters) sleep_ms(0);
            }
        }
        last = g_main_activity;
        idle = 0;
    }
#ifndef _WIN32
    return NULL;
#else
    return 0;
#endif
}
#endif

#ifdef __wasm__
void sim_threads_init(void) {}
void sim_start_ticker(void) {}
#else
void sim_threads_init(void) { mx_init(); }

void sim_start_ticker(void)
{
#ifdef _WIN32
    timeBeginPeriod(1);
    CreateThread(NULL, 0, ticker, NULL, 0, NULL);
#else
    pthread_t t;
    pthread_create(&t, NULL, ticker, NULL);
    pthread_detach(t);
#endif
}
#endif
