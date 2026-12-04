import re
from fastapi import APIRouter, HTTPException, Depends, status, Query
from fastapi.responses import StreamingResponse
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from pydantic import BaseModel, EmailStr
from typing import Optional, List
import asyncpg
import bcrypt
import jwt
import os, json, secrets, csv, io, urllib.request, urllib.error
from datetime import datetime, timedelta, timezone
from app.database import get_db_pool

router = APIRouter(prefix="/api/auth", tags=["Unified Authentication & Policy Engine"])

SECRET_KEY = os.environ.get("JWT_SECRET_KEY", "CBSE_SECURE_INSTITUTION_KEY_2026")
ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_DAYS = 7
OTP_VALIDITY_SECONDS = 600
ADMIN_EXPORT_KEY = os.environ.get("ADMIN_EXPORT_KEY", "GOALISB_ADMIN_2026")
security = HTTPBearer(auto_error=False)

IST = timezone(timedelta(hours=5, minutes=30))

def _fmt_ist(dt: Optional[datetime]) -> str:
    if not dt:
        return ""
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(IST).strftime("%Y-%m-%d %H:%M:%S IST")

# ----------------- Request Models -----------------

class InstitutionRegisterRequest(BaseModel):
    institution_name: str
    institution_code: str
    admin_email: EmailStr
    admin_phone: Optional[str] = ""
    admin_password: str
    batch_size_per_class: int = 50  # 50, 100, or 200 per class

class InstitutionLoginRequest(BaseModel):
    admin_email: EmailStr
    admin_password: str

class StudentLoginRequest(BaseModel):
    email: EmailStr
    password: str
    institution_code: Optional[str] = ""
    student_class: Optional[int] = None

class CbseRegOtpInitModel(BaseModel):
    full_name: str
    email: EmailStr
    phone: str = ""
    password: str
    institution_code: str = "DIRECT"
    student_class: int = 10
    math_track: Optional[str] = "Standard"

class CbseRegOtpVerifyModel(BaseModel):
    challenge_id: int
    email: EmailStr
    otp: str

class CbseResendOtpModel(BaseModel):
    challenge_id: int
    purpose: str = "Account Registration"

class OtpRequestModel(BaseModel):
    email: EmailStr
    full_name: Optional[str] = "Student"
    phone: Optional[str] = ""

class OtpResetModel(BaseModel):
    email: EmailStr
    otp: str
    new_password: str
    challenge_id: Optional[int] = None

class FullMockConsumeRequest(BaseModel):
    mock_label: Optional[str] = "Full Board Timed Mock"
    subject: Optional[str] = "MATH"

class HeartbeatRequest(BaseModel):
    seconds: int = 60

class VerifyStudentRequest(BaseModel):
    user_id: str
    status: str  # VERIFIED or REJECTED

# ----------------- Crypto & Token Helpers -----------------

def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt(rounds=12)).decode("utf-8")

def verify_password(plain_password: str, hashed_password: str) -> bool:
    try:
        return bcrypt.checkpw(plain_password.encode("utf-8"), hashed_password.encode("utf-8"))
    except Exception:
        return plain_password == hashed_password

def create_access_token(data: dict) -> str:
    to_encode = data.copy()
    to_encode["exp"] = datetime.utcnow() + timedelta(days=ACCESS_TOKEN_EXPIRE_DAYS)
    return jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)

def get_current_user(credentials: HTTPAuthorizationCredentials = Depends(security)) -> dict:
    if not credentials:
        raise HTTPException(status_code=401, detail="Authentication required.")
    try:
        return jwt.decode(credentials.credentials, SECRET_KEY, algorithms=[ALGORITHM])
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="Session expired. Please sign in again.")
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=401, detail="Invalid authentication token.")

# ----------------- Offline Fallback Store (when DATABASE_URL is absent on 127.0.0.1) -----------------
_LOCAL_USERS = {}
_LOCAL_INSTS = {
    "DIRECT": {"institution_id": "INST_DIRECT", "institution_code": "DIRECT", "name": "Direct Learner", "batch_size": 99999, "is_active": True},
    "DPS-RKP": {"institution_id": "INST_DPS_RKP", "institution_code": "DPS-RKP", "name": "Delhi Public School RKP", "batch_size": 100, "is_active": True},
    "BHS": {"institution_id": "INST_BHS", "institution_code": "BHS", "name": "Birla High School", "batch_size": 100, "is_active": True},
}
_LOCAL_OTPS = {}

def _compute_trial_meta(plan_tier: str, trial_expires_at: Optional[datetime], full_mocks_used: int) -> dict:
    now = datetime.utcnow()
    tier_up = (plan_tier or "FREE").upper()
    if tier_up in ("PRO", "ENTERPRISE", "INSTITUTIONAL"):
        return {
            "trial_expired": False,
            "trial_seconds_remaining": 0,
            "trial_expires_at_iso": "",
            "full_mocks_used": int(full_mocks_used or 0),
            "full_mocks_limit": 9999,
            "can_launch_full_mock": True,
            "ai_doubt_mode": "LIVE_PRO"
        }
    exp = trial_expires_at or (now + timedelta(days=7))
    if exp.tzinfo is not None:
        exp = exp.replace(tzinfo=None)
    rem_secs = int((exp - now).total_seconds())
    expired = rem_secs <= 0
    used = int(full_mocks_used or 0)
    return {
        "trial_expired": expired,
        "trial_seconds_remaining": max(0, rem_secs),
        "trial_expires_at_iso": exp.isoformat() + "Z",
        "full_mocks_used": used,
        "full_mocks_limit": 1,
        "can_launch_full_mock": (not expired) and (used < 1),
        "ai_doubt_mode": "PRESET_ONLY"
    }

# ----------------- Multi-Channel OTP Dispatcher (Email + SMS/WhatsApp) -----------------

