# NON_BLOCKING_RENDER_STARTUP_HELPER
import threading as _thr
def _run_seed_bg(fn, *args, **kwargs):
    def _worker():
        try:
            fn(*args, **kwargs)
        except Exception as _e:
            print(f"[BG_SEED_WARN] {getattr(fn, '__name__', 'seed')}: {_e}")
    _thr.Thread(target=_worker, daemon=True).start()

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

from pathlib import Path
from typing import Optional
from pydantic import BaseModel
from fastapi import FastAPI, Depends
from fastapi.responses import FileResponse, JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from app.database import init_db_pool, close_db_pool, get_db_pool
from app.routes.mock_test import router as mock_test_router
from app.routes.auth import router as auth_router
from app.routes.curriculum import router as curriculum_router
from app.routes import subscription

# Initialize FastAPI instance FIRST
app = FastAPI(title="CBSE Master Tutor Engine", version="2.0.0")

# UptimeRobot HEAD & Health Check Support (200 OK)
from fastapi import Response as _UptimeResponse

@app.middleware("http")
async def _uptime_head_middleware(request, call_next):
    if request.method == "HEAD":
        return _UptimeResponse(status_code=200)
    return await call_next(request)

@app.api_route("/health", methods=["GET", "HEAD"])
async def _health_check():
    return {"status": "ok"}

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Startup and shutdown database lifecycle hooks
@app.on_event("startup")
async def startup():
    await init_db_pool()

@app.on_event("shutdown")
async def shutdown():
    await close_db_pool()

@app.exception_handler(Exception)
async def _global_json_exception_handler(request, exc):
    return JSONResponse(
        status_code=500,
        content={"status": "error", "detail": f"{type(exc).__name__}: {exc}"}
    )

# Register API Routers
app.include_router(auth_router)
app.include_router(curriculum_router)
app.include_router(mock_test_router)
app.include_router(subscription.router)

# Feedback Data Model & Route
class FeedbackPayload(BaseModel):
    category: str
    contact: Optional[str] = "Anonymous"
    comments: str
    subject: Optional[str] = None
    chapter: Optional[str] = None
    main_tab: Optional[int] = None
    screen_resolution: Optional[str] = None
    user_agent: Optional[str] = None

@app.post("/api/feedback")
async def log_feedback(fb: FeedbackPayload, pool = Depends(get_db_pool)):
    async with pool.acquire() as conn:
        await conn.execute(
            """
            INSERT INTO app_feedback (category, contact, comments, subject, chapter, main_tab, screen_resolution, user_agent)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8);
            """,
            fb.category, fb.contact, fb.comments, fb.subject, fb.chapter, fb.main_tab, fb.screen_resolution, fb.user_agent
        )
    return {"status": "success", "message": "Feedback recorded"}

# Static and Frontend File Serving
DATA_DIR = Path(__file__).resolve().parent.parent / "frontend" / "data"
app.mount("/data", StaticFiles(directory=DATA_DIR), name="data")
JS_DIR = Path(__file__).resolve().parent.parent / "frontend" / "js"
app.mount("/js", StaticFiles(directory=JS_DIR), name="js")

FRONTEND_FILE = Path(__file__).resolve().parent.parent / "frontend" / "index.html"

@app.get("/")
async def serve_index():
    return FileResponse(FRONTEND_FILE)


# --- ONE-SHOT NEON USER/PHONE RESET ENDPOINT ---
@app.post("/api/admin/purge-users-2026")
async def _admin_purge_neon_users(secret: str = ""):
    import os
    from sqlalchemy import create_engine, text, inspect
    if secret != "GOALISB_RESET_2026":
        return {"ok": False, "error": "Invalid reset secret"}
    db_url = (os.getenv("DATABASE_URL") or "").strip()
    db_url = db_url.replace("postgresql+asyncpg://", "postgresql://")
    if db_url.startswith("postgres://"):
        db_url = "postgresql://" + db_url[len("postgres://"):]
    if not db_url:
        return {"ok": False, "error": "DATABASE_URL not set"}
    eng = create_engine(db_url)
    existing = inspect(eng).get_table_names()
    keep_kw = ("question", "chapter", "module", "pyq", "syllabus", "ncert", "trap")
    wipe_kw = ("user", "otp", "session", "reset", "challenge", "mock", "auth", "account", "learner", "student")
    cleared = {}
    with eng.begin() as conn:
        for tbl in existing:
            low = tbl.lower()
            if any(k in low for k in keep_kw):
                continue
            if any(k in low for k in wipe_kw):
                cnt = conn.execute(text(f'SELECT COUNT(*) FROM "{tbl}"')).scalar() or 0
                conn.execute(text(f'TRUNCATE TABLE "{tbl}" RESTART IDENTITY CASCADE'))
                cleared[tbl] = cnt
    return {"ok": True, "all_tables": existing, "purged": cleared}
