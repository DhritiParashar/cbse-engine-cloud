# GOALISB_UNIFIED_AUTH_BILLING_ROUTER (SHARED WITH GRE, CAT, GMAT, IPM, JEE, NEET)
import os, pathlib, json, hmac, hashlib, secrets, random
from datetime import datetime, timezone, timedelta
from typing import Optional
from fastapi import APIRouter, Request
from pydantic import BaseModel
from sqlalchemy import create_engine, Column, Integer, String, Text, Boolean, Float, DateTime, ForeignKey, text
from sqlalchemy.orm import declarative_base, sessionmaker

_ef = pathlib.Path(__file__).resolve().parents[1] / ".env"
if _ef.exists():
    for _ln in _ef.read_text(encoding="utf-8", errors="ignore").splitlines():
        if "=" in _ln and not _ln.strip().startswith("#"):
            _k, _v = _ln.split("=", 1)
            os.environ.setdefault(_k.strip(), _v.strip().strip('"').strip("'"))

RAW_DB_URL = (os.environ.get("DATABASE_URL") or "").strip().replace("postgres://", "postgresql://", 1)
if RAW_DB_URL.startswith("postgresql://"):
    RAW_DB_URL = RAW_DB_URL.replace("postgresql://", "postgresql+psycopg2://", 1)
if not RAW_DB_URL:
    raise RuntimeError("DATABASE_URL missing for unified_auth_billing")

engine = create_engine(RAW_DB_URL, pool_pre_ping=True)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()

class UserAccount(Base):
    __tablename__ = "ipm_users"
    id = Column(Integer, primary_key=True, index=True)
    full_name = Column(String(120), nullable=False)
    email = Column(String(180), unique=True, index=True, nullable=False)
    password_hash = Column(String(256), nullable=False)
    target_track = Column(String(80), default="CBSE_CLASS_10")
    category = Column(String(20), default="General")
    class10_pct = Column(Float, default=90.0)
    class12_pct = Column(Float, default=90.0)
    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc))

class UserSession(Base):
    __tablename__ = "ipm_user_sessions"
    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("ipm_users.id"), index=True, nullable=False)
    token = Column(String(128), unique=True, index=True, nullable=False)
    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc))

def hash_password(raw_password: str) -> str:
    salt = secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", raw_password.encode("utf-8"), salt.encode("utf-8"), 120_000)
    return f"{salt}${dk.hex()}"

def verify_password(raw_password: str, stored_hash: str) -> bool:
    try:
        salt, hex_dk = stored_hash.split("$", 1)
        dk = hashlib.pbkdf2_hmac("sha256", raw_password.encode("utf-8"), salt.encode("utf-8"), 120_000)
        return hmac.compare_digest(dk.hex(), hex_dk)
    except Exception:
        return False

def register_user(full_name: str, email: str, password: str, target_track: str = "CBSE_CLASS_10", category: str = "General", class10_pct: float = 90.0, class12_pct: float = 90.0) -> dict:
    db = SessionLocal()
    try:
        clean_email = email.strip().lower()
        if db.query(UserAccount).filter(UserAccount.email == clean_email).first():
            return {"ok": False, "error": "Email already registered. Please log in."}
        user = UserAccount(
            full_name=full_name.strip(), email=clean_email, password_hash=hash_password(password),
            target_track=target_track, category=category, class10_pct=class10_pct, class12_pct=class12_pct
        )
        db.add(user)
        db.commit()
        db.refresh(user)
        token = secrets.token_urlsafe(32)
        db.add(UserSession(user_id=user.id, token=token))
        db.commit()
        return {"ok": True, "token": token, "user": {"id": user.id, "full_name": user.full_name, "email": user.email, "plan_tier": "FREE"}}
    finally:
        db.close()

# ==============================================================================
# 4. 2-STEP EMAIL & PHONE OTP VERIFICATION + PRO LEARNER SUBSCRIPTION TABLES
# ==============================================================================
import smtplib
from email.message import EmailMessage
from sqlalchemy import text