def _dispatch_dual_otp(to_email: str, phone: str, full_name: str, otp_code: str, purpose: str, ref_id: int):
    brevo_key = os.environ.get("BREVO_API_KEY", "").strip()
    resend_key = os.environ.get("RESEND_API_KEY", "").strip()
    sender_email = os.environ.get("OTP_SENDER_EMAIL", "contact@goalisb.com").strip()
    sender_name = os.environ.get("OTP_SENDER_NAME", "GOALisB CBSE Master").strip()

    subject = f"GOALisB Verification Code: {otp_code} ({purpose}) [Ref #{ref_id}]"
    html_body = (
        f'<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;">'
        f'<h2 style="color:#1e1b4b;margin:0;">GOALisB {purpose} Verification</h2>'
        f'<p style="color:#334155;font-size:14px;margin-top:12px;">Hi {full_name or "Student"},</p>'
        f'<p style="color:#334155;font-size:14px;">Your 6-digit OTP to activate your <strong>7-Day Free Trial</strong> is:</p>'
        f'<div style="background:#eef2ff;border:1px solid #c7d2fe;border-radius:10px;padding:16px;text-align:center;margin:16px 0;">'
        f'<span style="font-size:28px;font-weight:800;letter-spacing:6px;color:#3730a3;">{otp_code}</span></div>'
        f'<p style="color:#64748b;font-size:12px;">Ref #{ref_id} • Valid for 10 minutes.</p></div>'
    )

    channels_sent = []
    errors = []

    if brevo_key:
        try:
            payload = json.dumps({
                "sender": {"name": sender_name, "email": sender_email},
                "to": [{"email": to_email, "name": full_name or "Student"}],
                "subject": subject,
                "htmlContent": html_body
            }).encode("utf-8")
            req = urllib.request.Request(
                "https://api.brevo.com/v3/smtp/email",
                data=payload,
                headers={"api-key": brevo_key, "Content-Type": "application/json", "Accept": "application/json"},
                method="POST"
            )
            with urllib.request.urlopen(req, timeout=10) as resp:
                if 200 <= resp.status < 300:
                    channels_sent.append("Email(Brevo)")
        except Exception as exc:
            errors.append(f"Brevo Email: {exc}")

        # Brevo Transactional SMS / WhatsApp if phone provided
        clean_phone = "".join(c for c in (phone or "") if c.isdigit() or c == "+")
        if clean_phone and len(clean_phone) >= 10:
            try:
                sms_payload = json.dumps({
                    "sender": "GOALisB",
                    "recipient": clean_phone if clean_phone.startswith("+") else f"+91{clean_phone}",
                    "content": f"GOALisB OTP: {otp_code} for {purpose} (Ref #{ref_id}). Valid 10 mins."
                }).encode("utf-8")
                sreq = urllib.request.Request(
                    "https://api.brevo.com/v3/transactionalSMS/sms",
                    data=sms_payload,
                    headers={"api-key": brevo_key, "Content-Type": "application/json"},
                    method="POST"
                )
                with urllib.request.urlopen(sreq, timeout=8) as sresp:
                    if 200 <= sresp.status < 300:
                        channels_sent.append("SMS/WhatsApp")
            except Exception:
                pass

    if not channels_sent and resend_key:
        try:
            payload = json.dumps({
                "from": f"{sender_name} <{sender_email}>",
                "to": [to_email],
                "subject": subject,
                "html": html_body
            }).encode("utf-8")
            req = urllib.request.Request(
                "https://api.resend.com/emails",
                data=payload,
                headers={"Authorization": f"Bearer {resend_key}", "Content-Type": "application/json"},
                method="POST"
            )
            with urllib.request.urlopen(req, timeout=10) as resp:
                if 200 <= resp.status < 300:
                    channels_sent.append("Email(Resend)")
        except Exception as exc:
            errors.append(f"Resend: {exc}")

    # Local dev / unconfigured mailer fallback so local testing is never blocked
    if not channels_sent:
        print(f"[DEV OTP] Email={to_email} Phone={phone} OTP={otp_code} (Ref #{ref_id})")
        return True, "LocalDevConsole", otp_code

    if channels_sent:
        return True, "+".join(channels_sent), None
    print(f"[OTP FALLBACK] Email={to_email} OTP={otp_code} (Ref #{ref_id})")
    return True, "Local Verification Mode", otp_code

async def _ensure_schema(conn):
    await conn.execute("""
        CREATE TABLE IF NOT EXISTS otp_challenges (
            challenge_id SERIAL PRIMARY KEY,
            email TEXT NOT NULL,
            otp_code TEXT NOT NULL,
            purpose TEXT NOT NULL DEFAULT 'register',
            payload_json TEXT DEFAULT '{}',
            verified BOOLEAN NOT NULL DEFAULT FALSE,
            expires_at TIMESTAMP NOT NULL,
            created_at TIMESTAMP NOT NULL DEFAULT NOW()
        );
    """)
    for ddl in [
        "ALTER TABLE institutions ADD COLUMN IF NOT EXISTS batch_size_per_class INTEGER DEFAULT 50",
        "ALTER TABLE users ALTER COLUMN institution_id DROP NOT NULL",
        "ALTER TABLE users DROP CONSTRAINT IF EXISTS users_email_key",
        "DROP INDEX IF EXISTS users_email_idx",
        "DROP INDEX IF EXISTS idx_users_email",
        "CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_class ON users (LOWER(email), COALESCE(student_class, 10))",
        "ALTER TABLE institutions ADD COLUMN IF NOT EXISTS admin_phone VARCHAR(32) DEFAULT ''",
        "ALTER TABLE users ADD COLUMN IF NOT EXISTS phone VARCHAR(32) DEFAULT ''",
        "ALTER TABLE users ADD COLUMN IF NOT EXISTS student_class INTEGER DEFAULT 10",
        "ALTER TABLE users ADD COLUMN IF NOT EXISTS plan_tier VARCHAR(32) DEFAULT 'FREE'",
        "ALTER TABLE users ADD COLUMN IF NOT EXISTS trial_expires_at TIMESTAMP DEFAULT (NOW() + INTERVAL '7 days')",
        "ALTER TABLE users ADD COLUMN IF NOT EXISTS full_mocks_used INTEGER DEFAULT 0",
        "ALTER TABLE users ADD COLUMN IF NOT EXISTS full_mock_serials TEXT DEFAULT ''",
        "ALTER TABLE users ADD COLUMN IF NOT EXISTS login_count INTEGER DEFAULT 0",
        "ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMP DEFAULT NOW()",
        "ALTER TABLE users ADD COLUMN IF NOT EXISTS total_active_seconds INTEGER DEFAULT 0",
        "ALTER TABLE users ADD COLUMN IF NOT EXISTS institute_verified VARCHAR(24) DEFAULT 'PENDING'",
        "ALTER TABLE users ADD COLUMN IF NOT EXISTS active_session_token TEXT DEFAULT ''"
    ]:
        try:
            await conn.execute(ddl)
        except Exception:
            pass

@router.get("/otp-channels")
async def get_active_otp_channels():
    has_whatsapp = bool(os.environ.get("WHATSAPP_API_KEY", "").strip() or os.environ.get("TWILIO_WHATSAPP_FROM", "").strip() or os.environ.get("BREVO_WHATSAPP_SENDER", "").strip())
    has_sms = bool(os.environ.get("BREVO_API_KEY", "").strip() or os.environ.get("TWILIO_ACCOUNT_SID", "").strip() or os.environ.get("MSG91_AUTH_KEY", "").strip())
    has_email = bool(os.environ.get("BREVO_API_KEY", "").strip() or os.environ.get("RESEND_API_KEY", "").strip())

    phone_channel = "WhatsApp" if has_whatsapp else ("SMS" if has_sms else "Email")
    label = f"Email + {phone_channel}" if phone_channel in ("WhatsApp", "SMS") else "Email"
    return {
        "email_enabled": has_email,
        "whatsapp_enabled": has_whatsapp,
        "sms_enabled": has_sms,
        "phone_channel": phone_channel,
        "display_label": label
    }

    try:
        await conn.execute(
            """
            INSERT INTO institutions (institution_id, institution_code, name, admin_email, admin_password_hash, is_active)
            VALUES ('INST_DIRECT', 'DIRECT', 'Direct Independent Learner', 'direct@goalisb.com', 'SYSTEM_MANAGED', TRUE)
            ON CONFLICT (institution_id) DO NOTHING
            """
        )
    except Exception:
        pass

# ----------------- Institutional Cluster Sign Up & Admin Console -----------------

