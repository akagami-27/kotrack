from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool
import app.models
from app.db.base import Base
from app.db.session import get_db
from app.main import app
from app.core.security import hash_password
from app.models.user import User
from app.models.enums import UserRole

def test_refresh_rotation_logout_and_cookie():
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    with Session(engine) as db:
        db.add(User(name="refresh-user", password_hash=hash_password("Correct-Horse-27"), role=UserRole.USER))
        db.commit()
        app.dependency_overrides[get_db] = lambda: db
        try:
            with TestClient(app, base_url="https://testserver") as client:
                assert client.post("/api/auth/refresh").status_code == 401
                login = client.post("/api/auth/login", json={"name":"refresh-user","password":"Correct-Horse-27"})
                assert login.status_code == 200
                cookie = login.headers["set-cookie"]
                assert "HttpOnly" in cookie and "Secure" in cookie and "SameSite=strict" in cookie
                original = client.cookies.get("kotrack_refresh")
                refresh = client.post("/api/auth/refresh")
                assert refresh.status_code == 200
                assert client.cookies.get("kotrack_refresh") != original
                token = refresh.json()["access_token"]
                assert client.get("/api/users/me", headers={"Authorization":f"Bearer {token}"}).status_code == 200
                assert client.post("/api/auth/refresh", cookies={"kotrack_refresh": original}).status_code == 401
                assert client.post("/api/auth/logout").status_code == 204
                assert client.post("/api/auth/refresh").status_code == 401
        finally:
            app.dependency_overrides.clear()
    engine.dispose()
