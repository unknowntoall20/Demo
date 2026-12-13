"""
Online Khata - demo backend (FastAPI + SQLite)

Setup:
    pip install fastapi uvicorn
Run (keep index.html, style.css, script.js in the same folder as this file):
    python app.py
Then open:  http://127.0.0.1:8000        (the website)
            http://127.0.0.1:8000/docs   (interactive API docs)

The database file `khata.db` is created automatically next to this file.

Tables
    users        user_id, user_name, phone (unique), address, created_at, updated_at
    products     id, name, category, price, unit, emoji, tag, color
    orders       order_no (shown as OK-1025...), user_id, customer_name,
                 delivery_address, total, paid, payment_preference,
                 payment_status, delivery_status, created_at
    order_items  id, order_no, product_id, product_name, unit_price, quantity

Rules
    * A customer is identified by phone number. Same phone = same user_id.
      If the same phone orders again with a new name/address, the user's
      name/address are updated to the latest ones (each order keeps its own
      snapshot of the name/address used at that time).
    * Order totals are calculated on the server from the products table,
      never trusted from the browser.
    * No login/admin protection - this is a DEMO. Anyone who can reach the
      server can see orders and mark them paid/delivered.
"""

import re
import sqlite3
from contextlib import asynccontextmanager, contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import List, Literal

from fastapi import FastAPI, HTTPException
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel, Field

BASE_DIR = Path(__file__).resolve().parent
DB_PATH = BASE_DIR / "khata.db"
FIRST_ORDER_NO = 1025  # the website's sample data ended at OK-1024

PAYMENT_PREFERENCES = ("Pay on delivery", "Pay later / Khata", "Already paid (demo)")
DELIVERY_FLOW = {"Pending": "Out for delivery", "Out for delivery": "Delivered"}