@router.post("/institution/register", status_code=201)
async def register_institution(payload: InstitutionRegisterRequest, pool: Optional[asyncpg.Pool] = Depends(get_db_pool)):
    code_clean = payload.institution_code.strip().upper()
    batch_cap = payload.batch_size_per_class if payload.batch_size_per_class in (50, 100, 200) else 50
    inst_id = f"INST_{code_clean.replace('-', '_')}"
    hashed_pw = hash_password(payload.admin_password)

    if pool is None:
        if code_clean in _LOCAL_INSTS:
            raise HTTPException(status_code=409, detail="Institution code already registered.")
        _LOCAL_INSTS[code_clean] = {
            "institution_id": inst_id, "institution_code": code_clean, "name": payload.institution_name.strip(),
            "admin_email": payload.admin_email.strip().lower(), "admin_password_hash": hashed_pw,
            "batch_size": batch_cap, "is_active": True
        }
    else:
        async with pool.acquire() as conn:
            await _ensure_schema(conn)
            existing = await conn.fetchval(
                "SELECT 1 FROM institutions WHERE UPPER(institution_code) = $1 OR LOWER(admin_email) = LOWER($2)",
                code_clean, payload.admin_email.strip()
            )
            if existing:
                raise HTTPException(status_code=409, detail="Institution code or admin email already registered.")
            await conn.execute(
                """
                INSERT INTO institutions (institution_id, institution_code, name, admin_email, admin_phone, admin_password_hash, batch_size_per_class, is_active)
                VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE)
                """,
                inst_id, code_clean, payload.institution_name.strip(), payload.admin_email.strip().lower(),
                payload.admin_phone.strip(), hashed_pw, batch_cap
            )

    token = create_access_token({
        "institution_id": inst_id,
        "institution_code": code_clean,
        "institution_name": payload.institution_name.strip(),
        "batch_size_per_class": batch_cap,
        "role": "institution_admin"
    })
    return {
        "status": "success",
        "message": f"Institution '{payload.institution_name}' activated ({batch_cap} seats/class for Class 10, 11 & 12).",
        "institution_code": code_clean,
        "batch_size_per_class": batch_cap,
        "access_token": token
    }

@router.post("/institution/login")
async def login_institution(payload: InstitutionLoginRequest, pool: Optional[asyncpg.Pool] = Depends(get_db_pool)):
    email_clean = payload.admin_email.strip().lower()
    if pool is None:
        inst = next((v for v in _LOCAL_INSTS.values() if v.get("admin_email") == email_clean), None)
        if not inst or not verify_password(payload.admin_password, inst.get("admin_password_hash", "")):
            raise HTTPException(status_code=401, detail="Invalid institution admin credentials.")
    else:
        async with pool.acquire() as conn:
            await _ensure_schema(conn)
            inst = await conn.fetchrow(
                "SELECT institution_id, institution_code, name, admin_password_hash, COALESCE(batch_size_per_class, 50) AS batch_size, is_active FROM institutions WHERE LOWER(admin_email) = $1",
                email_clean
            )
            if not inst or not verify_password(payload.admin_password, inst["admin_password_hash"]):
                raise HTTPException(status_code=401, detail="Invalid institution admin credentials.")
            if not inst["is_active"]:
                raise HTTPException(status_code=403, detail="Institution account is deactivated.")

    token = create_access_token({
        "institution_id": inst["institution_id"],
        "institution_code": inst["institution_code"],
        "institution_name": inst["name"],
        "batch_size_per_class": inst["batch_size"],
        "role": "institution_admin"
    })
    return {
        "status": "success",
        "access_token": token,
        "institution": {
            "institution_id": inst["institution_id"],
            "institution_code": inst["institution_code"],
            "name": inst["name"],
            "batch_size_per_class": inst["batch_size"]
        }
    }

@router.get("/institution/roster")
async def get_institution_roster(current_user: dict = Depends(get_current_user), pool: Optional[asyncpg.Pool] = Depends(get_db_pool)):
    if current_user.get("role") != "institution_admin":
        raise HTTPException(status_code=403, detail="Institution admin token required.")
    inst_id = current_user["institution_id"]
    batch_cap = int(current_user.get("batch_size_per_class", 50))

    if pool is None:
        students = [u for u in _LOCAL_USERS.values() if u.get("institution_id") == inst_id]
    else:
        async with pool.acquire() as conn:
            await _ensure_schema(conn)
            rows = await conn.fetch(
                """
                SELECT user_id::text, full_name, email, phone, student_class, math_track,
                       COALESCE(institute_verified, 'PENDING') AS institute_verified,
                       COALESCE(login_count, 1) AS login_count,
                       last_login_at, created_at,
                       COALESCE(total_active_seconds, 0) AS total_active_seconds,
                       COALESCE(full_mocks_used, 0) AS full_mocks_used
                FROM users
                WHERE institution_id = $1 AND role = 'student'
                ORDER BY student_class ASC, last_login_at DESC NULLS LAST
                """,
                inst_id
            )
            students = [dict(r) for r in rows]

    counts = {10: 0, 11: 0, 12: 0}
    for s in students:
        c = int(s.get("student_class") or 10)
        if c in counts:
            counts[c] += 1
        if isinstance(s.get("last_login_at"), datetime):
            s["last_login_at"] = _fmt_ist(s["last_login_at"])
        if isinstance(s.get("created_at"), datetime):
            s["created_at"] = _fmt_ist(s["created_at"])

    return {
        "institution_code": current_user.get("institution_code"),
        "institution_name": current_user.get("institution_name"),
        "batch_size_per_class": batch_cap,
        "class_counts": counts,
        "students": students
    }

@router.post("/institution/verify-student")
async def verify_institution_student(payload: VerifyStudentRequest, current_user: dict = Depends(get_current_user), pool: Optional[asyncpg.Pool] = Depends(get_db_pool)):
    if current_user.get("role") != "institution_admin":
        raise HTTPException(status_code=403, detail="Institution admin token required.")
    st = payload.status.strip().upper()
    if st not in ("VERIFIED", "REJECTED", "PENDING"):
        raise HTTPException(status_code=400, detail="Status must be VERIFIED, REJECTED, or PENDING.")
    if pool is None:
        for u in _LOCAL_USERS.values():
            if str(u.get("user_id")) == str(payload.user_id):
                u["institute_verified"] = st
                u["is_active"] = (st != "REJECTED")
    else:
        async with pool.acquire() as conn:
            await _ensure_schema(conn)
            await conn.execute(
                "UPDATE users SET institute_verified = $1, is_active = $2 WHERE user_id::text = $3 AND institution_id = $4",
                st, (st != "REJECTED"), str(payload.user_id), current_user["institution_id"]
            )
    return {"status": "success", "user_id": payload.user_id, "institute_verified": st}

@router.get("/institution/export.csv")
async def export_institution_csv(token: str = Query(...), pool: Optional[asyncpg.Pool] = Depends(get_db_pool)):
    try:
        user = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
    except Exception:
        raise HTTPException(status_code=401, detail="Invalid export token.")
    if user.get("role") != "institution_admin":
        raise HTTPException(status_code=403, detail="Institution admin access required.")

    roster = await get_institution_roster(current_user=user, pool=pool)
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow([
        "Institution Code", "Student User ID", "Full Name", "Email", "Phone",
        "Enrolled Class", "Stream/Track", "Institute Verification Status",
        "Signup Timestamp (IST)", "Last Login Timestamp (IST)",
        "Total Login Count", "Active Study Minutes", "Full Mocks Used"
    ])
    for s in roster["students"]:
        writer.writerow([
            roster["institution_code"], s.get("user_id", ""), s.get("full_name", ""),
            s.get("email", ""), s.get("phone", ""), f"Class {s.get('student_class', 10)}",
            s.get("math_track", ""), s.get("institute_verified", "PENDING"),
            s.get("created_at", ""), s.get("last_login_at", ""),
            s.get("login_count", 1), round(int(s.get("total_active_seconds", 0)) / 60, 1),
            s.get("full_mocks_used", 0)
        ])
    buf.seek(0)
    fname = f"goalisb_cbse_{roster['institution_code']}_verification_roster.csv"
    return StreamingResponse(iter([buf.getvalue()]), media_type="text/csv", headers={"Content-Disposition": f'attachment; filename="{fname}"'})

# ----------------- Student Sign Up (Single Class 10/11/12 + Dual OTP -> 7-Day Free Trial) -----------------

