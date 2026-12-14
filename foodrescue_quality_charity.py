import sqlite3
from flask import Flask, request, jsonify

app = Flask(__name__)
DB_PATH = "food_rescue.db"


def get_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    conn = get_db()
    cur = conn.cursor()

    cur.execute("""
        CREATE TABLE IF NOT EXISTS meals (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            quantity INTEGER NOT NULL CHECK(quantity >= 0),
            status TEXT NOT NULL DEFAULT 'PENDING_INSPECTION',
            charity_id INTEGER
        )
    """)

    cur.execute("""
        CREATE TABLE IF NOT EXISTS inspections (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            meal_id INTEGER NOT NULL,
            decision TEXT NOT NULL,
            notes TEXT,
            FOREIGN KEY (meal_id) REFERENCES meals(id)
        )
    """)

    cur.execute("""
        CREATE TABLE IF NOT EXISTS donations (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            meal_id INTEGER NOT NULL,
            charity_id INTEGER NOT NULL,
            offer_type TEXT NOT NULL,
            quantity INTEGER NOT NULL CHECK(quantity > 0),
            status TEXT NOT NULL DEFAULT 'OFFERED',
            FOREIGN KEY (meal_id) REFERENCES meals(id)
        )
    """)

    conn.commit()
    conn.close()


@app.post("/meals")
def add_meal():
    data = request.get_json()
    name = data["name"]
    quantity = int(data["quantity"])

    conn = get_db()
    cur = conn.cursor()
    cur.execute(
        "INSERT INTO meals (name, quantity, status) VALUES (?, ?, 'PENDING_INSPECTION')",
        (name, quantity),
    )
    meal_id = cur.lastrowid
    conn.commit()
    conn.close()
    return jsonify({"meal_id": meal_id, "status": "PENDING_INSPECTION"}), 201


@app.post("/meals/<int:meal_id>/inspect")
def inspect_meal(meal_id):
    data = request.get_json()
    decision = data["decision"].upper()
    notes = data.get("notes", "")

    if decision not in {"APPROVED", "REJECTED", "NEEDS_INFO"}:
        return jsonify({"error": "Invalid decision"}), 400

    meal_status = {
        "APPROVED": "APPROVED",
        "REJECTED": "REJECTED",
        "NEEDS_INFO": "NEEDS_INFO",
    }[decision]

    conn = get_db()
    cur = conn.cursor()
    meal = cur.execute("SELECT * FROM meals WHERE id = ?", (meal_id,)).fetchone()
    if not meal:
        conn.close()
        return jsonify({"error": "Meal not found"}), 404

    cur.execute(
        "INSERT INTO inspections (meal_id, decision, notes) VALUES (?, ?, ?)",
        (meal_id, decision, notes),
    )
    cur.execute(
        "UPDATE meals SET status = ? WHERE id = ?",
        (meal_status, meal_id),
    )
    conn.commit()
    conn.close()
    return jsonify({"meal_id": meal_id, "status": meal_status, "notes": notes})


@app.post("/meals/<int:meal_id>/donate")
def offer_donation(meal_id):
    data = request.get_json()
    charity_id = int(data["charity_id"])
    offer_type = data["offer_type"].upper()

    if offer_type not in {"FREE", "PAID"}:
        return jsonify({"error": "offer_type must be FREE or PAID"}), 400

    conn = get_db()
    cur = conn.cursor()
    meal = cur.execute("SELECT * FROM meals WHERE id = ?", (meal_id,)).fetchone()
    if not meal:
        conn.close()
        return jsonify({"error": "Meal not found"}), 404

    if meal["status"] == "REJECTED":
        conn.close()
        return jsonify({"error": "Rejected meal cannot be donated"}), 400

    if meal["quantity"] <= 0:
        conn.close()
        return jsonify({"error": "No unsold quantity left"}), 400

    cur.execute(
        """
        INSERT INTO donations (meal_id, charity_id, offer_type, quantity, status)
        VALUES (?, ?, ?, ?, 'OFFERED')
        """,
        (meal_id, charity_id, offer_type, meal["quantity"]),
    )
    donation_id = cur.lastrowid
    cur.execute(
        "UPDATE meals SET status = 'DONATION_OFFERED', charity_id = ? WHERE id = ?",
        (charity_id, meal_id),
    )
    conn.commit()
    conn.close()
    return jsonify({"donation_id": donation_id, "status": "OFFERED"}), 201


@app.post("/donations/<int:donation_id>/respond")
def respond_donation(donation_id):
    data = request.get_json()
    action = data["action"].upper()

    if action not in {"ACCEPT", "DECLINE"}:
        return jsonify({"error": "action must be ACCEPT or DECLINE"}), 400

    conn = get_db()
    cur = conn.cursor()
    donation = cur.execute(
        "SELECT * FROM donations WHERE id = ?", (donation_id,)
    ).fetchone()
    if not donation:
        conn.close()
        return jsonify({"error": "Donation not found"}), 404

    meal = cur.execute(
        "SELECT * FROM meals WHERE id = ?", (donation["meal_id"],)
    ).fetchone()

    if action == "DECLINE":
        cur.execute(
            "UPDATE donations SET status = 'DECLINED' WHERE id = ?", (donation_id,)
        )
        cur.execute(
            "UPDATE meals SET status = 'APPROVED', charity_id = NULL WHERE id = ?",
            (meal["id"],),
        )
        conn.commit()
        conn.close()
        return jsonify({"donation_id": donation_id, "status": "DECLINED"})

    if meal["status"] == "REJECTED":
        cur.execute(
            "UPDATE donations SET status = 'FAILED_INSPECTION' WHERE id = ?",
            (donation_id,),
        )
        conn.commit()
        conn.close()
        return jsonify({"error": "Meal failed inspection"}), 400

    cur.execute(
        "UPDATE donations SET status = 'COMPLETED' WHERE id = ?", (donation_id,)
    )
    cur.execute(
        "UPDATE meals SET quantity = 0, status = 'DONATED' WHERE id = ?",
        (meal["id"],),
    )
    conn.commit()
    conn.close()
    return jsonify(
        {
            "donation_id": donation_id,
            "meal_id": meal["id"],
            "status": "COMPLETED",
            "remaining_quantity": 0,
        }
    )


if __name__ == "__main__":
    init_db()
    app.run(debug=True)