class OtpChallenge(Base):
    __tablename__ = "ipm_otp_challenges"
    id = Column(Integer, primary_key=True, index=True)
    email = Column(String(180), index=True, nullable=False)
    phone = Column(String(30), default="")
    full_name = Column(String(120), default="")
    password_hash = Column(String(256), default="")
    class10_pct = Column(Float, default=90.0)
    class12_pct = Column(Float, default=90.0)
    email_otp = Column(String(10), nullable=False)
    phone_otp = Column(String(10), nullable=False)
    verified = Column(Boolean, default=False)
    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc))

class PaymentRecord(Base):
    __tablename__ = "ipm_payments"
    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("ipm_users.id"), index=True, nullable=False)
    order_ref = Column(String(100), unique=True, index=True)
    plan_name = Column(String(60), default="PRO_LEARNER_ANNUAL")
    amount_inr = Column(Integer, default=1999)
    payment_method = Column(String(40), default="UPI / Card")
    status = Column(String(30), default="PAID")
    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc))

Base.metadata.create_all(bind=engine)

# Safely migrate existing ipm_users table in Neon PostgreSQL to add phone, plan_tier & verified flags
with engine.begin() as conn:
    for ddl in [
        "ALTER TABLE ipm_users ADD COLUMN IF NOT EXISTS phone VARCHAR(30) DEFAULT ''",
        "ALTER TABLE ipm_users ADD COLUMN IF NOT EXISTS plan_tier VARCHAR(20) DEFAULT 'FREE'",
        "ALTER TABLE ipm_users ADD COLUMN IF NOT EXISTS is_verified BOOLEAN DEFAULT TRUE"
    ]:
        try:
            conn.execute(text(ddl))
        except Exception:
            pass

def _send_email_otp_if_configured(to_email: str, email_otp: str, phone_otp: str):
    host = os.environ.get("SMTP_HOST", "").strip()
    user = os.environ.get("SMTP_USER", "").strip()
    pwd = os.environ.get("SMTP_PASS", "").strip()
    if not (host and user and pwd):
        return False
    try:
        msg = EmailMessage()
        msg["Subject"] = f"GOALisB IIM Master Engine — 2-Step Verification OTP: {email_otp}"
        msg["From"] = user
        msg["To"] = to_email
        msg.set_content(f"Your GOALisB 2-Step Verification Codes:\nEmail OTP: {email_otp}\nPhone OTP: {phone_otp}\nValid for 15 minutes.")
        with smtplib.SMTP_SSL(host, int(os.environ.get("SMTP_PORT", "465")), timeout=10) as s:
            s.login(user, pwd)
            s.send_message(msg)
        return True
    except Exception:
        return False

def get_user_by_token(token: str) -> dict:
    if not token:
        return None
    _db = SessionLocal()
    try:
        _s = _db.query(UserSession).filter(UserSession.token == token).first()
        return _enforce_expiry_and_build_profile(_db, _s.user_id) if _s else None
    finally:
        _db.close()

def _legacy_get_user_by_token(token: str) -> dict:
    if not token:
        return None
    db = SessionLocal()
    try:
        sess = db.query(UserSession).filter(UserSession.token == token).first()
        if not sess:
            return None
        row = db.execute(
            text("SELECT id, full_name, email, COALESCE(phone,''), class10_pct, class12_pct, COALESCE(plan_tier,'FREE') FROM ipm_users WHERE id = :uid"),
            {"uid": sess.user_id}
        ).fetchone()
        if not row:
            return None
        return {
            "id": row[0], "full_name": row[1], "email": row[2], "phone": row[3],
            "class10_pct": row[4], "class12_pct": row[5], "plan_tier": row[6]
        }
    finally:
        db.close()

def upgrade_user_to_pro(token: str, payment_method: str = "UPI / Card", amount_inr: int = 1999) -> dict:
    db = SessionLocal()
    try:
        sess = db.query(UserSession).filter(UserSession.token == token).first()
        if not sess:
            return {"ok": False, "error": "Please register or log in first before upgrading to Pro Learner."}
        order_ref = f"PRO_{int(datetime.now(timezone.utc).timestamp())}_{secrets.token_hex(3).upper()}"
        db.execute(text("UPDATE ipm_users SET plan_tier = 'PRO' WHERE id = :uid"), {"uid": sess.user_id})
        db.add(PaymentRecord(user_id=sess.user_id, order_ref=order_ref, amount_inr=amount_inr, payment_method=payment_method, status="PAID"))
        db.commit()
        u = get_user_by_token(token)
        return {"ok": True, "order_ref": order_ref, "user": u}
    finally:
        db.close()