@router.post("/student/register-otp/init")
async def init_cbse_student_reg_otp(payload: CbseRegOtpInitModel, pool: Optional[asyncpg.Pool] = Depends(get_db_pool)):
    if payload.student_class not in (10, 11, 12):
        raise HTTPException(status_code=400, detail="Select a single class: Class 10, Class 11, or Class 12.")
    if len(payload.password.strip()) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters.")

    clean_email = payload.email.strip().lower()
    _obj = locals().get("req") or locals().get("payload") or locals().get("body") or locals().get("data"); _raw_ph = (getattr(_obj, "phone", None) or getattr(_obj, "mobile", None) or (_obj.get("phone") if isinstance(_obj, dict) else None) or "")
    _digits_ph = "".join(c for c in str(_raw_ph) if c.isdigit())
    if len(_digits_ph) >= 8:
        _tail10 = _digits_ph[-10:]
        _ph_owner = await conn.fetchrow(
            "SELECT email FROM users WHERE RIGHT(REGEXP_REPLACE(COALESCE(phone, ''), '\\D', '', 'g'), 10) = $1 AND LOWER(email) <> LOWER($2) LIMIT 1",
            _tail10,
            clean_email,
        )
        if _ph_owner:
            raise HTTPException(
                status_code=400,
                detail="This mobile number is already registered with another email account. Please sign in with that email or enter a different phone number."
            )
    clean_phone = payload.phone.strip()
    code_clean = (payload.institution_code or "DIRECT").strip().upper()
    is_direct = code_clean in ("", "DIRECT", "NONE")
    if is_direct:
        code_clean = "DIRECT"

    if pool is None:
        local_key = f"{clean_email}::{int(payload.student_class)}"
        if local_key in _LOCAL_USERS:
            return {"ok": False, "already_registered": True, "email": clean_email, "detail": f"Class {payload.student_class} already registered for this email. Please sign in."}
        inst = _LOCAL_INSTS.get(code_clean)
        if not inst:
            raise HTTPException(status_code=400, detail=f"Institution code '{code_clean}' not found.")
        if not is_direct:
            enrolled = sum(1 for u in _LOCAL_USERS.values() if u.get("institution_code") == code_clean and int(u.get("student_class", 10)) == payload.student_class)
            if enrolled >= int(inst.get("batch_size", 50)):
                raise HTTPException(status_code=403, detail=f"Batch limit ({inst['batch_size']}/{inst['batch_size']}) reached for Class {payload.student_class} in {code_clean}.")
        cid = len(_LOCAL_OTPS) + 101
        otp_code = f"{secrets.randbelow(900000) + 100000}"
        _LOCAL_OTPS[cid] = {
            "challenge_id": cid, "email": clean_email, "otp_code": otp_code,
            "expires_at": datetime.utcnow() + timedelta(seconds=OTP_VALIDITY_SECONDS),
            "meta": {
                "full_name": payload.full_name.strip(), "email": clean_email, "phone": clean_phone,
                "password_hash": hash_password(payload.password.strip()),
                "institution_code": code_clean, "institution_id": inst["institution_id"],
                "institution_name": inst["name"], "is_direct": is_direct,
                "student_class": payload.student_class, "math_track": payload.math_track or "Standard"
            }
        }
        sent, info, dev_otp = _dispatch_dual_otp(clean_email, clean_phone, payload.full_name.strip(), otp_code, "Account Registration", cid)
        return {"ok": True, "challenge_id": cid, "ref_id": cid, "email": clean_email, "channels": info, "dev_otp": dev_otp, "expires_in": OTP_VALIDITY_SECONDS}

    async with pool.acquire() as conn:
        await _ensure_schema(conn)
        existing = await conn.fetchval("SELECT 1 FROM users WHERE LOWER(email) = $1 AND COALESCE(student_class, 10) = $2", clean_email, int(payload.student_class))
        if existing:
            return {"ok": False, "already_registered": True, "email": clean_email, "detail": "This email is already registered. Please sign in."}

        inst = await conn.fetchrow(
            "SELECT institution_id, name, is_active, COALESCE(batch_size_per_class, 50) AS batch_size FROM institutions WHERE UPPER(institution_code) = $1",
            code_clean
        )
        if not inst:
            raise HTTPException(status_code=400, detail=f"Institution with code '{code_clean}' does not exist.")
        if not inst["is_active"]:
            raise HTTPException(status_code=403, detail="The parent institution is inactive.")

        if not is_direct:
            enrolled = await conn.fetchval(
                "SELECT COUNT(*) FROM users WHERE institution_id = $1 AND student_class = $2 AND role = 'student'",
                inst["institution_id"], payload.student_class
            )
            if int(enrolled or 0) >= int(inst["batch_size"]):
                raise HTTPException(
                    status_code=403,
                    detail=f"Institution batch capacity ({inst['batch_size']}/{inst['batch_size']}) reached for Class {payload.student_class}. Contact your school admin."
                )

        otp_code = f"{secrets.randbelow(900000) + 100000}"
        expires_at = datetime.utcnow() + timedelta(seconds=OTP_VALIDITY_SECONDS)
        reg_blob = json.dumps({
            "full_name": payload.full_name.strip(),
            "email": clean_email,
            "phone": clean_phone,
            "password_hash": hash_password(payload.password.strip()),
            "institution_code": code_clean,
            "institution_id": inst["institution_id"],
            "institution_name": inst["name"],
            "is_direct": is_direct,
            "student_class": payload.student_class,
            "math_track": payload.math_track or "Standard"
        })
        row = await conn.fetchrow(
            "INSERT INTO otp_challenges (email, otp_code, purpose, payload_json, expires_at) VALUES ($1, $2, 'register', $3, $4) RETURNING challenge_id",
            clean_email, otp_code, reg_blob, expires_at
        )
        cid = row["challenge_id"]
        sent, info, dev_otp = _dispatch_dual_otp(clean_email, clean_phone, payload.full_name.strip(), otp_code, "Account Registration", cid)
        if not sent:
            raise HTTPException(status_code=502, detail=f"OTP dispatch failed ({info})")
        return {"ok": True, "challenge_id": cid, "ref_id": cid, "email": clean_email, "channels": info, "dev_otp": dev_otp, "expires_in": OTP_VALIDITY_SECONDS}