# Same 12 products that are in script.js
SEED_PRODUCTS = [
    (1, "Basmati Rice", "Staples", 82, "kg", "🍚", "Bestseller", "#f2e8d3"),
    (2, "Sugar", "Staples", 46, "kg", "🍬", "Daily Essential", "#f3e9df"),
    (3, "Wheat Atta", "Staples", 48, "kg", "🌾", "Fresh Stock", "#eee2c9"),
    (4, "Toor Dal", "Staples", 135, "kg", "🫘", "Popular", "#f4e6c9"),
    (5, "Red Chilli Powder", "Spices", 36, "100 g", "🌶️", "Spicy", "#f3dfd4"),
    (6, "Turmeric Powder", "Spices", 28, "100 g", "🟡", "Kitchen Pick", "#f3edce"),
    (7, "Fresh Eggs", "Dairy", 7, "piece", "🥚", "Daily Fresh", "#f1e7d8"),
    (8, "Milk", "Dairy", 34, "500 ml", "🥛", "Everyday", "#e5edf0"),
    (9, "Butter Cookies", "Snacks", 30, "pack", "🍪", "Tea Time", "#f2e3c8"),
    (10, "Potato Chips", "Snacks", 20, "pack", "🥔", "Crunchy", "#f0e7c9"),
    (11, "Mustard Oil", "Staples", 155, "litre", "🫙", "Pantry Staple", "#f2e8c9"),
    (12, "Tea Leaves", "Snacks", 95, "250 g", "🍵", "Chai Favourite", "#e7e9d8"),
]

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    user_id     INTEGER PRIMARY KEY AUTOINCREMENT,
    user_name   TEXT NOT NULL,
    phone       TEXT NOT NULL UNIQUE,
    address     TEXT NOT NULL,
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS products (
    id        INTEGER PRIMARY KEY,
    name      TEXT NOT NULL,
    category  TEXT NOT NULL,
    price     INTEGER NOT NULL CHECK (price >= 0),
    unit      TEXT NOT NULL,
    emoji     TEXT NOT NULL,
    tag       TEXT NOT NULL,
    color     TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS orders (
    order_no            INTEGER PRIMARY KEY,
    user_id             INTEGER NOT NULL REFERENCES users(user_id),
    customer_name       TEXT NOT NULL,
    delivery_address    TEXT NOT NULL,
    total               INTEGER NOT NULL CHECK (total >= 0),
    paid                INTEGER NOT NULL DEFAULT 0 CHECK (paid >= 0),
    payment_preference  TEXT NOT NULL,
    payment_status      TEXT NOT NULL CHECK (payment_status IN ('Paid', 'Due')),
    delivery_status     TEXT NOT NULL
        CHECK (delivery_status IN ('Pending', 'Out for delivery', 'Delivered')),
    created_at          TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS order_items (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    order_no      INTEGER NOT NULL REFERENCES orders(order_no) ON DELETE CASCADE,
    product_id    INTEGER NOT NULL REFERENCES products(id),
    product_name  TEXT NOT NULL,
    unit_price    INTEGER NOT NULL,
    quantity      INTEGER NOT NULL CHECK (quantity > 0)
);

CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);
CREATE INDEX IF NOT EXISTS idx_items_order ON order_items(order_no);
"""


# --------------------------------------------------------------------------
# Database helpers
# --------------------------------------------------------------------------
def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


@contextmanager
def db():
    """One short-lived connection per request. Transactions are manual."""
    conn = sqlite3.connect(DB_PATH, isolation_level=None)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    try:
        yield conn
    finally:
        conn.close()


def init_db() -> None:
    with db() as conn:
        conn.executescript(SCHEMA)
        conn.executemany(
            "INSERT OR IGNORE INTO products "
            "(id, name, category, price, unit, emoji, tag, color) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            SEED_PRODUCTS,
        )


# --------------------------------------------------------------------------
# App
# --------------------------------------------------------------------------
@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    yield


app = FastAPI(title="Online Khata API (demo)", lifespan=lifespan)

# Lets you open index.html directly from disk too (file://) during testing.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(RequestValidationError)
async def validation_handler(_, exc: RequestValidationError):
    """Turn pydantic errors into one readable message the website can show."""
    messages = []
    for err in exc.errors():
        field = str(err["loc"][-1]) if err.get("loc") else "request"
        messages.append(f"{field}: {err['msg']}")
    return JSONResponse(status_code=422, content={"detail": "; ".join(messages)})


# --------------------------------------------------------------------------
# Request models
# --------------------------------------------------------------------------
class OrderItemIn(BaseModel):
    product_id: int
    quantity: int = Field(ge=1, le=100)


class OrderIn(BaseModel):
    customer: str = Field(min_length=1, max_length=100)
    phone: str = Field(min_length=1, max_length=30)
    address: str = Field(min_length=1, max_length=500)
    payment: Literal["Pay on delivery", "Pay later / Khata", "Already paid (demo)"]
    items: List[OrderItemIn] = Field(min_length=1)


def normalize_phone(raw: str) -> str:
    """'+91 98765-43210' -> '+919876543210'. Used as the unique customer key."""
    cleaned = re.sub(r"[\s\-]", "", raw)
    if not re.fullmatch(r"\+?[0-9]{8,15}", cleaned):
        raise HTTPException(
            status_code=422,
            detail="phone: enter 8-15 digits (a leading + is allowed).",
        )
    return cleaned


# --------------------------------------------------------------------------
# Row -> JSON helpers (shape matches what script.js already expects)
# --------------------------------------------------------------------------
def orders_to_json(conn: sqlite3.Connection, where: str = "", params=()) -> list:
    rows = conn.execute(
        f"""
        SELECT o.*, u.phone
        FROM orders o JOIN users u ON u.user_id = o.user_id
        {where}
        ORDER BY o.order_no DESC
        """,
        params,
    ).fetchall()
    if not rows:
        return []

    nos = [r["order_no"] for r in rows]
    marks = ",".join("?" * len(nos))
    items_by_order: dict = {}
    for it in conn.execute(
        f"SELECT * FROM order_items WHERE order_no IN ({marks}) ORDER BY id", nos
    ):
        items_by_order.setdefault(it["order_no"], []).append(
            f"{it['product_name']} ×{it['quantity']}"
        )

    return [
        {
            "id": f"OK-{r['order_no']}",
            "user_id": r["user_id"],
            "date": r["created_at"],
            "customer": r["customer_name"],
            "phone": r["phone"],
            "address": r["delivery_address"],
            "items": ", ".join(items_by_order.get(r["order_no"], [])),
            "total": r["total"],
            "paid": r["paid"],
            "payment_preference": r["payment_preference"],
            "payment": r["payment_status"],
            "delivery": r["delivery_status"],
        }
        for r in rows
    ]


def parse_order_id(order_id: str) -> int:
    m = re.fullmatch(r"OK-(\d+)", order_id)
    if not m:
        raise HTTPException(status_code=404, detail="Order not found.")
    return int(m.group(1))


# --------------------------------------------------------------------------
# API routes
# --------------------------------------------------------------------------
@app.get("/api/products")
def list_products():
    with db() as conn:
        return [dict(r) for r in conn.execute("SELECT * FROM products ORDER BY id")]


@app.post("/api/orders", status_code=201)
def create_order(payload: OrderIn):
    phone = normalize_phone(payload.phone)
    name = payload.customer.strip()
    address = payload.address.strip()
    if not name or not address:
        raise HTTPException(status_code=422, detail="Name and address cannot be blank.")

    # Merge duplicate product lines (same product sent twice)
    wanted: dict = {}
    for item in payload.items:
        wanted[item.product_id] = wanted.get(item.product_id, 0) + item.quantity

    with db() as conn:
        conn.execute("BEGIN IMMEDIATE")  # lock so order numbers never collide
        try:
            marks = ",".join("?" * len(wanted))
            products = {
                p["id"]: p
                for p in conn.execute(
                    f"SELECT * FROM products WHERE id IN ({marks})", list(wanted)
                )
            }
            if len(products) != len(wanted):
                raise HTTPException(status_code=400, detail="Some products no longer exist.")

            total = sum(products[pid]["price"] * qty for pid, qty in wanted.items())
            paid = total if payload.payment == "Already paid (demo)" else 0
            payment_status = "Paid" if paid == total else "Due"

            # Find or create the user (phone number is the identity)
            stamp = now_iso()
            user = conn.execute("SELECT user_id FROM users WHERE phone = ?", (phone,)).fetchone()
            if user:
                user_id = user["user_id"]
                conn.execute(
                    "UPDATE users SET user_name = ?, address = ?, updated_at = ? WHERE user_id = ?",
                    (name, address, stamp, user_id),
                )
            else:
                cur = conn.execute(
                    "INSERT INTO users (user_name, phone, address, created_at, updated_at) "
                    "VALUES (?, ?, ?, ?, ?)",
                    (name, phone, address, stamp, stamp),
                )
                user_id = cur.lastrowid

            last = conn.execute("SELECT MAX(order_no) AS n FROM orders").fetchone()["n"]
            order_no = max(FIRST_ORDER_NO, (last or 0) + 1)

            conn.execute(
                "INSERT INTO orders (order_no, user_id, customer_name, delivery_address, "
                "total, paid, payment_preference, payment_status, delivery_status, created_at) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Pending', ?)",
                (order_no, user_id, name, address, total, paid,
                 payload.payment, payment_status, stamp),
            )
            conn.executemany(
                "INSERT INTO order_items (order_no, product_id, product_name, unit_price, quantity) "
                "VALUES (?, ?, ?, ?, ?)",
                [
                    (order_no, pid, products[pid]["name"], products[pid]["price"], qty)
                    for pid, qty in wanted.items()
                ],
            )
            conn.execute("COMMIT")
        except Exception:
            conn.execute("ROLLBACK")
            raise

        return orders_to_json(conn, "WHERE o.order_no = ?", (order_no,))[0]


@app.get("/api/orders")
def list_orders():
    with db() as conn:
        return orders_to_json(conn)


@app.patch("/api/orders/{order_id}/paid")
def mark_paid(order_id: str):
    order_no = parse_order_id(order_id)
    with db() as conn:
        cur = conn.execute(
            "UPDATE orders SET paid = total, payment_status = 'Paid' WHERE order_no = ?",
            (order_no,),
        )
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Order not found.")
        return orders_to_json(conn, "WHERE o.order_no = ?", (order_no,))[0]


@app.patch("/api/orders/{order_id}/delivery")
def advance_delivery(order_id: str):
    """Pending -> Out for delivery -> Delivered (same as the dashboard button)."""
    order_no = parse_order_id(order_id)
    with db() as conn:
        row = conn.execute(
            "SELECT delivery_status FROM orders WHERE order_no = ?", (order_no,)
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Order not found.")
        next_status = DELIVERY_FLOW.get(row["delivery_status"])
        if next_status:
            conn.execute(
                "UPDATE orders SET delivery_status = ? WHERE order_no = ?",
                (next_status, order_no),
            )
        return orders_to_json(conn, "WHERE o.order_no = ?", (order_no,))[0]


@app.get("/api/users")
def list_users():
    """Everything stored about customers, plus how many orders each has."""
    with db() as conn:
        rows = conn.execute(
            """
            SELECT u.user_id, u.user_name, u.phone, u.address, u.created_at,
                   COUNT(o.order_no) AS order_count
            FROM users u LEFT JOIN orders o ON o.user_id = u.user_id
            GROUP BY u.user_id ORDER BY u.user_id
            """
        ).fetchall()
        return [dict(r) for r in rows]


@app.get("/api/users/{user_id}")
def get_user(user_id: int):
    with db() as conn:
        user = conn.execute("SELECT * FROM users WHERE user_id = ?", (user_id,)).fetchone()
        if not user:
            raise HTTPException(status_code=404, detail="User not found.")
        data = dict(user)
        data["orders"] = orders_to_json(conn, "WHERE o.user_id = ?", (user_id,))
        return data


# --------------------------------------------------------------------------
# Serve the website itself (same folder as this file)
# --------------------------------------------------------------------------
def _static(name: str) -> FileResponse:
    path = BASE_DIR / name
    if not path.exists():
        raise HTTPException(status_code=404, detail=f"{name} not found next to app.py")
    return FileResponse(path)


@app.get("/", include_in_schema=False)
def home():
    return _static("index.html")


@app.get("/index.html", include_in_schema=False)
def index_file():
    return _static("index.html")


@app.get("/style.css", include_in_schema=False)
def css():
    return _static("style.css")


@app.get("/script.js", include_in_schema=False)
def js():
    return _static("script.js")


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("app:app", host="127.0.0.1", port=8000, reload=False)