# ==============================================================================
# 5. FORGOT PASSWORD (2-STEP OTP RECOVERY) HELPERS
# ==============================================================================

def complete_password_reset(challenge_id: int, reset_otp: str, new_password: str) -> dict:
    db = SessionLocal()
    try:
        if len(new_password) < 4:
            return {"ok": False, "error": "New password must be at least 4 characters."}
        ch = db.query(OtpChallenge).filter(OtpChallenge.id == challenge_id).first()
        if not ch or ch.email_otp != reset_otp.strip():
            return {"ok": False, "error": "Invalid recovery OTP. Please check the 6-digit code."}
        user = db.query(UserAccount).filter(UserAccount.email == ch.email).first()
        if not user:
            return {"ok": False, "error": "User record not found."}
        user.password_hash = hash_password(new_password)
        ch.verified = True
        db.commit()
        return {"ok": True, "email": user.email}
    finally:
        db.close()

# ==============================================================================
# 6. TIME-BOUND BETA APPROVAL VOUCHER SYSTEM
# ==============================================================================
from datetime import timedelta

class BetaVoucher(Base):
    __tablename__ = "ipm_beta_vouchers"
    id = Column(Integer, primary_key=True, index=True)
    code = Column(String(60), unique=True, index=True, nullable=False)
    label = Column(String(120), default="Beta Tester Pro Access")
    valid_days = Column(Integer, default=14)
    max_uses = Column(Integer, default=50)
    used_count = Column(Integer, default=0)
    is_active = Column(Boolean, default=True)
    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc))

Base.metadata.create_all(bind=engine)

with engine.begin() as conn:
    for ddl in [
        "ALTER TABLE ipm_users ADD COLUMN IF NOT EXISTS pro_expires_at TIMESTAMP NULL",
        "ALTER TABLE ipm_users ADD COLUMN IF NOT EXISTS voucher_code VARCHAR(60) DEFAULT ''"
    ]:
        try:
            conn.execute(text(ddl))
        except Exception:
            pass

def seed_default_beta_vouchers():
    db = SessionLocal()
    try:
        defaults = [
            ("BETA-7DAY-PASS", "7-Day Beta Testing Sprint Voucher", 7, 100),
            ("BETA-30DAY-VIP", "30-Day Full Season Beta Tester Pass", 30, 50)
        ]
        for code, label, days, max_u in defaults:
            if not db.query(BetaVoucher).filter(BetaVoucher.code == code).first():
                db.add(BetaVoucher(code=code, label=label, valid_days=days, max_uses=max_u, used_count=0, is_active=True))
        db.commit()
    finally:
        db.close()

seed_default_beta_vouchers()

def _enforce_expiry_and_build_profile(db, user_id: int) -> dict:
    row = db.execute(
        text("SELECT id, full_name, email, COALESCE(phone,''), class10_pct, class12_pct, COALESCE(plan_tier,'FREE'), pro_expires_at, COALESCE(voucher_code,'') FROM ipm_users WHERE id = :uid"),
        {"uid": user_id}
    ).fetchone()
    if not row:
        return None
    plan_tier = row[6]
    exp_dt = row[7]
    v_code = row[8]
    now_utc = datetime.now(timezone.utc).replace(tzinfo=None)

    if plan_tier == "PRO" and exp_dt is not None:
        exp_naive = exp_dt.replace(tzinfo=None) if getattr(exp_dt, "tzinfo", None) else exp_dt
        if exp_naive <= now_utc:
            db.execute(text("UPDATE ipm_users SET plan_tier = 'FREE' WHERE id = :uid"), {"uid": user_id})
            db.commit()
            plan_tier = "FREE"

    return {
        "id": row[0],
        "full_name": row[1],
        "email": row[2],
        "phone": row[3],
        "class10_pct": row[4],
        "class12_pct": row[5],
        "plan_tier": plan_tier,
        "pro_expires_at": exp_dt.isoformat() + "Z" if exp_dt else None,
        "voucher_code": v_code
    }