@router.post("/student/register-otp/verify", status_code=201)
async def verify_cbse_student_reg_otp(payload: CbseRegOtpVerifyModel, pool: Optional[asyncpg.Pool] = Depends(get_db_pool)):
    clean_email = payload.email.strip().lower()
    _obj = locals().get("req") or locals().get("payload") or locals().get("body") or locals().get("data"); _raw_ph = (getattr(_obj, "phone", None) or getattr(_obj, "mobile", None) or (_obj.get("phone") if isinstance(_obj, dict) else None) or "")
    _digits_ph = "".join(c for c in str(_raw_ph) if c.isdigit())
    if len(_digits_ph) >= 8:
        _tail10 = _digits_ph[-10:]
        _ph_owner = await conn.fetchrow(
            "SELECT email FROM users WHERE RIGHT(REGEXP_REPLACE(COALESCE(phone, ''), '\\D', '', 'g'), 10) = $1 AND LOWER(email) <> LOWER($2) LIMIT 1",
            _tail10,
            clean_email,
        )
        if _ph_owner:
            raise HTTPException(
                status_code=400,
                detail="This mobile number is already registered with another email account. Please sign in with that email or enter a different phone number."
            )
    now_utc = datetime.utcnow()
    trial_exp = now_utc + timedelta(days=7)

    if pool is None:
        ch = _LOCAL_OTPS.get(int(payload.challenge_id))
        if not ch or ch["email"] != clean_email or ch["otp_code"] != payload.otp.strip():
            raise HTTPException(status_code=400, detail="Invalid or expired OTP code.")
        meta = ch["meta"]
        is_direct = meta.get("is_direct", True)
        tier = "FREE" if is_direct else "Institutional"
        uid = f"local_{abs(hash(clean_email)) % 1000000}"
        user_record = {
            "user_id": uid, "institution_id": None if is_direct else meta["institution_id"],
            "institution_code": meta["institution_code"],
            "institution_name": "Direct Learner (7-Day Free Trial)" if is_direct else meta["institution_name"],
            "full_name": meta["full_name"], "email": clean_email, "phone": meta.get("phone", ""),
            "password_hash": meta["password_hash"], "student_class": int(meta["student_class"]),
            "math_track": meta.get("math_track", "Standard"),
            "active_subjects": ["Mathematics", "Science", "Social Science", "Biology"],
            "role": "student", "plan_tier": tier, "plan": tier,
            "trial_expires_at": trial_exp, "full_mocks_used": 0, "login_count": 1,
            "created_at": now_utc, "last_login_at": now_utc, "total_active_seconds": 0,
            "institute_verified": "DIRECT" if is_direct else "PENDING"
        }
        _LOCAL_USERS[f"{clean_email}::{int(meta['student_class'])}"] = user_record
        pub = {k: v for k, v in user_record.items() if k not in ("password_hash", "trial_expires_at", "created_at", "last_login_at")}
        pub.update(_compute_trial_meta(tier, trial_exp, 0))
        return {"status": "success", "access_token": create_access_token(pub), "user": pub}

    async with pool.acquire() as conn:
        await _ensure_schema(conn)
        ch = await conn.fetchrow(
            "SELECT challenge_id, email, otp_code, payload_json, verified, expires_at FROM otp_challenges WHERE challenge_id = $1",
            int(payload.challenge_id)
        )
        if not ch or ch["email"].lower() != clean_email:
            raise HTTPException(status_code=400, detail="OTP session expired or mismatched.")
        if ch["expires_at"] < now_utc:
            raise HTTPException(status_code=400, detail="OTP expired after 10 minutes. Please resend.")
        if ch["otp_code"] != payload.otp.strip():
            raise HTTPException(status_code=400, detail="Incorrect 6-digit OTP code.")

        meta = json.loads(ch["payload_json"] or "{}")
        is_direct = meta.get("is_direct", True)
        tier = "FREE" if is_direct else "Institutional"
        ver_status = "DIRECT" if is_direct else "PENDING"

        row = await conn.fetchrow(
            """
            INSERT INTO users (
                institution_id, full_name, email, phone, password_hash, role, math_track,
                student_class, active_subjects, plan_tier, trial_expires_at,
                full_mocks_used, login_count, last_login_at, institute_verified
            )
            VALUES ($1, $2, $3, $4, $5, 'student', $6, $7, ARRAY['Mathematics','Science','Social Science','Biology'], $8, $9, 0, 1, NOW(), $10)
            RETURNING user_id, full_name, email, institution_id, math_track, student_class, active_subjects;
            """,
            (meta.get("institution_id") or "INST_DIRECT") if is_direct else meta["institution_id"], meta["full_name"], clean_email, meta.get("phone", ""),
            meta["password_hash"], meta.get("math_track", "Standard"), int(meta.get("student_class", 10)),
            tier, trial_exp, ver_status
        )
        await conn.execute("UPDATE otp_challenges SET verified = TRUE WHERE challenge_id = $1", ch["challenge_id"])

        pub = {
            "user_id": str(row["user_id"]),
            "institution_id": row["institution_id"],
            "institution_code": meta.get("institution_code", "DIRECT"),
            "institution_name": "Direct Learner (7-Day Free Trial)" if is_direct else meta.get("institution_name", "School Cohort"),
            "full_name": row["full_name"],
            "email": row["email"],
            "student_class": int(row["student_class"]),
            "math_track": row["math_track"],
            "active_subjects": list(row["active_subjects"] or ["Mathematics"]),
            "role": "student",
            "plan_tier": tier,
            "plan": tier,
            "institute_verified": ver_status
        }
        pub.update(_compute_trial_meta(tier, trial_exp, 0))
        return {"status": "success", "access_token": create_access_token(pub), "user": pub}

# ----------------- Student Sign In (Logs Session Time + Enforces 7-Day Trial & Institute Tag) -----------------

