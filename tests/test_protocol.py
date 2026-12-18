"""
CLOUD DYNASTY · MODEL COURIER — Unit & Integration Tests
"""

import sys
from pathlib import Path
import pytest
import hashlib

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from protocol import (
    ModelCourier,
    Chunk,
    compute_crc,
    estimate_sms_count,
    simulate_sms_loss,
    SMS_MAX_CHARS,
)
from tiny_model import (
    TinyImageGen,
    create_and_save_model,
    load_model_from_bytes,
    verify_model_integrity,
)


@pytest.fixture
def sample_data():
    return b"Cloud Dynasty Eternal Weights " * 5000  # ~150 KB


@pytest.fixture
def courier():
    return ModelCourier()


def test_crc_deterministic():
    d = b"test-data-123"
    assert compute_crc(d) == compute_crc(d)
    assert compute_crc(d) != compute_crc(d + b"x")


def test_chunk_roundtrip(courier, sample_data):
    manifest, chunks = courier.chunk_data(sample_data, model_id="test")
    assert manifest.original_size == len(sample_data)
    assert manifest.total_chunks == len(chunks)
    assert all(len(c.raw_sms) <= SMS_MAX_CHARS for c in chunks)

    recovered, stats = courier.reassemble(chunks)
    assert recovered == sample_data
    assert stats["sha256"] == hashlib.sha256(sample_data).hexdigest()


def test_chunk_crc_validation(courier, sample_data):
    _, chunks = courier.chunk_data(sample_data)
    # Corrupt one payload
    bad = Chunk(
        seq=chunks[0].seq,
        total=chunks[0].total,
        crc=chunks[0].crc,
        payload=chunks[0].payload[:-5] + "XXXXX",
    )
    with pytest.raises(ValueError, match="CRC mismatch"):
        courier.reassemble([bad] + chunks[1:])


def test_missing_chunk_detected(courier, sample_data):
    _, chunks = courier.chunk_data(sample_data)
    if len(chunks) < 2:
        pytest.skip("need multiple chunks")
    incomplete = chunks[1:]  # drop first
    with pytest.raises(ValueError, match="Missing"):
        courier.reassemble(incomplete)


def test_sms_format_parse():
    c = Chunk(seq=1, total=10, crc=0xDEADBEEF, payload="ABCD")
    sms = c.to_sms()
    assert sms.startswith("CD|")
    parsed = Chunk.from_sms(sms)
    assert parsed is not None
    assert parsed.seq == 1
    assert parsed.total == 10
    assert parsed.crc == 0xDEADBEEF
    assert parsed.payload == "ABCD"


def test_estimate_sms():
    est = estimate_sms_count(10 * 1024 * 1024)  # 10 MB
    assert est["sms_count"] > 1000
    assert "est_time_hours_at_1sms_per_sec" in est


def test_simulate_loss(courier, sample_data):
    _, chunks = courier.chunk_data(sample_data)
    received = simulate_sms_loss(chunks, loss_rate=0.3, seed=1)
    assert len(received) < len(chunks)
    # Still can reassemble if we take the full set
    recovered, _ = courier.reassemble(chunks)
    assert recovered == sample_data


def test_tiny_model_create_and_load(tmp_path):
    meta = create_and_save_model(tmp_path / "m.pt", latent_dim=16, hidden=32)
    assert meta["size_bytes"] > 0
    assert Path(meta["sample_image"]).exists()

    data = Path(meta["path"]).read_bytes()
    model = load_model_from_bytes(data)
    img = model.generate(seed=7)
    assert img.size == (64, 64)


def test_end_to_end_model_transfer(tmp_path, courier):
    """Full pipeline: create → chunk → reassemble → load → generate."""
    meta = create_and_save_model(tmp_path / "orig.pt", latent_dim=16, hidden=32)
    original_bytes = Path(meta["path"]).read_bytes()

    manifest, chunks = courier.chunk_data(original_bytes, model_id="e2e")
    recovered, stats = courier.reassemble(chunks)

    assert verify_model_integrity(original_bytes, recovered)
    assert stats["sha256"] == meta["sha256"]

    model = load_model_from_bytes(recovered)
    img = model.generate(seed=42)
    assert img.mode == "RGB"
    assert img.size == (64, 64)


def test_empty_data(courier):
    data = b""
    manifest, chunks = courier.chunk_data(data)
    recovered, _ = courier.reassemble(chunks)
    assert recovered == data
