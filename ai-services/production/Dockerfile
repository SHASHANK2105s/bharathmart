FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1

RUN apt-get update && apt-get install -y --no-install-recommends \
    libglib2.0-0 libsm6 libxext6 libxrender1 tesseract-ocr \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt .
# CPU-only torch (~200MB) instead of the default GPU-bundled wheel PyPI
# serves for Linux (torch + a dozen nvidia-* CUDA packages, ~2GB total) --
# these containers have no GPU, and the largest single CUDA file
# (nvidia_nvjitlink, 40MB+) was the one that got corrupted mid-download
# and failed pip's hash check in the original build error.
#
# --index-url (not --extra-index-url) is required here: plain PyPI also
# publishes a package literally named "torch" at the same version number
# (the GPU build), so if both indexes are given together pip can resolve
# the version from PyPI first and never even look at the CPU index --
# tested and confirmed in development. --index-url makes this install
# look *only* at the CPU wheel index for this one package.
#
# Falls back to the normal PyPI GPU build if download.pytorch.org is
# unreachable on this network (e.g. a restrictive corporate firewall) --
# still installs successfully, just larger and slower, with generous
# retries/timeout to tolerate a flaky connection on that bigger download.
RUN pip install --no-cache-dir --default-timeout=60 --retries 3 \
        --index-url https://download.pytorch.org/whl/cpu torch==2.5.1 \
    || pip install --no-cache-dir --default-timeout=300 --retries 8 torch==2.5.1
RUN pip install --no-cache-dir --default-timeout=180 --retries 5 -r requirements.txt

COPY app.py .
EXPOSE 8200

CMD ["sh", "-c", "uvicorn app:app --host 0.0.0.0 --port ${PORT:-8200}"]
