import os
from dotenv import load_dotenv
from sqlalchemy import create_engine, text

load_dotenv()

def get_engine(unpooled: bool = False):
    url = os.getenv("DATABASE_URL_UNPOOLED") if unpooled else os.getenv("DATABASE_URL")
    if not url:
        raise ValueError("DATABASE_URL belum diatur di file .env")
    
    # SQLAlchemy 2.0 membutuhkan prefix postgresql+psycopg:// untuk driver psycopg3
    if url.startswith("postgresql://"):
        url = url.replace("postgresql://", "postgresql+psycopg://", 1)
        
    return create_engine(
        url,
        pool_pre_ping=True,
        pool_recycle=300,
    )

if __name__ == "__main__":
    engine = get_engine()
    with engine.connect() as conn:
        res = conn.execute(text("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public';"))
        tables = [row[0] for row in res]
        print("Koneksi Neon berhasil! Tabel terdeteksi:", tables)