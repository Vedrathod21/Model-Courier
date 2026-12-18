"""
CLOUD DYNASTY · MODEL COURIER
Model-over-SMS Protocol Core

Tagline: Beyond Boundaries, Beyond Time.
Brand: Built on Vision, United by Purpose, Defined by Infinity.

Protocol for distributing compressed AI model weights over SMS (160-char) or offline mesh networks.
"""

from __future__ import annotations

import base64
import hashlib
import struct
import zlib
from dataclasses import dataclass, field
from typing import List, Optional, Tuple, Dict, Iterator
import math
import random

def compute_crc(data: bytes) -> int:
    """CRC-32 using zlib (universally available)."""
    return zlib.crc32(data) & 0xFFFFFFFF


# SMS constraints
SMS_MAX_CHARS = 160
# Leave room for header: ~40-50 chars → payload ~110-120 chars
HEADER_TEMPLATE = "CD|{seq:05d}/{total:05d}|{crc:08X}|"
# Example: CD|00001/00100|A1B2C3D4|  → ~28 chars
MAX_HEADER_LEN = 32
MAX_PAYLOAD_CHARS = SMS_MAX_CHARS - MAX_HEADER_LEN  # ~128


@dataclass
class Chunk:
    seq: int
    total: int
    crc: int
    payload: str  # base64 text
    raw_sms: str = ""

    def to_sms(self) -> str:
        header = f"CD|{self.seq:05d}/{self.total:05d}|{self.crc:08X}|"
        self.raw_sms = header + self.payload
        if len(self.raw_sms) > SMS_MAX_CHARS:
            raise ValueError(f"SMS too long: {len(self.raw_sms)}")
        return self.raw_sms

    @classmethod
    def from_sms(cls, sms: str) -> Optional["Chunk"]:
        if not sms.startswith("CD|"):
            return None
        try:
            parts = sms.split("|", 3)
            if len(parts) < 4:
                return None
            seq_total = parts[1]
            seq_str, total_str = seq_total.split("/")
            seq = int(seq_str)
            total = int(total_str)
            crc = int(parts[2], 16)
            payload = parts[3]
            return cls(seq=seq, total=total, crc=crc, payload=payload, raw_sms=sms)
        except Exception:
            return None


@dataclass
class TransferManifest:
    model_id: str
    original_size: int
    compressed_size: int
    sha256: str
    total_chunks: int
    compression: str = "zlib"
    encoding: str = "base64"
    version: str = "1.0"
    brand: str = "CLOUD DYNASTY MODEL COURIER"


