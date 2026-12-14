
import os

from dotenv import load_dotenv
from sqlalchemy import create_engine
from sqlalchemy.engine import make_url
from sqlalchemy.orm import declarative_base, sessionmaker

load_dotenv()

DATABASE_URL = os.getenv("DATABASE_URL")

if not DATABASE_URL:
    raise ValueError("DATABASE_URL is not configured in .env")

DATABASE_CONNECTION_TIMEOUT_SECONDS = 3

if make_url(DATABASE_URL).get_backend_name() == "postgresql":
    engine = create_engine(
        DATABASE_URL,
        connect_args={
            "connect_timeout": DATABASE_CONNECTION_TIMEOUT_SECONDS,
        },
        pool_timeout=DATABASE_CONNECTION_TIMEOUT_SECONDS,
    )
else:
    engine = create_engine(DATABASE_URL)

SessionLocal = sessionmaker(
    autocommit=False,
    autoflush=False,
    bind=engine
)

Base = declarative_base()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