def redeem_beta_voucher(token: str, raw_code: str) -> dict:
    db = SessionLocal()
    try:
        sess = db.query(UserSession).filter(UserSession.token == token).first()
        if not sess:
            return {"ok": False, "error": "Please register or log in first before redeeming a Beta Voucher."}
        clean_code = raw_code.strip().upper()
        v = db.query(BetaVoucher).filter(BetaVoucher.code == clean_code, BetaVoucher.is_active == True).first()
        if not v:
            return {"ok": False, "error": "Invalid or inactive Beta Approval Voucher code."}
        if v.used_count >= v.max_uses:
            return {"ok": False, "error": "This Beta Voucher has reached its maximum tester limit."}

        expires_at = datetime.now(timezone.utc).replace(tzinfo=None) + timedelta(days=v.valid_days)
        v.used_count += 1
        db.execute(
            text("UPDATE ipm_users SET plan_tier = 'PRO', pro_expires_at = :exp, voucher_code = :vc WHERE id = :uid"),
            {"exp": expires_at, "vc": v.code, "uid": sess.user_id}
        )
        db.add(PaymentRecord(
            user_id=sess.user_id,
            order_ref=f"BETA_{v.code}_{int(datetime.now(timezone.utc).timestamp())}",
            plan_name=f"BETA_VOUCHER_{v.valid_days}D",
            amount_inr=0,
            payment_method=f"Voucher: {v.code}",
            status="BETA_APPROVED"
        ))
        db.commit()
        profile = _enforce_expiry_and_build_profile(db, sess.user_id)
        return {"ok": True, "valid_days": v.valid_days, "label": v.label, "user": profile}
    finally:
        db.close()

def create_beta_voucher(code: str, label: str, valid_days: int = 14, max_uses: int = 50) -> dict:
    db = SessionLocal()
    try:
        clean_code = code.strip().upper()
        if db.query(BetaVoucher).filter(BetaVoucher.code == clean_code).first():
            return {"ok": False, "error": "Voucher code already exists."}
        v = BetaVoucher(code=clean_code, label=label, valid_days=valid_days, max_uses=max_uses, used_count=0, is_active=True)
        db.add(v)
        db.commit()
        return {"ok": True, "code": clean_code, "valid_days": valid_days, "max_uses": max_uses}
    finally:
        db.close()

with engine.begin() as conn:
    for ddl in [
        "ALTER TABLE ipm_questions ADD COLUMN IF NOT EXISTS source_tag VARCHAR(50) DEFAULT 'IPM_CORE'",
        "ALTER TABLE ipm_questions ADD COLUMN IF NOT EXISTS trap_note TEXT DEFAULT ''",
        "ALTER TABLE ipm_questions ADD COLUMN IF NOT EXISTS is_pyq BOOLEAN DEFAULT FALSE",
        "ALTER TABLE ipm_questions ADD COLUMN IF NOT EXISTS pyq_year VARCHAR(10) DEFAULT ''",
        "ALTER TABLE ipm_questions ADD COLUMN IF NOT EXISTS pyq_exam VARCHAR(80) DEFAULT ''"
    ]:
        try:
            conn.execute(text(ddl))
        except Exception:
            pass
seed_initial_databank()

#


# ==============================================================================
# EMAIL-ONLY HTTPS OTP DISPATCHER + SELF-CONTAINED LOGIN + RESEND OTP (ALL APPS)
# ==============================================================================
import urllib.request
import urllib.error
from sqlalchemy import func