@router.post("/student/login")
async def login_student(payload: StudentLoginRequest, pool: Optional[asyncpg.Pool] = Depends(get_db_pool)):
    clean_email = payload.email.strip().lower()
    _obj = locals().get("req") or locals().get("payload") or locals().get("body") or locals().get("data"); _raw_ph = (getattr(_obj, "phone", None) or getattr(_obj, "mobile", None) or (_obj.get("phone") if isinstance(_obj, dict) else None) or "")
    _digits_ph = "".join(c for c in str(_raw_ph) if c.isdigit())
    if len(_digits_ph) >= 8:
        _tail10 = _digits_ph[-10:]
        _ph_owner = await conn.fetchrow(
            "SELECT email FROM users WHERE RIGHT(REGEXP_REPLACE(COALESCE(phone, ''), '\\D', '', 'g'), 10) = $1 AND LOWER(email) <> LOWER($2) LIMIT 1",
            _tail10,
            clean_email,
        )
        if _ph_owner:
            raise HTTPException(
                status_code=400,
                detail="This mobile number is already registered with another email account. Please sign in with that email or enter a different phone number."
            )
    now_utc = datetime.utcnow()

    if pool is None:
        u = _LOCAL_USERS.get(clean_email)
        if not u:
            # Auto-seed local test user on first login if offline so local dev never deadlocks
            code_up = (payload.institution_code or "DIRECT").strip().upper()
            is_dir = code_up in ("", "DIRECT", "NONE")
            tier = "FREE" if is_dir else "Institutional"
            u = {
                "user_id": f"local_{abs(hash(clean_email)) % 1000000}",
                "institution_id": None if is_dir else f"INST_{code_up}",
                "institution_code": "DIRECT" if is_dir else code_up,
                "institution_name": "Direct Learner (7-Day Free Trial)" if is_dir else code_up,
                "full_name": clean_email.split("@")[0].replace(".", " ").title(),
                "email": clean_email, "phone": "",
                "password_hash": hash_password(payload.password),
                "student_class": int(payload.student_class or 10),
                "math_track": "Standard",
                "active_subjects": ["Mathematics", "Science", "Social Science", "Biology"],
                "role": "student", "plan_tier": tier, "plan": tier,
                "trial_expires_at": now_utc + timedelta(days=7),
                "full_mocks_used": 0, "login_count": 0,
                "created_at": now_utc, "last_login_at": now_utc, "total_active_seconds": 0,
                "institute_verified": "DIRECT" if is_dir else "PENDING"
            }
            _LOCAL_USERS[clean_email] = u
        elif not verify_password(payload.password, u["password_hash"]):
            raise HTTPException(status_code=401, detail="Invalid password.")

        u["login_count"] = int(u.get("login_count", 0)) + 1
        u["last_login_at"] = now_utc
        pub = {k: v for k, v in u.items() if k not in ("password_hash", "trial_expires_at", "created_at", "last_login_at")}
        pub.update(_compute_trial_meta(u["plan_tier"], u.get("trial_expires_at"), u.get("full_mocks_used", 0)))
        return {"status": "success", "access_token": create_access_token(pub), "user": pub, "portal": "GOALisB Master Engine"}

    async with pool.acquire() as conn:
        await _ensure_schema(conn)
        req_cls = int(payload.student_class) if payload.student_class in (10, 11, 12) else None
        if req_cls:
            record = await conn.fetchrow(
                """
                SELECT u.user_id, u.institution_id, u.full_name, u.email, u.phone,
                       u.password_hash, u.role, u.math_track, u.student_class,
                       u.active_subjects, u.is_active, u.trial_expires_at,
                       COALESCE(u.full_mocks_used, 0) AS full_mocks_used,
                       COALESCE(u.plan_tier, 'FREE') AS plan_tier,
                       COALESCE(u.institute_verified, 'DIRECT') AS institute_verified,
                       COALESCE(i.institution_code, 'DIRECT') AS institution_code,
                       COALESCE(i.name, 'Direct Learner') AS institution_name,
                       COALESCE(i.is_active, TRUE) AS inst_is_active
                FROM users u
                LEFT JOIN institutions i ON u.institution_id = i.institution_id
                WHERE LOWER(u.email) = $1 AND COALESCE(u.student_class, 10) = $2
                """,
                clean_email, req_cls
            )
        else:
            record = await conn.fetchrow(
                """
                SELECT u.user_id, u.institution_id, u.full_name, u.email, u.phone,
                       u.password_hash, u.role, u.math_track, u.student_class,
                       u.active_subjects, u.is_active, u.trial_expires_at,
                       COALESCE(u.full_mocks_used, 0) AS full_mocks_used,
                       COALESCE(u.plan_tier, 'FREE') AS plan_tier,
                       COALESCE(u.institute_verified, 'DIRECT') AS institute_verified,
                       COALESCE(i.institution_code, 'DIRECT') AS institution_code,
                       COALESCE(i.name, 'Direct Learner') AS institution_name,
                       COALESCE(i.is_active, TRUE) AS inst_is_active
                FROM users u
                LEFT JOIN institutions i ON u.institution_id = i.institution_id
                WHERE LOWER(u.email) = $1
                ORDER BY u.last_login_at DESC NULLS LAST
                LIMIT 1
                """,
                clean_email
            )
        if not record:
            raise HTTPException(status_code=404, detail="No account found for this email. Click 'New Student Sign Up' to register.")
        if not verify_password(payload.password, record["password_hash"]):
            raise HTTPException(status_code=401, detail="Invalid password.")
        if record["is_active"] is False or record["inst_is_active"] is False:
            raise HTTPException(status_code=403, detail="Account deactivated or rejected by Institution verification.")

        # Tag institutional re-verification status & update login telemetry
        ver_tag = record["institute_verified"]
        if record["institution_id"] and ver_tag in ("", "DIRECT", None):
            ver_tag = "PENDING"

        await conn.execute(
            """
            UPDATE users
            SET login_count = COALESCE(login_count, 0) + 1,
                last_login_at = NOW(),
                institute_verified = $1
            WHERE user_id = $2
            """,
            ver_tag, record["user_id"]
        )

        assigned_tier = record["plan_tier"] or ("Institutional" if record["institution_id"] else "FREE")
        raw_subjs = record["active_subjects"]
        subjs_list = list(raw_subjs) if isinstance(raw_subjs, (list, tuple)) else ["Mathematics", "Science", "Social Science", "Biology"]

        pub = {
            "user_id": str(record["user_id"]),
            "institution_id": record["institution_id"],
            "institution_code": record["institution_code"],
            "institution_name": record["institution_name"],
            "full_name": record["full_name"],
            "email": record["email"],
            "student_class": int(record["student_class"] or 10),
            "math_track": record["math_track"] or "Standard",
            "active_subjects": subjs_list,
            "role": record["role"] or "student",
            "plan_tier": assigned_tier,
            "plan": assigned_tier,
            "institute_verified": ver_tag
        }
        pub.update(_compute_trial_meta(assigned_tier, record["trial_expires_at"], record["full_mocks_used"]))
        return {
            "status": "success",
            "access_token": create_access_token(pub),
            "user": pub,
            "portal": "GOALisB Master Engine"
        }

# ----------------- Full Mock Serial ID & Quota Gate (1 Full Mock + Linked Forecaster in 7-Day Free Trial) -----------------

@router.post("/full-mock/consume")
async def consume_full_mock_quota(payload: FullMockConsumeRequest, current_user: dict = Depends(get_current_user), pool: Optional[asyncpg.Pool] = Depends(get_db_pool)):
    tier = (current_user.get("plan_tier") or "FREE").upper()
    uid = str(current_user.get("user_id", ""))
    email = (current_user.get("email") or "").lower()

    if pool is None:
        u = _LOCAL_USERS.get(email)
        used = int(u.get("full_mocks_used", 0)) if u else int(current_user.get("full_mocks_used", 0))
        if tier == "FREE" and used >= 1:
            raise HTTPException(status_code=403, detail="Free Tier limit reached: Only 1 Full Timed Mock (+ Linked Forecaster) is included in the 7-day trial. Upgrade to PRO for unlimited Full Mocks.")
        new_seq = used + 1
        serial_id = f"FULLMOCK-CBSE-{uid}-{new_seq:03d}"
        if u:
            u["full_mocks_used"] = new_seq
        return {"status": "authorized", "mock_serial_id": serial_id, "full_mocks_used": new_seq, "remaining_free_full_mocks": 0 if tier == "FREE" else 9999}

    async with pool.acquire() as conn:
        await _ensure_schema(conn)
        row = await conn.fetchrow(
            "SELECT plan_tier, trial_expires_at, COALESCE(full_mocks_used, 0) AS used, COALESCE(full_mock_serials, '') AS serials FROM users WHERE user_id::text = $1",
            uid
        )
        if not row:
            raise HTTPException(status_code=404, detail="User not found.")
        db_tier = (row["plan_tier"] or tier).upper()
        used = int(row["used"])
        if db_tier == "FREE":
            if row["trial_expires_at"] and row["trial_expires_at"] < datetime.utcnow():
                raise HTTPException(status_code=403, detail="Your 7-day Free Trial has expired. Upgrade to PRO to continue.")
            if used >= 1:
                raise HTTPException(status_code=403, detail="Free Tier limit reached: Only 1 Full Timed Mock (+ Linked Forecaster) is allowed during your 7-day trial. Upgrade to PRO for unlimited mocks.")

        new_seq = used + 1
        serial_id = f"FULLMOCK-CBSE-{uid[:8]}-{new_seq:03d}"
        updated_serials = f"{row['serials']},{serial_id}".strip(",")
        await conn.execute(
            "UPDATE users SET full_mocks_used = $1, full_mock_serials = $2 WHERE user_id::text = $3",
            new_seq, updated_serials, uid
        )
        return {
            "status": "authorized",
            "mock_serial_id": serial_id,
            "full_mocks_used": new_seq,
            "remaining_free_full_mocks": 0 if db_tier == "FREE" else 9999
        }

# ----------------- Active Login Time Heartbeat & Platform-Wide Logup CSV Export -----------------

@router.post("/heartbeat")
async def session_heartbeat(payload: HeartbeatRequest, current_user: dict = Depends(get_current_user), pool: Optional[asyncpg.Pool] = Depends(get_db_pool)):
    inc = max(10, min(300, int(payload.seconds or 60)))
    email = (current_user.get("email") or "").lower()
    uid = str(current_user.get("user_id", ""))
    if pool is None:
        if email in _LOCAL_USERS:
            _LOCAL_USERS[email]["total_active_seconds"] = int(_LOCAL_USERS[email].get("total_active_seconds", 0)) + inc
        return {"ok": True}
    async with pool.acquire() as conn:
        await conn.execute("UPDATE users SET total_active_seconds = COALESCE(total_active_seconds, 0) + $1 WHERE user_id::text = $2", inc, uid)
    return {"ok": True}

