# UNIFIED_NEON_ENV_BOOTSTRAP
import os, pathlib
try:
    from dotenv import load_dotenv
    load_dotenv(pathlib.Path(__file__).resolve().parents[1] / '.env', override=False)
except Exception:
    _ef = pathlib.Path(__file__).resolve().parents[1] / '.env'
    if _ef.exists():
        for _ln in _ef.read_text(encoding='utf-8', errors='ignore').splitlines():
            if '=' in _ln and not _ln.strip().startswith('#'):
                _k, _v = _ln.split('=', 1)
                os.environ.setdefault(_k.strip(), _v.strip().strip('"').strip("'"))

import os
from typing import Optional
import asyncpg
from dotenv import load_dotenv

load_dotenv()

_pool: Optional[asyncpg.Pool] = None

async def init_db_pool():
    global _pool
    db_url = os.environ.get("DATABASE_URL", "").strip()
    if not db_url:
        print("[DB INFO] DATABASE_URL not set locally; running in offline local fallback mode.")
        _pool = None
        return None
    try:
        _pool = await asyncpg.create_pool(dsn=db_url, min_size=1, max_size=5, command_timeout=15)
        print("[DB OK] Connected to PostgreSQL pool.")
    except Exception as exc:
        print(f"[DB WARN] PostgreSQL unreachable ({exc}); running in offline local fallback mode.")
        _pool = None
    return _pool

async def close_db_pool():
    global _pool
    if _pool is not None:
        await _pool.close()
        _pool = None

def get_db_pool() -> Optional[asyncpg.Pool]:
    return _pool