def _build_safe_student_profile(db, user) -> dict:
    plan_tier = "FREE"
    phone_val = ""
    is_verified = True
    try:
        for ddl in [
            "ALTER TABLE ipm_users ADD COLUMN IF NOT EXISTS phone VARCHAR(30) DEFAULT ''",
            "ALTER TABLE ipm_users ADD COLUMN IF NOT EXISTS plan_tier VARCHAR(20) DEFAULT 'FREE'",
            "ALTER TABLE ipm_users ADD COLUMN IF NOT EXISTS is_verified BOOLEAN DEFAULT TRUE"
        ]:
            db.execute(text(ddl))
        db.commit()
        row = db.execute(
            text("SELECT COALESCE(plan_tier, 'FREE'), COALESCE(phone, ''), COALESCE(is_verified, TRUE) FROM ipm_users WHERE id = :uid"),
            {"uid": user.id}
        ).fetchone()
        if row:
            plan_tier = row[0] or "FREE"
            phone_val = row[1] or ""
            is_verified = bool(row[2])
    except Exception:
        db.rollback()
    return {
        "id": user.id,
        "full_name": getattr(user, "full_name", "GOALisB Student") or "GOALisB Student",
        "email": user.email,
        "phone": phone_val,
        "class10_pct": float(getattr(user, "class10_pct", 90.0) or 90.0),
        "class12_pct": float(getattr(user, "class12_pct", 90.0) or 90.0),
        "plan_tier": plan_tier,
        "is_verified": is_verified
    }

def login_user(email: str, password: str) -> dict:
    db = SessionLocal()
    try:
        clean_email = email.strip().lower()
        user = db.query(UserAccount).filter(func.lower(UserAccount.email) == clean_email).first()
        if not user or not verify_password(password, user.password_hash):
            return {"ok": False, "error": "Invalid email or password."}
        db.query(UserSession).filter(UserSession.user_id == user.id).delete()
        token = secrets.token_urlsafe(32)
        db.add(UserSession(user_id=user.id, token=token))
        db.commit()
        profile = _build_safe_student_profile(db, user)
        return {"ok": True, "token": token, "user": profile}
    except Exception as exc:
        db.rollback()
        return {"ok": False, "error": f"Login DB Error: {exc}"}
    finally:
        db.close()

# ==============================================================================
# TIME-BOXED OTP DISPATCHER (10-MIN SAME-OTP REUSE + REF ID + EXPIRY ENFORCEMENT)
# ==============================================================================
from datetime import datetime, timezone

OTP_VALIDITY_SECONDS = 600  # 10 minutes

def _dispatch_otp_email_https(to_email: str, full_name: str, otp_code: str, purpose: str = "Registration", ref_id: int = 0):
    brevo_key = os.environ.get("BREVO_API_KEY", "").strip()
    resend_key = os.environ.get("RESEND_API_KEY", "").strip()
    sender_email = os.environ.get("OTP_SENDER_EMAIL", "contact@goalisb.com").strip()
    sender_name = os.environ.get("OTP_SENDER_NAME", "GOALisB").strip()

    ref_tag = f" [Ref #{ref_id}]" if ref_id else ""
    subject = f"GOALisB Verification Code: {otp_code} ({purpose}){ref_tag}"
    html_body = (
        f'<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;">'
        f'<div style="display:flex;justify-content:space-between;align-items:center;">'
        f'<h2 style="color:#1e1b4b;margin:0;">GOALisB {purpose} Verification</h2>'
        f'<span style="font-size:11px;font-weight:700;color:#4f46e5;background:#eef2ff;padding:3px 8px;border-radius:6px;">Ref #{ref_id}</span></div>'
        f'<p style="color:#334155;font-size:14px;margin-top:14px;">Hi {full_name or "Aspirant"},</p>'
        f'<p style="color:#334155;font-size:14px;">Use the 6-digit verification code below to verify your email and activate your single-student session:</p>'
        f'<div style="background:#eef2ff;border:1px solid #c7d2fe;border-radius:10px;padding:16px;text-align:center;margin:18px 0;">'
        f'<span style="font-size:28px;font-weight:800;letter-spacing:6px;color:#3730a3;">{otp_code}</span></div>'
        f'<p style="color:#64748b;font-size:12px;">Valid for <strong>10 minutes</strong> (Session Ref #{ref_id}). Resending within 10 minutes sends this same code.</p></div>'
    )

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
            with urllib.request.urlopen(req, timeout=12) as resp:
                if 200 <= resp.status < 300:
                    return True, "Brevo"
        except urllib.error.HTTPError as he:
            err_body = he.read().decode("utf-8", errors="ignore")[:180]
            return False, f"Brevo HTTP {he.code}: {err_body}"
        except Exception as exc:
            return False, f"Brevo error: {exc}"

    if resend_key:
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
            with urllib.request.urlopen(req, timeout=12) as resp:
                if 200 <= resp.status < 300:
                    return True, "Resend"
        except Exception as exc:
            return False, f"Resend error: {exc}"

    return False, "Set BREVO_API_KEY and OTP_SENDER_EMAIL in Render Environment Variables."

