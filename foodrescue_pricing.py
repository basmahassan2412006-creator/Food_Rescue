MAX_DISCOUNT_PERCENT = 70
DEEPER_STEP = 10
SLOW_DISCOUNT_PERCENT = 20
BUNDLE_EXTRA_PERCENT = 10
MAX_BUNDLE_DISCOUNT_PERCENT = 70
MAX_BUNDLE_ITEMS = 3
MIN_SELLING_MINUTES = 30
DONATION_MIN_HOURS_LEFT = 2

TIME_POINTS = [(22, 50), (21, 40), (20, 20), (19, 10), (18, 5)]
ORDER_POINTS = [(6, 0), (3, 5), (1, 10), (0, 15)]
FOOD_TYPE_POINTS = {"cooked": 10, "prepared": 5, "bakery": 0}


def time_points(hour):
    for from_hour, points in TIME_POINTS:
        if hour >= from_hour:
            return points
    return 0


def order_points(orders_last_hour):
    for from_orders, points in ORDER_POINTS:
        if orders_last_hour >= from_orders:
            return points
    return 0


def food_type_points(food_type):
    return FOOD_TYPE_POINTS.get(food_type, 0)


def calculate_discount(original_price, hour, orders_last_hour, food_type):
    t = time_points(hour)
    o = order_points(orders_last_hour)
    f = food_type_points(food_type)
    total = t + o + f
    capped = min(total, MAX_DISCOUNT_PERCENT)
    price = round(original_price * (1 - capped / 100), 2)
    return {
        "time_points": t,
        "order_points": o,
        "type_points": f,
        "total_points": total,
        "discount_percent": capped,
        "capped": total > MAX_DISCOUNT_PERCENT,
        "final_price": price,
    }


def suggest_bundles(items, max_bundles=3):
    pool = [
        i for i in items
        if i["status"] in ("Available", "QC_Passed")
        and i["qty"] > 0
        and i["discount_percent"] > 0
    ]
    slow = [
        i for i in pool
        if i["discount_percent"] >= SLOW_DISCOUNT_PERCENT or i["orders_last_hour"] == 0
    ]
    slow.sort(key=lambda i: (-i["discount_percent"], -i["price"]))
    pool.sort(key=lambda i: (-i["discount_percent"], -i["price"]))

    used = set()
    bundles = []
    for anchor in slow:
        if anchor["id"] in used:
            continue
        chosen = [anchor]
        rest = [
            i for i in pool
            if i["id"] != anchor["id"]
            and i["id"] not in used
            and i["category"] != anchor["category"]
        ]
        for cand in rest:
            if len(chosen) >= MAX_BUNDLE_ITEMS:
                break
            if any(c["category"] == cand["category"] for c in chosen):
                continue
            chosen.append(cand)
        if len(chosen) < 2:
            continue

        original_total = round(sum(i["price"] for i in chosen), 2)
        after_item = round(
            sum(round(i["price"] * (1 - i["discount_percent"] / 100), 2) for i in chosen), 2
        )
        price = round(after_item * (1 - BUNDLE_EXTRA_PERCENT / 100), 2)
        floor_price = round(original_total * (1 - MAX_BUNDLE_DISCOUNT_PERCENT / 100), 2)
        if price < floor_price:
            price = floor_price

        bundles.append({
            "items": [i["name"] for i in chosen],
            "item_ids": [i["id"] for i in chosen],
            "original_total": original_total,
            "after_item_discount": after_item,
            "bundle_price": price,
            "total_discount_percent": round((1 - price / original_total) * 100, 1),
            "saving": round(original_total - price, 2),
        })
        used.update(i["id"] for i in chosen)
        if len(bundles) >= max_bundles:
            break
    return bundles


def rescue_decision(item, minutes_to_close, can_bundle=False):
    if item["qty"] <= 0:
        return {"action": "done", "note": "no quantity left"}

    if item["status"] == "QC_Rejected" or item["hours_to_expiry"] <= 0:
        return {"action": "waste", "note": "not safe, cannot donate"}

    if item["status"] == "Pending_QC":
        return {"action": "wait_qc", "note": "no decision before QC result"}

    if item["discount_percent"] < MAX_DISCOUNT_PERCENT:
        if minutes_to_close < MIN_SELLING_MINUTES:
            new_percent = MAX_DISCOUNT_PERCENT
        else:
            new_percent = min(
                item["discount_percent"] + DEEPER_STEP, MAX_DISCOUNT_PERCENT
            )
        return {"action": "deeper_discount", "new_percent": new_percent}

    if can_bundle:
        return {"action": "bundle", "note": "already at max discount, bundle it"}

    if item["hours_to_expiry"] >= DONATION_MIN_HOURS_LEFT:
        return {"action": "donate", "note": "safe and no bundle possible"}

    return {"action": "waste", "note": "too little time for charity pickup"}


