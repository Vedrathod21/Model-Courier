"""
CLOUD DYNASTY · MODEL COURIER
Tiny Image Generator Model for Demo

A minimal torch model that can produce a small image from a seed.
Weights are intentionally small so the full transfer pipeline can be demonstrated.
"""

from __future__ import annotations

import io
import torch
import torch.nn as nn
import numpy as np
from PIL import Image
from pathlib import Path
from typing import Tuple, Optional
import hashlib


class TinyImageGen(nn.Module):
    """
    Extremely small generative model for demonstration.
    Maps a latent vector → 64x64 RGB image via a shallow MLP + reshape.
    Real production models would be LoRA adapters, quantized diffusion, etc.
    """

    def __init__(self, latent_dim: int = 32, hidden: int = 128, img_size: int = 64):
        super().__init__()
        self.latent_dim = latent_dim
        self.img_size = img_size
        self.net = nn.Sequential(
            nn.Linear(latent_dim, hidden),
            nn.ReLU(inplace=True),
            nn.Linear(hidden, hidden),
            nn.ReLU(inplace=True),
            nn.Linear(hidden, img_size * img_size * 3),
            nn.Tanh(),
        )
        # Initialize with deterministic seed for reproducible demos
        torch.manual_seed(42)
        for m in self.modules():
            if isinstance(m, nn.Linear):
                nn.init.xavier_uniform_(m.weight)
                if m.bias is not None:
                    nn.init.zeros_(m.bias)

    def forward(self, z: torch.Tensor) -> torch.Tensor:
        x = self.net(z)
        x = x.view(-1, 3, self.img_size, self.img_size)
        # Map from [-1,1] to [0,1]
        return (x + 1.0) * 0.5

    def generate(self, seed: int = 0, device: str = "cpu") -> Image.Image:
        self.eval()
        torch.manual_seed(seed)
        z = torch.randn(1, self.latent_dim, device=device)
        with torch.no_grad():
            img_t = self.forward(z).cpu().squeeze(0)
        arr = (img_t.permute(1, 2, 0).numpy() * 255).clip(0, 255).astype(np.uint8)
        return Image.fromarray(arr, mode="RGB")


def create_and_save_model(path: Path, latent_dim: int = 32, hidden: int = 128) -> dict:
    """Create model, save state_dict, return metadata."""
    model = TinyImageGen(latent_dim=latent_dim, hidden=hidden)
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)

    # Save pure state_dict (smaller & portable)
    state = model.state_dict()
    buffer = io.BytesIO()
    torch.save(state, buffer)
    data = buffer.getvalue()

    path.write_bytes(data)
    sha = hashlib.sha256(data).hexdigest()
    size = len(data)

    # Also generate a sample image for verification
    sample = model.generate(seed=123)
    sample_path = path.with_suffix(".sample.png")
    sample.save(sample_path)

    return {
        "path": str(path),
        "size_bytes": size,
        "sha256": sha,
        "architecture": "TinyImageGen",
        "latent_dim": latent_dim,
        "hidden": hidden,
        "img_size": 64,
        "sample_image": str(sample_path),
        "params": sum(p.numel() for p in model.parameters()),
    }


def load_model_from_bytes(data: bytes, device: str = "cpu") -> TinyImageGen:
    """Load state_dict from bytes into a fresh TinyImageGen."""
    buffer = io.BytesIO(data)
    state = torch.load(buffer, map_location=device, weights_only=True)
    # Infer dimensions from state_dict shapes
    # net.0.weight is Linear(latent → hidden)
    w0 = state["net.0.weight"]
    hidden, latent = w0.shape
    # net.4.weight is Linear(hidden → 64*64*3)
    model = TinyImageGen(latent_dim=latent, hidden=hidden)
    model.load_state_dict(state)
    model.to(device)
    model.eval()
    return model


def verify_model_integrity(original_data: bytes, recovered_data: bytes) -> bool:
    return hashlib.sha256(original_data).digest() == hashlib.sha256(recovered_data).digest()


if __name__ == "__main__":
    meta = create_and_save_model(Path("/tmp/tiny_dynasty_model.pt"))
    print(meta)
    model = load_model_from_bytes(Path(meta["path"]).read_bytes())
    img = model.generate(seed=999)
    print("Generated image size:", img.size)