class ModelCourier:
    """
    Core class for chunking, encoding, decoding and reassembling model weights
    suitable for SMS / offline mesh distribution.
    """

    def __init__(self, max_payload_chars: int = MAX_PAYLOAD_CHARS):
        self.max_payload_chars = max_payload_chars

    def compress(self, data: bytes, level: int = 9) -> bytes:
        return zlib.compress(data, level=level)

    def decompress(self, data: bytes) -> bytes:
        return zlib.decompress(data)

    def compute_sha256(self, data: bytes) -> str:
        return hashlib.sha256(data).hexdigest()

    def encode_payload(self, data: bytes) -> str:
        # Standard base64, URL-safe optional but keep standard for SMS charset safety
        return base64.b64encode(data).decode("ascii")

    def decode_payload(self, text: str) -> bytes:
        return base64.b64decode(text.encode("ascii"))

    def chunk_data(self, data: bytes, model_id: str = "anonymous") -> Tuple[TransferManifest, List[Chunk]]:
        """
        Compress + base64 + split into SMS-safe chunks with sequence & CRC.
        """
        original_size = len(data)
        compressed = self.compress(data)
        compressed_size = len(compressed)
        sha = self.compute_sha256(data)

        # Encode entire compressed blob to base64 string then split the string
        b64 = self.encode_payload(compressed)
        # Split into payload-sized pieces
        payloads = [
            b64[i : i + self.max_payload_chars]
            for i in range(0, len(b64), self.max_payload_chars)
        ]
        total = len(payloads)

        chunks: List[Chunk] = []
        for i, payload in enumerate(payloads, start=1):
            # CRC over the payload string (as received)
            crc = compute_crc(payload.encode("ascii"))
            chunk = Chunk(seq=i, total=total, crc=crc, payload=payload)
            chunk.to_sms()  # populate raw_sms
            chunks.append(chunk)

        manifest = TransferManifest(
            model_id=model_id,
            original_size=original_size,
            compressed_size=compressed_size,
            sha256=sha,
            total_chunks=total,
        )
        return manifest, chunks

    def reassemble(self, chunks: List[Chunk]) -> Tuple[bytes, Dict]:
        """
        Reassemble from received chunks. Returns (original_bytes, stats).
        Raises on integrity failure.
        """
        if not chunks:
            raise ValueError("No chunks received")

        # Sort and deduplicate by seq
        by_seq: Dict[int, Chunk] = {}
        for c in chunks:
            # Verify CRC
            expected_crc = compute_crc(c.payload.encode("ascii"))
            if expected_crc != c.crc:
                raise ValueError(f"CRC mismatch on chunk {c.seq}")
            by_seq[c.seq] = c

        total = chunks[0].total
        missing = [i for i in range(1, total + 1) if i not in by_seq]
        if missing:
            raise ValueError(f"Missing chunks: {missing[:10]}{'...' if len(missing) > 10 else ''}")

        # Concatenate payloads in order
        b64 = "".join(by_seq[i].payload for i in range(1, total + 1))
        compressed = self.decode_payload(b64)
        original = self.decompress(compressed)

        stats = {
            "received_chunks": len(by_seq),
            "total_chunks": total,
            "original_size": len(original),
            "sha256": self.compute_sha256(original),
        }
        return original, stats

    def generate_parity_chunks(self, chunks: List[Chunk], parity_ratio: float = 0.1) -> List[Chunk]:
        """
        Simple XOR parity packets for basic recovery demonstration.
        (Not full fountain codes; educational recovery layer.)
        """
        if not chunks:
            return []
        n_parity = max(1, int(len(chunks) * parity_ratio))
        parity_chunks = []
        # Group sequential chunks and XOR
        group_size = max(2, len(chunks) // n_parity)
        for g in range(n_parity):
            start = g * group_size
            group = chunks[start : start + group_size]
            if not group:
                continue
            # XOR the payload bytes (after decoding to make it meaningful)
            xor_bytes = bytearray(self.decode_payload(group[0].payload))
            for c in group[1:]:
                pdata = self.decode_payload(c.payload)
                for i in range(min(len(xor_bytes), len(pdata))):
                    xor_bytes[i] ^= pdata[i]
            # Re-encode
            p_payload = self.encode_payload(bytes(xor_bytes))[: self.max_payload_chars]
            p_crc = compute_crc(p_payload.encode("ascii"))
            # Use high seq numbers for parity (total+1 ...)
            p_chunk = Chunk(
                seq=100000 + g + 1,
                total=chunks[0].total,
                crc=p_crc,
                payload=p_payload,
            )
            p_chunk.to_sms()
            parity_chunks.append(p_chunk)
        return parity_chunks


def simulate_sms_loss(chunks: List[Chunk], loss_rate: float = 0.05, seed: int = 42) -> List[Chunk]:
    """Simulate random SMS loss for testing resilience."""
    random.seed(seed)
    return [c for c in chunks if random.random() > loss_rate]


def estimate_sms_count(file_size_bytes: int, compression_ratio: float = 0.6) -> dict:
    """Rough estimate of SMS messages needed."""
    compressed = int(file_size_bytes * compression_ratio)
    b64_size = int(compressed * 4 / 3)
    payload = MAX_PAYLOAD_CHARS
    n_sms = math.ceil(b64_size / payload)
    return {
        "original_bytes": file_size_bytes,
        "est_compressed": compressed,
        "est_b64": b64_size,
        "sms_count": n_sms,
        "est_time_hours_at_1sms_per_sec": n_sms / 3600,
        "note": "Theoretical; real carriers rate-limit and charge per SMS",
    }


if __name__ == "__main__":
    # Quick self-test
    courier = ModelCourier()
    data = b"Cloud Dynasty Model Weights Test " * 1000
    manifest, chunks = courier.chunk_data(data, model_id="test-v1")
    print(f"Manifest: {manifest}")
    print(f"Chunks: {len(chunks)}")
    print(f"First SMS sample: {chunks[0].raw_sms[:80]}...")
    recovered, stats = courier.reassemble(chunks)
    assert recovered == data
    print("Self-test PASSED", stats)
