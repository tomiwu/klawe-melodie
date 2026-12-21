import logging
import platform
import time


DEVICES = ("auto", "cpu", "mps")


def detect_device(requested="auto"):
    if requested == "cpu":
        return "cpu"
    if platform.system() == "Darwin" and platform.machine() == "arm64":
        try:
            import torch

            if torch.backends.mps.is_available():
                return "mps"
        except ImportError:
            pass
        except Exception:
            logging.exception("MPS availability check failed")
    if requested == "mps":
        logging.warning("MPS requires Apple Silicon and an available PyTorch MPS backend; using CPU")
    return "cpu"


def log_failure(engine, device, started, error):
    stderr = getattr(error, "stderr", None)
    if isinstance(stderr, bytes):
        stderr = stderr.decode("utf-8", errors="replace")
    logging.exception(
        "Inference failed: engine=%s device=%s request=%s elapsed_ms=%.1f%s",
        engine,
        device,
        started,
        (time.monotonic_ns() - started) / 1_000_000,
        f" stderr={stderr!r}" if stderr else "",
    )
