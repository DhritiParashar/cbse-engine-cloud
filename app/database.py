import os
import asyncpg
from dotenv import load_dotenv

load_dotenv()

NEON_FALLBACK = ""
DATABASE_URL = (os.getenv("DATABASE_URL") or NEON_FALLBACK).strip()

_db_pool = None

async def init_db_pool():
    global _db_pool
    if _db_pool is None:
        if not DATABASE_URL or "localhost" in DATABASE_URL or "127.0.0.1" in DATABASE_URL:
            print("Local offline mode active (no remote Neon DATABASE_URL configured).")
            return None
        try:
            _db_pool = await asyncpg.create_pool(
                dsn=DATABASE_URL,
                min_size=1,
                max_size=10,
                ssl="require"
            )
            print("Successfully initialized Neon DB connection pool.")
        except Exception as e:
            print(f"Warning: Neon DB pool unavailable ({e}); continuing in offline mode.")
            _db_pool = None
    return _db_pool

async def close_db_pool():
    global _db_pool
    if _db_pool is not None:
        await _db_pool.close()
        _db_pool = None
        print("Closed Neon DB connection pool.")

async def get_db_pool():
    for k in ("_pool", "db_pool", "pool"):
        if k in globals() and globals()[k] is not None:
            return globals()[k]
    return None