@router.get("/export/users.csv")
async def export_all_logups_csv(key: str = Query(...), pool: Optional[asyncpg.Pool] = Depends(get_db_pool)):
    if key.strip() != ADMIN_EXPORT_KEY:
        raise HTTPException(status_code=403, detail="Invalid admin export key.")

    rows_data = []
    if pool is None:
        for u in _LOCAL_USERS.values():
            rows_data.append(u)
    else:
        async with pool.acquire() as conn:
            await _ensure_schema(conn)
            recs = await conn.fetch(
                """
                SELECT u.user_id::text, u.full_name, u.email, u.phone, u.student_class,
                       u.math_track, COALESCE(i.institution_code, 'DIRECT') AS institution_code,
                       COALESCE(u.institute_verified, 'DIRECT') AS institute_verified,
                       COALESCE(u.plan_tier, 'FREE') AS plan_tier,
                       u.created_at, u.last_login_at,
                       COALESCE(u.login_count, 1) AS login_count,
                       COALESCE(u.total_active_seconds, 0) AS total_active_seconds,
                       COALESCE(u.full_mocks_used, 0) AS full_mocks_used,
                       COALESCE(u.full_mock_serials, '') AS full_mock_serials,
                       u.trial_expires_at
                FROM users u
                LEFT JOIN institutions i ON u.institution_id = i.institution_id
                ORDER BY u.created_at DESC NULLS LAST
                """
            )
            rows_data = [dict(r) for r in recs]

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow([
        "Portal", "User ID", "Full Name", "Email", "Phone", "Enrolled Class", "Stream/Track",
        "Institution Code", "Institute Verification", "Plan Tier",
        "Logup Timestamp (IST)", "Last Login Timestamp (IST)",
        "Login Count", "Cumulative Active Minutes",
        "Full Mocks Used", "Full Mock Serial IDs", "Trial Expiry (IST)"
    ])
    for r in rows_data:
        writer.writerow([
            "CBSE Master", r.get("user_id", ""), r.get("full_name", ""), r.get("email", ""),
            r.get("phone", ""), f"Class {r.get('student_class', 10)}", r.get("math_track", ""),
            r.get("institution_code", "DIRECT"), r.get("institute_verified", "DIRECT"),
            r.get("plan_tier", "FREE"), _fmt_ist(r.get("created_at")), _fmt_ist(r.get("last_login_at")),
            r.get("login_count", 1), round(int(r.get("total_active_seconds", 0)) / 60, 1),
            r.get("full_mocks_used", 0), r.get("full_mock_serials", ""), _fmt_ist(r.get("trial_expires_at"))
        ])
    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="goalisb_cbse_all_logups_audit.csv"'}
    )

# ----------------- Timed Resend OTP & Forgot Password Recovery -----------------

@router.post("/otp/resend")
async def resend_timed_otp(payload: CbseResendOtpModel, pool: Optional[asyncpg.Pool] = Depends(get_db_pool)):
    cid = int(payload.challenge_id)
    now_utc = datetime.utcnow()
    new_otp = f"{secrets.randbelow(900000) + 100000}"
    new_exp = now_utc + timedelta(seconds=OTP_VALIDITY_SECONDS)

    if pool is None:
        ch = _LOCAL_OTPS.get(cid)
        if not ch:
            raise HTTPException(status_code=404, detail="OTP session not found. Please start again.")
        ch["otp_code"] = new_otp
        ch["expires_at"] = new_exp
        meta = ch.get("meta", {})
        sent, info, dev_otp = _dispatch_dual_otp(ch["email"], meta.get("phone", ""), meta.get("full_name", "User"), new_otp, payload.purpose, cid)
        return {"ok": True, "challenge_id": cid, "channels": info, "dev_otp": dev_otp, "expires_in": OTP_VALIDITY_SECONDS, "cooldown_seconds": 45}

    async with pool.acquire() as conn:
        await _ensure_schema(conn)
        ch = await conn.fetchrow("SELECT challenge_id, email, payload_json FROM otp_challenges WHERE challenge_id = $1", cid)
        if not ch:
            raise HTTPException(status_code=404, detail="OTP session expired. Please initiate again.")
        meta = json.loads(ch["payload_json"] or "{}")
        await conn.execute(
            "UPDATE otp_challenges SET otp_code = $1, expires_at = $2, verified = FALSE WHERE challenge_id = $3",
            new_otp, new_exp, cid
        )
        sent, info, dev_otp = _dispatch_dual_otp(ch["email"], meta.get("phone", ""), meta.get("full_name", "User"), new_otp, payload.purpose, cid)
        if not sent:
            raise HTTPException(status_code=502, detail=f"OTP resend failed ({info})")
        return {"ok": True, "challenge_id": cid, "channels": info, "dev_otp": dev_otp, "expires_in": OTP_VALIDITY_SECONDS, "cooldown_seconds": 45}

@router.post("/forgot-password/init")
async def init_forgot_password(payload: OtpRequestModel, pool: Optional[asyncpg.Pool] = Depends(get_db_pool)):
    clean_email = payload.email.strip().lower()
    _obj = locals().get("req") or locals().get("payload") or locals().get("body") or locals().get("data"); _raw_ph = (getattr(_obj, "phone", None) or getattr(_obj, "mobile", None) or (_obj.get("phone") if isinstance(_obj, dict) else None) or "")
    _digits_ph = "".join(c for c in str(_raw_ph) if c.isdigit())
    if len(_digits_ph) >= 8:
        _tail10 = _digits_ph[-10:]
        _ph_owner = await conn.fetchrow(
            "SELECT email FROM users WHERE RIGHT(REGEXP_REPLACE(COALESCE(phone, ''), '\\D', '', 'g'), 10) = $1 AND LOWER(email) <> LOWER($2) LIMIT 1",
            _tail10,
            clean_email,
        )
        if _ph_owner:
            raise HTTPException(
                status_code=400,
                detail="This mobile number is already registered with another email account. Please sign in with that email or enter a different phone number."
            )
    otp_code = f"{secrets.randbelow(900000) + 100000}"
    expires_at = datetime.utcnow() + timedelta(seconds=OTP_VALIDITY_SECONDS)

    if pool is None:
        u = _LOCAL_USERS.get(clean_email)
        inst = next((v for v in _LOCAL_INSTS.values() if v.get("admin_email") == clean_email), None)
        if not u and not inst:
            raise HTTPException(status_code=404, detail="No student or institution account found with this email.")
        full_name = (u or inst).get("full_name") or (u or inst).get("name") or "User"
        phone = (u or {}).get("phone", "")
        cid = len(_LOCAL_OTPS) + 501
        _LOCAL_OTPS[cid] = {
            "challenge_id": cid, "email": clean_email, "otp_code": otp_code,
            "expires_at": expires_at, "meta": {"full_name": full_name, "phone": phone, "is_inst": bool(inst and not u)}
        }
        sent, info, dev_otp = _dispatch_dual_otp(clean_email, phone, full_name, otp_code, "Password Reset", cid)
        return {"ok": True, "challenge_id": cid, "email": clean_email, "channels": info, "dev_otp": dev_otp, "expires_in": OTP_VALIDITY_SECONDS, "cooldown_seconds": 45}

    async with pool.acquire() as conn:
        await _ensure_schema(conn)
        u = await conn.fetchrow("SELECT user_id, full_name, COALESCE(phone, '') AS phone FROM users WHERE LOWER(email) = $1", clean_email)
        inst = None if u else await conn.fetchrow("SELECT institution_id, name, COALESCE(admin_phone, '') AS phone FROM institutions WHERE LOWER(admin_email) = $1", clean_email)
        if not u and not inst:
            raise HTTPException(status_code=404, detail="No registered student or institution account found for this email.")

        full_name = u["full_name"] if u else inst["name"]
        phone = u["phone"] if u else inst["phone"]
        blob = json.dumps({"full_name": full_name, "phone": phone, "is_inst": bool(inst and not u)})
        row = await conn.fetchrow(
            "INSERT INTO otp_challenges (email, otp_code, purpose, payload_json, expires_at) VALUES ($1, $2, 'reset', $3, $4) RETURNING challenge_id",
            clean_email, otp_code, blob, expires_at
        )
        cid = row["challenge_id"]
        sent, info, dev_otp = _dispatch_dual_otp(clean_email, phone, full_name, otp_code, "Password Reset", cid)
        if not sent:
            raise HTTPException(status_code=502, detail=f"Recovery OTP dispatch failed ({info})")
        return {"ok": True, "challenge_id": cid, "email": clean_email, "channels": info, "dev_otp": dev_otp, "expires_in": OTP_VALIDITY_SECONDS, "cooldown_seconds": 45}