if __name__ == "__main__":
    print("=" * 62)
    print("calculate_discount")
    print("=" * 62)
    cases = [
        (120, 20, 4, "cooked"),
        (120, 21, 0, "cooked"),
        (120, 22, 0, "cooked"),
        (25, 19, 8, "bakery"),
        (30, 20, 0, "prepared"),
    ]
    for price, hour, orders, ftype in cases:
        r = calculate_discount(price, hour, orders, ftype)
        points = f"{r['time_points']} + {r['order_points']} + {r['type_points']}"
        print(f"{hour}:00  {ftype:<9} orders={orders}  price={price}")
        print(f"   time {points} = {r['total_points']}"
              f"  ->  {r['discount_percent']}%  ->  {r['final_price']} EGP"
              + ("  (capped)" if r["capped"] else ""))

    print()
    print("=" * 62)
    print("suggest_bundles")
    print("=" * 62)
    items = [
        {"id": "M1", "name": "Grilled chicken", "category": "cooked",
         "price": 120, "discount_percent": 40, "qty": 6,
         "status": "QC_Passed", "orders_last_hour": 0},
        {"id": "M2", "name": "Rice", "category": "prepared",
         "price": 30, "discount_percent": 25, "qty": 10,
         "status": "Available", "orders_last_hour": 1},
        {"id": "M3", "name": "Cake slice", "category": "bakery",
         "price": 25, "discount_percent": 10, "qty": 4,
         "status": "QC_Passed", "orders_last_hour": 3},
        {"id": "M4", "name": "Pasta", "category": "prepared",
         "price": 35, "discount_percent": 0, "qty": 8,
         "status": "Pending_QC", "orders_last_hour": 5},
        {"id": "M5", "name": "Salad", "category": "prepared",
         "price": 20, "discount_percent": 30, "qty": 2,
         "status": "QC_Passed", "orders_last_hour": 0},
        {"id": "M6", "name": "Beef stew", "category": "cooked",
         "price": 90, "discount_percent": 55, "qty": 3,
         "status": "QC_Passed", "orders_last_hour": 0},
        {"id": "M7", "name": "Bread", "category": "bakery",
         "price": 10, "discount_percent": 0, "qty": 20,
         "status": "Available", "orders_last_hour": 9},
    ]
    for b in suggest_bundles(items):
        print(f"bundle: {' + '.join(b['items'])}")
        print(f"   original {b['original_total']}"
              f"  after item discount {b['after_item_discount']}"
              f"  ->  bundle price {b['bundle_price']} EGP")
        print(f"   total discount {b['total_discount_percent']}%"
              f"  saving {b['saving']} EGP")

    print()
    print("=" * 62)
    print("rescue_decision")
    print("=" * 62)
    chicken = {"qty": 6, "status": "QC_Passed",
               "hours_to_expiry": 5, "discount_percent": 35}
    scenarios = [
        ("35%, 3 hours to close", chicken, 180, False),
        ("35%, 20 min to close", chicken, 20, False),
        ("70%, bundle possible", {**chicken, "discount_percent": 70}, 120, True),
        ("70%, no bundle possible", {**chicken, "discount_percent": 70}, 120, False),
        ("70%, no bundle, 1 hour left",
         {**chicken, "discount_percent": 70, "hours_to_expiry": 1}, 60, False),
        ("Pending_QC", {**chicken, "status": "Pending_QC"}, 120, True),
        ("QC_Rejected", {**chicken, "status": "QC_Rejected"}, 120, False),
        ("qty 0", {**chicken, "qty": 0}, 120, False),
    ]
    for label, item, minutes, can_bundle in scenarios:
        r = rescue_decision(item, minutes, can_bundle)
        extra = f" new={r['new_percent']}%" if "new_percent" in r else ""
        print(f"{label:<30} -> {r['action']:<16}{extra}")
