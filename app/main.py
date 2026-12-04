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
    import os, asyncpg
    if secret != "GOALISB_RESET_2026":
        return {"ok": False, "error": "Invalid reset secret"}
    db_url = (os.getenv("DATABASE_URL") or "").strip()
    if db_url.startswith("postgresql+asyncpg://"):
        db_url = "postgresql://" + db_url[len("postgresql+asyncpg://"):]
    elif db_url.startswith("postgres://"):
        db_url = "postgresql://" + db_url[len("postgres://"):]
    if not db_url:
        return {"ok": False, "error": "DATABASE_URL not set in Render environment"}
    targets = [
        "user_sessions", "otp_challenges", "password_reset_challenges",
        "mock_attempts", "student_sessions", "student_users", "ipm_users", "users"
    ]
    cleared = {}
    conn = await asyncpg.connect(db_url)
    try:
        rows = await conn.fetch("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'")
        existing = {r["table_name"] for r in rows}
        for tbl in targets:
            if tbl in existing:
                cnt = await conn.fetchval(f"SELECT COUNT(*) FROM {tbl}") or 0
                await conn.execute(f"TRUNCATE TABLE {tbl} RESTART IDENTITY CASCADE")
                cleared[tbl] = cnt
    finally:
        await conn.close()
    return {"ok": True, "purged": cleared}