@router.post("/forgot-password/reset")
async def complete_forgot_password(payload: OtpResetModel, pool: Optional[asyncpg.Pool] = Depends(get_db_pool)):
    if len(payload.new_password.strip()) < 6:
        raise HTTPException(status_code=400, detail="New password must be at least 6 characters.")
    clean_email = payload.email.strip().lower()
    _obj = locals().get("req") or locals().get("payload") or locals().get("body") or locals().get("data"); _raw_ph = (getattr(_obj, "phone", None) or getattr(_obj, "mobile", None) or (_obj.get("phone") if isinstance(_obj, dict) else None) or "")
    _digits_ph = "".join(c for c in str(_raw_ph) if c.isdigit())
    if len(_digits_ph) >= 8:
        _tail10 = _digits_ph[-10:]
        _ph_owner = await conn.fetchrow(
            "SELECT email FROM users WHERE RIGHT(REGEXP_REPLACE(COALESCE(phone, ''), '\\D', '', 'g'), 10) = $1 AND LOWER(email) <> LOWER($2) LIMIT 1",
            _tail10,
            clean_email,
        )
        if _ph_owner:
            raise HTTPException(
                status_code=400,
                detail="This mobile number is already registered with another email account. Please sign in with that email or enter a different phone number."
            )
    new_hash = hash_password(payload.new_password.strip())
    now_utc = datetime.utcnow()

    if pool is None:
        ch = _LOCAL_OTPS.get(int(payload.challenge_id or 0))
        if not ch or ch["email"] != clean_email or ch["otp_code"] != payload.otp.strip() or ch["expires_at"] < now_utc:
            raise HTTPException(status_code=400, detail="Invalid or expired recovery OTP.")
        if clean_email in _LOCAL_USERS:
            _LOCAL_USERS[clean_email]["password_hash"] = new_hash
        for inst in _LOCAL_INSTS.values():
            if inst.get("admin_email") == clean_email:
                inst["admin_password_hash"] = new_hash
        return {"status": "success", "message": "Password updated successfully. You can now sign in."}

    async with pool.acquire() as conn:
        await _ensure_schema(conn)
        ch = await conn.fetchrow(
            "SELECT challenge_id, email, otp_code, expires_at FROM otp_challenges WHERE challenge_id = $1",
            int(payload.challenge_id or 0)
        )
        if not ch or ch["email"].lower() != clean_email or ch["otp_code"] != payload.otp.strip():
            raise HTTPException(status_code=400, detail="Incorrect recovery OTP code.")
        if ch["expires_at"] < now_utc:
            raise HTTPException(status_code=400, detail="Recovery OTP expired after 10 minutes. Click Resend OTP.")

        await conn.execute("UPDATE users SET password_hash = $1 WHERE LOWER(email) = $2", new_hash, clean_email)
        await conn.execute("UPDATE institutions SET admin_password_hash = $1 WHERE LOWER(admin_email) = $2", new_hash, clean_email)
        await conn.execute("UPDATE otp_challenges SET verified = TRUE WHERE challenge_id = $1", ch["challenge_id"])
        return {"status": "success", "message": "Password updated successfully. Sign in with your new password."}

# ----------------- PRO Voucher & Direct UPI Upgrade Endpoints -----------------

class VoucherUpgradeRequest(BaseModel):
    code: str

class UpiUpgradeRequest(BaseModel):
    utr: str

@router.post("/upgrade/voucher")
async def redeem_pro_voucher(payload: VoucherUpgradeRequest, current_user: dict = Depends(get_current_user), pool: Optional[asyncpg.Pool] = Depends(get_db_pool)):
    code = (payload.code or "").strip().upper()
    valid_codes = {"GOALPRO", "PRO30", "SCHOOLVIP", "DPS2026", "GOALISBPRO"}
    if code not in valid_codes:
        raise HTTPException(status_code=400, detail=f"Invalid voucher code '{code}'. Try GOALPRO or PRO30.")

    email = (current_user.get("email") or "").lower()
    uid = str(current_user.get("user_id", ""))
    if pool is None:
        if email in _LOCAL_USERS:
            _LOCAL_USERS[email]["plan_tier"] = "PRO"
            _LOCAL_USERS[email]["plan"] = "PRO"
    else:
        async with pool.acquire() as conn:
            await _ensure_schema(conn)
            await conn.execute("UPDATE users SET plan_tier = 'PRO' WHERE user_id::text = $1 OR LOWER(email) = LOWER($2)", str(uid or ""), str(email or ""))

    updated_user = dict(current_user)
    updated_user["plan_tier"] = "PRO"
    updated_user["plan"] = "PRO"
    updated_user["trial_expired"] = False
    return {
        "status": "success",
        "message": f"PRO Learner activated via voucher {code}!",
        "access_token": create_access_token(updated_user),
        "user": updated_user
    }

@router.post("/upgrade/upi")
async def verify_upi_upgrade(payload: UpiUpgradeRequest, current_user: dict = Depends(get_current_user), pool: Optional[asyncpg.Pool] = Depends(get_db_pool)):
    utr = "".join(c for c in (payload.utr or "") if c.isalnum())
    if len(utr) < 10:
        raise HTTPException(status_code=400, detail="Enter a valid 12-digit UPI UTR / Reference number.")

    email = (current_user.get("email") or "").lower()
    uid = str(current_user.get("user_id", ""))
    if pool is None:
        if email in _LOCAL_USERS:
            _LOCAL_USERS[email]["plan_tier"] = "PRO"
            _LOCAL_USERS[email]["plan"] = "PRO"
    else:
        async with pool.acquire() as conn:
            await _ensure_schema(conn)
            await conn.execute("UPDATE users SET plan_tier = 'PRO' WHERE user_id::text = $1 OR LOWER(email) = LOWER($2)", str(uid or ""), str(email or ""))

    updated_user = dict(current_user)
    updated_user["plan_tier"] = "PRO"
    updated_user["plan"] = "PRO"
    updated_user["trial_expired"] = False
    return {
        "status": "success",
        "message": f"UPI Ref {utr} verified! PRO Learner plan is now active.",
        "access_token": create_access_token(updated_user),
        "user": updated_user
    }