def _otp_age_seconds(ch) -> float:
    created = getattr(ch, "created_at", None)
    if not created:
        return 0.0
    if created.tzinfo is None:
        return (datetime.utcnow() - created).total_seconds()
    return (datetime.now(timezone.utc) - created).total_seconds()

def initiate_registration_otp(full_name: str, email: str, phone: str, password: str, class10_pct: float, class12_pct: float) -> dict:
    db = SessionLocal()
    try:
        clean_email = email.strip().lower()
        clean_phone = "".join(ch for ch in phone.strip() if ch.isdigit() or ch == "+")
        if not clean_email or "@" not in clean_email:
            return {"ok": False, "error": "Please enter a valid email address."}
        if len(clean_phone) < 8:
            return {"ok": False, "error": "Please enter a valid mobile number (used to prevent duplicate accounts)."}
        if len(password) < 4:
            return {"ok": False, "error": "Password must be at least 4 characters."}

        existing_user = db.query(UserAccount).filter(func.lower(UserAccount.email) == clean_email).first()
        if existing_user:
            return {
                "ok": False,
                "already_registered": True,
                "email": clean_email,
                "error": "This email is already registered. Please log in with your existing password (or use Forgot Password)."
            }

        try:
            db.execute(text("ALTER TABLE ipm_users ADD COLUMN IF NOT EXISTS phone VARCHAR(30) DEFAULT ''"))
            db.commit()
            existing_phone = db.execute(text("SELECT id FROM ipm_users WHERE phone = :p AND phone <> ''"), {"p": clean_phone}).fetchone()
            if existing_phone:
                return {"ok": False, "error": "This mobile number is already linked to a registered student account. Please log in."}
        except Exception:
            db.rollback()

        # Reuse active unverified challenge within 10-minute window if same email submits again
        active_ch = (
            db.query(OtpChallenge)
            .filter(func.lower(OtpChallenge.email) == clean_email, OtpChallenge.verified == False)
            .order_by(OtpChallenge.id.desc())
            .first()
        )
        if active_ch and _otp_age_seconds(active_ch) < OTP_VALIDITY_SECONDS:
            active_ch.full_name = full_name.strip() or active_ch.full_name
            active_ch.phone = clean_phone
            active_ch.password_hash = hash_password(password)
            active_ch.class10_pct = float(class10_pct)
            active_ch.class12_pct = float(class12_pct)
            db.commit()
            ch = active_ch
            reused = True
        else:
            e_otp = f"{secrets.randbelow(900000) + 100000}"
            ch = OtpChallenge(
                email=clean_email,
                phone=clean_phone,
                full_name=full_name.strip() or "GOALisB Student",
                password_hash=hash_password(password),
                class10_pct=float(class10_pct),
                class12_pct=float(class12_pct),
                email_otp=e_otp,
                phone_otp="EMAIL_ONLY"
            )
            db.add(ch)
            db.commit()
            db.refresh(ch)
            reused = False

        sent, provider_info = _dispatch_otp_email_https(clean_email, ch.full_name, ch.email_otp, "Account Registration", ch.id)
        if not sent:
            return {"ok": False, "error": f"Email OTP dispatch failed ({provider_info})"}

        remaining = max(60, int(OTP_VALIDITY_SECONDS - _otp_age_seconds(ch)))
        return {
            "ok": True,
            "challenge_id": ch.id,
            "ref_id": ch.id,
            "expires_in": remaining,
            "reused_same_otp": reused,
            "email": clean_email,
            "phone": clean_phone,
            "email_only": True
        }
    except Exception as exc:
        db.rollback()
        return {"ok": False, "error": f"OTP Init Error: {exc}"}
    finally:
        db.close()

