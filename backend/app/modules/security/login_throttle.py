"""Freno a los intentos de adivinar contraseñas.

Tras varios fallos seguidos en una cuenta hay que esperar un poco entre intentos. Vive en memoria:
el backend corre con un solo proceso y reiniciarlo solo borra la espera.
"""

import threading
import time

FREE_ATTEMPTS = 8
WINDOW_SECONDS = 15 * 60
WAIT_SECONDS = 60
MAX_KEYS = 10_000


class LoginThrottle:
    def __init__(self, clock=time.monotonic):
        self._clock = clock
        self._lock = threading.Lock()
        self._failures: dict[str, tuple[int, float]] = {}  # clave -> (fallos, último fallo)

    def seconds_to_wait(self, key: str) -> int:
        with self._lock:
            count, last = self._failures.get(key, (0, 0.0))
            elapsed = self._clock() - last
            if count < FREE_ATTEMPTS or elapsed >= WAIT_SECONDS:
                return 0
            return max(1, int(WAIT_SECONDS - elapsed))

    def failed(self, key: str) -> None:
        with self._lock:
            now = self._clock()
            count, last = self._failures.get(key, (0, now))
            if now - last > WINDOW_SECONDS:
                count = 0
            if key not in self._failures and len(self._failures) >= MAX_KEYS:
                self._failures.pop(min(self._failures, key=lambda item: self._failures[item][1]))
            self._failures[key] = (count + 1, now)

    def succeeded(self, key: str) -> None:
        with self._lock:
            self._failures.pop(key, None)


login_throttle = LoginThrottle()
