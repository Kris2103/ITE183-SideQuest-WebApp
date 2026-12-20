"""User-scoped earned plant collection."""

from collections.abc import Mapping
from datetime import date

from flask import Blueprint, jsonify, url_for

from app import db
from app.sessions import login_required


bp = Blueprint("plant_collection", __name__, url_prefix="/api/plant-collection")

PLANT_CATALOG = {
    "monthly_bloom": {
        "name": "Monthly Bloom",
        "image": "images/growing-plant.svg",
    },
}


class PlantCollectionError(RuntimeError):
    """Raised when collection records cannot be loaded or presented."""


def _client(db_client=None):
    if db_client is not None:
        return db_client
    try:
        return db.get_db()
    except Exception as error:
        raise PlantCollectionError("Unable to access the plant collection.") from error


def list_plants(db_client=None):
    """List the signed-in user's immutable earned plants through RLS."""
    client = _client(db_client)
    try:
        response = (
            client.table("plant_collection")
            .select("id, month, plant_key, target, completed_count, earned_at")
            .order("month", desc=True)
            .execute()
        )
    except Exception as error:
        raise PlantCollectionError("Unable to load the plant collection.") from error

    data = getattr(response, "data", None)
    if not isinstance(data, list) or any(not isinstance(row, Mapping) for row in data):
        raise PlantCollectionError("The plant collection returned invalid data.")
    return data


def _serialize_plant(plant):
    try:
        month = date.fromisoformat(plant["month"])
        catalog_item = PLANT_CATALOG[plant["plant_key"]]
        target = plant["target"]
        completed_count = plant["completed_count"]
        earned_at = plant["earned_at"]
        plant_id = plant["id"]
    except (KeyError, TypeError, ValueError) as error:
        raise PlantCollectionError("The plant collection contains an invalid record.") from error

    if (
        month.day != 1
        or not isinstance(target, int)
        or isinstance(target, bool)
        or target < 1
        or not isinstance(completed_count, int)
        or isinstance(completed_count, bool)
        or completed_count < target
        or not isinstance(plant_id, str)
        or not isinstance(earned_at, str)
    ):
        raise PlantCollectionError("The plant collection contains an invalid record.")

    return {
        "id": plant_id,
        "month": month.isoformat(),
        "month_label": month.strftime("%B %Y"),
        "plant_key": plant["plant_key"],
        "name": catalog_item["name"],
        "image_url": url_for("static", filename=catalog_item["image"]),
        "target": target,
        "completed_count": completed_count,
        "earned_at": earned_at,
    }


@bp.get("")
@login_required
def list_plants_route():
    try:
        plants = [_serialize_plant(plant) for plant in list_plants()]
    except PlantCollectionError:
        return jsonify({"ok": False, "error": "The plant collection could not be loaded."}), 500
    return jsonify({"ok": True, "plants": plants})