def resend_otp_challenge(challenge_id: int, purpose: str = "Account Registration") -> dict:
    db = SessionLocal()
    try:
        ch = db.query(OtpChallenge).filter(OtpChallenge.id == int(challenge_id)).first()
        if not ch:
            return {"ok": False, "error": "OTP session not found. Please submit Step 1 again."}

        age = _otp_age_seconds(ch)
        if age < OTP_VALIDITY_SECONDS:
            # Within 10-minute window: re-send the EXACT SAME OTP so delayed first emails still work
            reused = True
        else:
            # Window expired (>10 mins): rotate to a fresh OTP & reset timestamp
            ch.email_otp = f"{secrets.randbelow(900000) + 100000}"
            if hasattr(ch, "created_at"):
                ch.created_at = datetime.utcnow()
            db.commit()
            reused = False

        sent, provider_info = _dispatch_otp_email_https(ch.email, ch.full_name, ch.email_otp, purpose, ch.id)
        if not sent:
            return {"ok": False, "error": f"Resend failed ({provider_info})"}

        remaining = max(60, int(OTP_VALIDITY_SECONDS - _otp_age_seconds(ch)))
        return {
            "ok": True,
            "challenge_id": ch.id,
            "ref_id": ch.id,
            "reused_same_otp": reused,
            "expires_in": remaining,
            "email": ch.email
        }
    except Exception as exc:
        db.rollback()
        return {"ok": False, "error": f"Resend OTP Error: {exc}"}
    finally:
        db.close()

def verify_registration_otp(challenge_id: int, email_otp: str, phone_otp: str = "EMAIL_ONLY") -> dict:
    db = SessionLocal()
    try:
        ch = db.query(OtpChallenge).filter(OtpChallenge.id == int(challenge_id)).first()
        if not ch:
            return {"ok": False, "error": "OTP session expired. Please register again."}
        if _otp_age_seconds(ch) > OTP_VALIDITY_SECONDS:
            return {"ok": False, "error": f"OTP (Ref #{ch.id}) expired after 10 minutes. Click 'Resend Email OTP' for a fresh code."}
        if ch.email_otp != email_otp.strip():
            return {"ok": False, "error": f"Incorrect Email OTP for Ref #{ch.id}. Check the 6-digit code sent to your inbox."}

        if db.query(UserAccount).filter(func.lower(UserAccount.email) == ch.email.lower()).first():
            return {
                "ok": False,
                "already_registered": True,
                "email": ch.email,
                "error": "This email is already registered. Please log in."
            }

        ch.verified = True
        user = UserAccount(
            full_name=ch.full_name,
            email=ch.email.lower(),
            password_hash=ch.password_hash,
            class10_pct=ch.class10_pct,
            class12_pct=ch.class12_pct
        )
        db.add(user)
        db.commit()
        db.refresh(user)

        try:
            db.execute(
                text("UPDATE ipm_users SET phone = :p, plan_tier = 'FREE', is_verified = TRUE WHERE id = :uid"),
                {"p": ch.phone, "uid": user.id}
            )
            db.commit()
        except Exception:
            db.rollback()

        db.query(UserSession).filter(UserSession.user_id == user.id).delete()
        token = secrets.token_urlsafe(32)
        db.add(UserSession(user_id=user.id, token=token))
        db.commit()
        profile = _build_safe_student_profile(db, user)
        profile["phone"] = ch.phone
        return {"ok": True, "token": token, "user": profile}
    except Exception as exc:
        db.rollback()
        return {"ok": False, "error": f"Registration error: {exc}"}
    finally:
        db.close()

def initiate_password_reset_otp(email: str) -> dict:
    db = SessionLocal()
    try:
        clean_email = email.strip().lower()
        user = db.query(UserAccount).filter(func.lower(UserAccount.email) == clean_email).first()
        if not user:
            return {"ok": False, "error": "No account found with this email."}

        active_ch = (
            db.query(OtpChallenge)
            .filter(func.lower(OtpChallenge.email) == clean_email, OtpChallenge.phone == "Registered", OtpChallenge.verified == False)
            .order_by(OtpChallenge.id.desc())
            .first()
        )
        if active_ch and _otp_age_seconds(active_ch) < OTP_VALIDITY_SECONDS:
            ch = active_ch
            reused = True
        else:
            e_otp = f"{secrets.randbelow(900000) + 100000}"
            ch = OtpChallenge(
                email=clean_email,
                phone="Registered",
                full_name=user.full_name,
                email_otp=e_otp,
                phone_otp="EMAIL_ONLY"
            )
            db.add(ch)
            db.commit()
            db.refresh(ch)
            reused = False

        sent, provider_info = _dispatch_otp_email_https(clean_email, user.full_name, ch.email_otp, "Password Reset", ch.id)
        if not sent:
            return {"ok": False, "error": f"Recovery email failed ({provider_info})"}
        remaining = max(60, int(OTP_VALIDITY_SECONDS - _otp_age_seconds(ch)))
        return {"ok": True, "challenge_id": ch.id, "ref_id": ch.id, "reused_same_otp": reused, "expires_in": remaining, "email": clean_email}
    except Exception as exc:
        db.rollback()
        return {"ok": False, "error": f"Reset OTP Error: {exc}"}
    finally:
        db.close()


unified_auth_billing_router = APIRouter()

class RegisterReq(BaseModel):
    full_name: str
    email: str
    password: str
    target_track: str = "CBSE_CLASS_10"
    category: str = "General"
    class10_pct: float = 90.0
    class12_pct: float = 90.0

class LoginReq(BaseModel):
    email: str
    password: str

class OtpInitReq(BaseModel):
    full_name: str
    email: str
    phone: str
    password: str
    class10_pct: float = 90.0
    class12_pct: float = 90.0

class OtpVerifyReq(BaseModel):
    challenge_id: str
    email_otp: str
    phone_otp: Optional[str] = "EMAIL_ONLY"

class ForgotInitReq(BaseModel):
    email: str

class ForgotConfirmReq(BaseModel):
    challenge_id: int
    reset_otp: str
    new_password: str

class RedeemVoucherReq(BaseModel):
    token: str
    code: str

class UpgradeProReq(BaseModel):
    token: str
    payment_method: str = "UPI"
    amount_inr: float = 0.0

@unified_auth_billing_router.post("/api/auth/register")
def api_register(req: RegisterReq):
    return register_user(req.full_name, req.email, req.password, req.target_track, req.category, req.class10_pct, req.class12_pct)

@unified_auth_billing_router.post("/api/auth/login")
def api_login(req: LoginReq):
    return login_user(req.email, req.password)

@unified_auth_billing_router.post("/api/auth/register-otp/init")
def api_reg_otp_init(req: OtpInitReq):
    return initiate_registration_otp(req.full_name, req.email, req.phone, req.password, req.class10_pct, req.class12_pct)

@unified_auth_billing_router.post("/api/auth/register-otp/verify")
def api_reg_otp_verify(req: OtpVerifyReq):
    return verify_registration_otp(int(str(req.challenge_id).strip()), req.email_otp, req.phone_otp)

@unified_auth_billing_router.post("/api/auth/otp/resend")
async def api_resend_otp(request: Request):
    body = await request.json()
    cid = body.get("challenge_id")
    purpose = body.get("purpose", "Account Registration")
    if not cid:
        return {"ok": False, "error": "Missing challenge_id. Please submit Step 1 first."}
    return resend_otp_challenge(int(str(cid).strip()), purpose)

@unified_auth_billing_router.get("/api/auth/me")
def api_auth_me(token: str = ""):
    u = get_user_by_token(token)
    return {"ok": True, "user": u} if u else {"ok": False}

@unified_auth_billing_router.post("/api/auth/forgot-password/init")
def api_forgot_init(req: ForgotInitReq):
    return initiate_password_reset_otp(req.email)

@unified_auth_billing_router.post("/api/auth/forgot-password/confirm")
def api_forgot_confirm(req: ForgotConfirmReq):
    return complete_password_reset(req.challenge_id, req.reset_otp, req.new_password)

@unified_auth_billing_router.post("/api/billing/redeem-voucher")
def api_redeem_voucher(req: RedeemVoucherReq):
    return redeem_beta_voucher(req.token, req.code)

@unified_auth_billing_router.post("/api/billing/upgrade-pro")
def api_upgrade_pro(req: UpgradeProReq):
    return upgrade_user_to_pro(req.token, req.payment_method, int(req.amount_inr or 499))
